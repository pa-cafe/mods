import { createDispatcher } from './dispatcher.mjs';
import { createStatusNotifier } from './notifier.mjs';
import {
  createDeviceKeypair,
  DEFAULT_CAFE_ORIGIN,
  defaultMachineLabel,
  deliverSignedWebhook,
  DESKTOP_SECRET_KEY,
  NOTIFY_SECRET_KEY,
  ORCA_DISCONNECT_BODY,
  parseLinkPayload,
  SENT_EVENTS_STORAGE_KEY,
  unsealHandover,
  validateCafeOrigin,
  validateDesktopDeviceUrl,
  validateWebhookUrl,
} from './protocol.mjs';

const PAIRING_POLL_MS = 3000;
const STATUS_BAR_ID = 'status';

let activeDeactivate = null;

export async function deactivate() {
  await activeDeactivate?.();
}

export default async function activate(orca, testDeps = {}) {
  const fetcher = testDeps.fetcher ?? fetch;
  const setTimer = testDeps.setTimer ?? setTimeout;
  const clearTimer = testDeps.clearTimer ?? clearTimeout;
  const subscriptions = [];
  let deactivated = false;
  let notifyConn = null;
  let desktopConn = null;
  let cachedSettings = {};

  const pairings = {
    notify: null,
    desktop: null,
  };
  const pairingEpochs = {
    notify: 0,
    desktop: 0,
  };

  async function readJsonSecret(key) {
    try {
      const res = await orca.secrets.get(key);
      if (typeof res !== 'string' || !res) return null;
      return parseLinkPayload(JSON.parse(res));
    } catch {
      return null;
    }
  }

  async function writeJsonSecret(key, value) {
    await orca.secrets.set(key, JSON.stringify(value));
  }

  async function deleteSecret(key) {
    await orca.secrets.delete(key).catch(() => undefined);
  }

  async function loadConnections() {
    notifyConn = await readJsonSecret(NOTIFY_SECRET_KEY);
    if (notifyConn) {
      try {
        notifyConn = { ...notifyConn, url: validateWebhookUrl(notifyConn.url) };
      } catch {
        notifyConn = null;
      }
    }
    desktopConn = await readJsonSecret(DESKTOP_SECRET_KEY);
    if (desktopConn) {
      try {
        const checked = validateDesktopDeviceUrl(desktopConn.url);
        desktopConn = { ...desktopConn, url: checked.url, deviceId: checked.deviceId };
      } catch {
        desktopConn = null;
      }
    }
  }

  async function loadSettings() {
    try {
      const all = await orca.settings.get();
      cachedSettings = all && typeof all === 'object' ? all : {};
    } catch {
      cachedSettings = {};
    }
  }

  function cafeOrigin() {
    try {
      return validateCafeOrigin(typeof cachedSettings.cafeUrl === 'string' && cachedSettings.cafeUrl.trim() ? cachedSettings.cafeUrl : DEFAULT_CAFE_ORIGIN);
    } catch {
      return DEFAULT_CAFE_ORIGIN;
    }
  }

  function shareRepliesEnabled() {
    return cachedSettings.shareReplies === true;
  }

  async function updateStatusBar() {
    if (deactivated) return;
    const dispatchState = dispatcher.state();
    const parts = [];
    if (notifyConn) parts.push('Notify');
    if (desktopConn) {
      parts.push(dispatchState.wakeStatus === 'connected' ? 'Dispatch' : `Dispatch (${dispatchState.wakeStatus})`);
    }
    const text = parts.length ? `PA Cafe: ${parts.join(' + ')}` : 'PA Cafe: Unpaired';
    const tone = dispatchState.wakeStatus === 'revoked' ? 'warning' : parts.length ? 'success' : 'neutral';
    const tooltip = desktopConn || notifyConn
      ? `Connected to ${desktopConn?.cafe ?? notifyConn?.cafe ?? 'PA Cafe'}`
      : 'Click to pair with PA Cafe';
    await orca.host.call('statusBar.update', { id: STATUS_BAR_ID, text, tone, tooltip }).catch(() => undefined);
  }

  function publicState() {
    const dispatch = dispatcher.state();
    return {
      cafeOrigin: cafeOrigin(),
      shareReplies: shareRepliesEnabled(),
      canReadTerminal: orca.grantedCapabilities.includes('terminal:read'),
      notify: {
        connected: Boolean(notifyConn),
        house: notifyConn?.house ?? null,
        cafe: notifyConn?.cafe ?? null,
        pairing: pairings.notify
          ? { userCode: pairings.notify.userCode, verificationUrl: pairings.notify.verificationUrl, expiresAt: pairings.notify.expiresAt, status: pairings.notify.status, error: pairings.notify.error ?? null }
          : null,
      },
      desktop: {
        connected: Boolean(desktopConn),
        house: desktopConn?.house ?? null,
        cafe: desktopConn?.cafe ?? null,
        deviceId: desktopConn?.deviceId ?? null,
        wakeStatus: dispatch.wakeStatus,
        lastError: dispatch.lastError,
        lastSyncAt: dispatch.lastSyncAt,
        pairing: pairings.desktop
          ? { userCode: pairings.desktop.userCode, verificationUrl: pairings.desktop.verificationUrl, expiresAt: pairings.desktop.expiresAt, status: pairings.desktop.status, error: pairings.desktop.error ?? null }
          : null,
      },
      dispatch,
    };
  }

  function broadcastState() {
    const payload = publicState();
    orca.panels.post('state', payload);
    void updateStatusBar();
  }

  const notifier = createStatusNotifier({
    getConnection: async () => notifyConn,
    listAgents: params => orca.host.call('agents.list', params),
    storageGet: key => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value),
    fetcher,
    doneSettleMs: testDeps.doneSettleMs,
    retryDelaysMs: testDeps.retryDelaysMs,
    onSent: () => broadcastState(),
    onError: () => broadcastState(),
  });

  const dispatcher = createDispatcher({
    getConnection: async () => desktopConn,
    onRevoked: async reason => {
      desktopConn = null;
      await deleteSecret(DESKTOP_SECRET_KEY);
      orca.log?.(`remote dispatch revoked: ${reason}`);
      await orca.host.call('notifications.show', { title: 'PA Cafe disconnected', body: reason }).catch(() => undefined);
      broadcastState();
    },
    storageGet: key => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value),
    hostCall: (method, params) => orca.host.call(method, params),
    grantedCapabilities: () => orca.grantedCapabilities,
    isShareRepliesEnabled: () => shareRepliesEnabled(),
    fetcher,
    createWebSocket: testDeps.createWebSocket,
    syncIntervalMs: testDeps.syncIntervalMs,
    onStateChanged: () => broadcastState(),
    log: message => orca.log?.(message),
  });

  function cancelPairing(kind) {
    pairingEpochs[kind] += 1;
    const current = pairings[kind];
    if (current?.timer) clearTimer(current.timer);
    pairings[kind] = null;
    broadcastState();
  }

  function isActivePairing(kind, current, epoch) {
    return !deactivated && pairings[kind] === current && pairingEpochs[kind] === epoch;
  }

  async function pollPairingOnce(kind) {
    const current = pairings[kind];
    const epoch = pairingEpochs[kind];
    if (!current || deactivated) return;
    if (Date.now() >= current.expiresAt) {
      current.status = 'expired';
      cancelPairing(kind);
      return;
    }
    try {
      const response = await fetcher(current.pollUrl, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceCode: current.deviceCode }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!isActivePairing(kind, current, epoch)) return;
      if (!response.ok) throw new Error(`Poll HTTP ${response.status}`);
      const data = await response.json();
      if (!isActivePairing(kind, current, epoch)) return;
      if (data.status === 'pending') {
        current.timer = setTimer(() => { void pollPairingOnce(kind); }, testDeps.pairingPollMs ?? PAIRING_POLL_MS);
        return;
      }
      if (data.status === 'denied' || data.status === 'expired') {
        current.status = data.status;
        current.error = data.status === 'denied' ? 'Connection declined in PA Cafe.' : 'Pairing code expired.';
        pairings[kind] = { ...current, timer: null };
        broadcastState();
        return;
      }
      if (data.status === 'approved' && data.sealed) {
        const handover = await unsealHandover(current.privateKey, data.sealed);
        if (!isActivePairing(kind, current, epoch)) return;
        if (kind === 'notify') {
          const url = validateWebhookUrl(handover.url, current.origin);
          if (typeof handover.secret !== 'string' || !handover.secret) throw new Error('Invalid signing secret');
          const next = { url, secret: handover.secret, house: handover.house ?? null, cafe: handover.cafe ?? null };
          await writeJsonSecret(NOTIFY_SECRET_KEY, next);
          if (!isActivePairing(kind, current, epoch)) {
            await deleteSecret(NOTIFY_SECRET_KEY);
            return;
          }
          notifyConn = next;
        } else {
          const checked = validateDesktopDeviceUrl(handover.url, current.origin);
          if (typeof handover.secret !== 'string' || !handover.secret) throw new Error('Invalid desktop token');
          const next = { url: checked.url, deviceId: checked.deviceId, secret: handover.secret, house: handover.house ?? null, cafe: handover.cafe ?? null };
          await writeJsonSecret(DESKTOP_SECRET_KEY, next);
          if (!isActivePairing(kind, current, epoch)) {
            await deleteSecret(DESKTOP_SECRET_KEY);
            return;
          }
          desktopConn = next;
          await dispatcher.start();
          if (!isActivePairing(kind, current, epoch)) return;
        }
        pairings[kind] = null;
        broadcastState();
      }
    } catch (error) {
      if (!isActivePairing(kind, current, epoch)) return;
      current.error = error instanceof Error ? error.message : String(error);
      current.timer = setTimer(() => { void pollPairingOnce(kind); }, testDeps.pairingPollMs ?? PAIRING_POLL_MS);
      broadcastState();
    }
  }

  async function startPairing(kind, label = defaultMachineLabel()) {
    cancelPairing(kind);
    const epoch = pairingEpochs[kind];
    const origin = cafeOrigin();
    const { privateKey, publicKey } = await createDeviceKeypair();
    if (deactivated || pairingEpochs[kind] !== epoch) {
      throw new Error('Pairing cancelled');
    }
    const endpoint = kind === 'desktop' ? `${origin}/api/orca/desktop/link` : `${origin}/api/orca/link`;
    const pollUrl = kind === 'desktop' ? `${origin}/api/orca/desktop/link/poll` : `${origin}/api/orca/link/poll`;
    const response = await fetcher(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: String(label || defaultMachineLabel()).slice(0, 60), publicKey }),
      signal: AbortSignal.timeout(8_000),
    });
    if (deactivated || pairingEpochs[kind] !== epoch) {
      throw new Error('Pairing cancelled');
    }
    if (!response.ok) throw new Error(`Pairing failed (HTTP ${response.status})`);
    const started = await response.json();
    if (deactivated || pairingEpochs[kind] !== epoch) {
      throw new Error('Pairing cancelled');
    }
    pairings[kind] = {
      origin,
      pollUrl,
      deviceCode: started.deviceCode,
      userCode: started.userCode,
      verificationUrl: started.verificationUrl,
      expiresAt: started.expiresAt,
      status: 'pending',
      privateKey,
      timer: setTimer(() => { void pollPairingOnce(kind); }, testDeps.pairingPollMs ?? PAIRING_POLL_MS),
    };
    broadcastState();
    return {
      userCode: started.userCode,
      verificationUrl: started.verificationUrl,
      expiresAt: started.expiresAt,
    };
  }

  async function disconnectNotify() {
    cancelPairing('notify');
    const current = notifyConn;
    notifyConn = null;
    notifier.reset();
    await deleteSecret(NOTIFY_SECRET_KEY);
    await orca.storage.delete(SENT_EVENTS_STORAGE_KEY).catch(() => undefined);
    let remoteRemoved = true;
    if (current?.url && current?.secret) {
      const outcome = await deliverSignedWebhook({
        url: current.url,
        secret: current.secret,
        method: 'DELETE',
        body: ORCA_DISCONNECT_BODY,
        fetcher,
        acceptNotFound: true,
        retryDelaysMs: testDeps.retryDelaysMs ?? [1000, 3000],
      });
      remoteRemoved = outcome.ok;
    }
    broadcastState();
    return { disconnected: true, remoteRemoved };
  }

  async function disconnectDispatch() {
    cancelPairing('desktop');
    await dispatcher.disconnect();
    desktopConn = null;
    await deleteSecret(DESKTOP_SECRET_KEY);
    broadcastState();
    return { disconnected: true };
  }

  await loadConnections();
  await loadSettings();

  subscriptions.push(
    orca.events.on('agent.status.changed', async payload => {
      await Promise.allSettled([
        notifier.handleEvent(payload),
        dispatcher.onAgentStatusChanged(payload),
      ]);
    }),
  );

  if (typeof orca.settings?.onDidChange === 'function') {
    subscriptions.push(
      orca.settings.onDidChange(() => {
        void loadSettings().then(() => broadcastState());
      }),
    );
  }

  subscriptions.push(
    orca.commands.register('pacafe.status', () => publicState()),
    orca.commands.register('pacafe.connectNotify', async args => startPairing('notify', args?.label)),
    orca.commands.register('pacafe.disconnectNotify', () => disconnectNotify()),
    orca.commands.register('pacafe.connectDispatch', async args => startPairing('desktop', args?.label)),
    orca.commands.register('pacafe.disconnectDispatch', () => disconnectDispatch()),
  );

  orca.panels.handle('getState', async () => {
    if (desktopConn) await dispatcher.refreshProjects();
    return publicState();
  });
  orca.panels.handle('startNotifyPairing', async input => {
    await startPairing('notify', input?.label);
    return publicState();
  });
  orca.panels.handle('cancelNotifyPairing', () => { cancelPairing('notify'); return publicState(); });
  orca.panels.handle('disconnectNotify', () => disconnectNotify().then(() => publicState()));
  orca.panels.handle('startDesktopPairing', async input => {
    await startPairing('desktop', input?.label);
    return publicState();
  });
  orca.panels.handle('cancelDesktopPairing', () => { cancelPairing('desktop'); return publicState(); });
  orca.panels.handle('disconnectDispatch', () => disconnectDispatch().then(() => publicState()));
  orca.panels.handle('refreshProjects', () => dispatcher.refreshProjects().then(() => publicState()));
  orca.panels.handle('setAllowlist', input => dispatcher.setAllowlist(input?.entries ?? []).then(() => publicState()));
  orca.panels.handle('updateSettings', async input => {
    if (typeof input?.cafeUrl === 'string') {
      const origin = validateCafeOrigin(input.cafeUrl || DEFAULT_CAFE_ORIGIN);
      await orca.settings.set('cafeUrl', origin);
    }
    if (typeof input?.shareReplies === 'boolean') {
      await orca.settings.set('shareReplies', input.shareReplies);
    }
    await loadSettings();
    broadcastState();
    return publicState();
  });

  if (desktopConn) {
    await dispatcher.start();
  }
  await updateStatusBar();

  const shutdown = async () => {
    if (deactivated) return;
    deactivated = true;
    cancelPairing('notify');
    cancelPairing('desktop');
    notifier.dispose();
    dispatcher.dispose();
    for (const sub of subscriptions) sub?.dispose?.();
    if (activeDeactivate === shutdown) activeDeactivate = null;
  };
  activeDeactivate = shutdown;

  return {
    getState: publicState,
    deactivate: shutdown,
  };
}
