import { randomUUID } from 'node:crypto';
import {
  ALLOWLIST_STORAGE_KEY,
  defaultMachineLabel,
  deterministicProfileId,
  redactCredentials,
  SESSIONS_STORAGE_KEY,
  SUPPORTED_DISPATCH_AGENTS,
  validateDesktopDeviceUrl,
  WAKE_PROTOCOL,
} from './protocol.mjs';

const SYNC_POLL_INTERVAL_MS = 15_000;
const WS_BACKOFF_MS = [1000, 2000, 5000, 15_000, 30_000];
const MAX_PROFILES = 40;
const MAX_SESSIONS = 100;
const MAX_REPLY_CHARS = 8_000;
const MAX_DETAIL_CHARS = 200;
const MISSING_AGENT_THRESHOLD = 2;

function sanitizeDetail(text, extraSecrets = []) {
  if (typeof text !== 'string') return '';
  const detail = typeof text === 'string'
    // eslint-disable-next-line no-control-regex
    ? redactCredentials(text, extraSecrets).replace(/[\r\n\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, ' ').trim()
    : '';
  return detail.slice(0, MAX_DETAIL_CHARS);
}

function stripTerminalOutput(lines) {
  const joined = Array.isArray(lines) ? lines.map(line => String(line ?? '')).join('\n') : String(lines ?? '');
  // Remove common ANSI/OSC sequences while preserving newlines and tabs.
  return joined
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/gu, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/gu, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, '')
    .trim();
}

function trimLabel(value, fallback, max = 80) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return (normalized || fallback).slice(0, max);
}

function isTerminalStatus(status) {
  return status === 'ended' || status === 'launch-failed' || status === 'unavailable';
}

function outcomeToStatus(state, mainAgent) {
  if (state === 'working') return { status: 'working', detail: null };
  if (state === 'blocked' || state === 'waiting') return { status: 'blocked', detail: null };
  if (state !== 'done') return null;
  const outcome = mainAgent?.outcome;
  if (outcome === 'failure') return { status: 'agent-error', detail: 'Agent failed' };
  if (outcome === 'cancellation') return { status: 'ended', detail: null };
  if (outcome === 'interruption' || outcome === 'superseded' || outcome === 'unconfirmed') {
    return { status: 'idle', detail: null };
  }
  return { status: 'turn-finished', detail: null };
}

function workspaceNameForTask(taskId) {
  return `pacafe-${String(taskId).slice(0, 8)}`;
}

export function createDispatcher({
  getConnection,
  onRevoked,
  storageGet,
  storageSet,
  hostCall,
  grantedCapabilities = () => [],
  isShareRepliesEnabled = () => false,
  fetcher = fetch,
  createWebSocket = (url, protocols) => new globalThis.WebSocket(url, protocols),
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  syncIntervalMs = SYNC_POLL_INTERVAL_MS,
  onStateChanged,
  log = () => undefined,
}) {
  let allowlist = [];
  let sessions = [];
  let projectsCache = [];
  let folderProjectIds = new Set();
  let started = false;
  let stopped = false;
  let lifecycleEpoch = 0;
  let wakeTimer = null;
  let wsReconnectTimer = null;
  let ws = null;
  let wsAttempt = 0;
  let syncInFlight = null;
  let syncRequested = false;
  let wakeStatus = 'disconnected';
  let lastError = '';
  let lastSyncAt = 0;
  const handlingInputs = new Set();
  const missingAgentChecks = new Map();
  const restoredTasks = new Set();
  const observedAgents = new Set();

  function isLive(epoch = lifecycleEpoch) {
    return !stopped && lifecycleEpoch === epoch;
  }

  function hasCapability(kind) {
    const caps = grantedCapabilities();
    return Array.isArray(caps) && caps.includes(kind);
  }

  function canShareReplies() {
    return isShareRepliesEnabled() === true && hasCapability('terminal:read');
  }

  async function saveAllowlist() {
    await storageSet(ALLOWLIST_STORAGE_KEY, allowlist).catch(() => undefined);
  }

  async function saveSessions() {
    await storageSet(SESSIONS_STORAGE_KEY, sessions).catch(() => undefined);
  }

  function sanitizeAllowlistEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const projectId = typeof entry.projectId === 'string' ? entry.projectId.trim() : '';
    const projectName = trimLabel(entry.projectName, projectId, 80);
    const agent = typeof entry.agent === 'string' ? entry.agent.trim() : '';
    if (!projectId || !agent) return null;
    const hostId = typeof entry.hostId === 'string' && entry.hostId.trim() ? entry.hostId.trim() : undefined;
    const workspaceId = typeof entry.workspaceId === 'string' && entry.workspaceId.trim() ? entry.workspaceId.trim() : undefined;
    const id = deterministicProfileId(projectId, hostId, agent);
    return {
      id,
      projectId,
      projectName,
      ...(hostId ? { hostId } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      agent,
      enabled: entry.enabled !== false,
    };
  }

  async function init() {
    if (started) return;
    started = true;
    try {
      const savedAllowlist = await storageGet(ALLOWLIST_STORAGE_KEY);
      if (Array.isArray(savedAllowlist)) {
        allowlist = savedAllowlist.map(sanitizeAllowlistEntry).filter(Boolean).slice(0, MAX_PROFILES);
      }
    } catch {
      allowlist = [];
    }
    try {
      const savedSessions = await storageGet(SESSIONS_STORAGE_KEY);
      if (Array.isArray(savedSessions)) {
        sessions = savedSessions
          .filter(item => item && typeof item === 'object' && typeof item.task === 'string' && typeof item.id === 'string')
          .slice(0, MAX_SESSIONS);
        for (const item of sessions) {
          if (!isTerminalStatus(item.status)) restoredTasks.add(item.task);
        }
      }
    } catch {
      sessions = [];
    }
  }

  function enabledEntries() {
    return allowlist
      .filter(entry => entry.enabled !== false && (entry.workspaceId || !folderProjectIds.has(entry.projectId)))
      .slice(0, MAX_PROFILES);
  }

  function toDesktopProfiles() {
    const machine = trimLabel(defaultMachineLabel(), 'Orca', 80);
    return enabledEntries().map(entry => ({
      id: entry.id,
      machine,
      workspace: trimLabel(entry.projectName, entry.projectId, 80),
      agent: trimLabel(entry.agent, 'agent', 80),
      lifecycle: trimLabel(entry.agent, 'agent', 40),
    }));
  }

  function findAllowedEntry(profileId) {
    return enabledEntries().find(entry => entry.id === profileId) ?? null;
  }

  async function refreshProjects() {
    try {
      const result = await hostCall('project.list', {});
      const rawProjects = Array.isArray(result?.projects) ? result.projects : [];
      folderProjectIds = new Set(
        rawProjects.filter(project => project && project.kind === 'folder' && project.id).map(project => project.id),
      );
      projectsCache = rawProjects.filter(project => project && project.kind !== 'folder');
      // Keep stored project labels fresh
      let changed = false;
      const byId = new Map(projectsCache.map(project => [project.id, project]));
      allowlist = allowlist.map(entry => {
        const current = byId.get(entry.projectId);
        if (!current) return entry;
        const nextName = trimLabel(current.name ?? current.path, entry.projectName, 80);
        if (nextName !== entry.projectName) {
          changed = true;
          return { ...entry, projectName: nextName };
        }
        return entry;
      });
      if (changed) await saveAllowlist();
      onStateChanged?.();
      return projectsCache;
    } catch (error) {
      log(`project.list failed: ${error instanceof Error ? error.message : String(error)}`);
      return projectsCache;
    }
  }

  async function setAllowlist(nextEntries) {
    const normalized = Array.isArray(nextEntries)
      ? nextEntries.map(sanitizeAllowlistEntry).filter(Boolean).slice(0, MAX_PROFILES)
      : [];
    const seen = new Set();
    allowlist = normalized.filter(entry => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
    const allowedIds = new Set(enabledEntries().map(entry => entry.id));
    const ts = now();
    let sessionsDirty = false;
    sessions = sessions.map(item => {
      if (isTerminalStatus(item.status) || allowedIds.has(item.profile)) return item;
      sessionsDirty = true;
      missingAgentChecks.delete(item.task);
      return { ...item, status: 'unavailable', updatedAt: ts };
    });
    await saveAllowlist();
    if (sessionsDirty) await saveSessions();
    onStateChanged?.();
    scheduleSync(0);
    return allowlist;
  }

  async function postDevice(connection, payload) {
    const { url } = validateDesktopDeviceUrl(connection.url);
    const response = await fetcher(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${connection.secret}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) {
      await handleRevoked('PA Cafe revoked this Orca desktop connection.');
      return { status: response.status, body: null, revoked: true };
    }
    let body = null;
    try { body = await response.json(); } catch {}
    return { status: response.status, body, revoked: false };
  }

  async function handleRevoked(reason) {
    closeWakeSocket();
    clearTimer(wakeTimer);
    wakeTimer = null;
    clearTimer(wsReconnectTimer);
    wsReconnectTimer = null;
    wakeStatus = 'revoked';
    lastError = reason || 'Revoked by PA Cafe.';
    sessions = sessions.map(item => (
      isTerminalStatus(item.status) ? item : { ...item, status: 'unavailable', updatedAt: now() }
    ));
    await saveSessions();
    await onRevoked?.(reason);
    onStateChanged?.();
  }

  function closeWakeSocket() {
    clearTimer(wsReconnectTimer);
    wsReconnectTimer = null;
    if (ws) {
      const current = ws;
      ws = null;
      try { current.close(1000); } catch {}
    }
    if (wakeStatus !== 'revoked') wakeStatus = 'disconnected';
  }

  async function ensureWakeSocket() {
    if (stopped) return;
    const connection = await getConnection();
    if (!connection) {
      closeWakeSocket();
      return;
    }
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    let deviceUrl;
    try {
      deviceUrl = validateDesktopDeviceUrl(connection.url).url;
    } catch {
      return;
    }
    const wsUrl = new URL(`${deviceUrl}/wake`);
    wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';

    let socket;
    try {
      socket = createWebSocket(wsUrl.href, [WAKE_PROTOCOL, connection.secret]);
    } catch {
      scheduleWakeReconnect();
      return;
    }
    ws = socket;
    wakeStatus = 'connecting';
    onStateChanged?.();

    const onOpen = () => {
      if (ws !== socket || stopped) return;
      wsAttempt = 0;
      wakeStatus = 'connected';
      onStateChanged?.();
      scheduleSync(0);
    };
    const onMessage = event => {
      if (ws !== socket || stopped) return;
      if (event?.data === 'wake') {
        scheduleSync(0);
      }
    };
    const onClose = event => {
      if (ws !== socket) return;
      ws = null;
      if (event?.code === 4001) {
        void handleRevoked('PA Cafe disconnected this computer.');
        return;
      }
      wakeStatus = stopped ? 'disconnected' : 'reconnecting';
      onStateChanged?.();
      if (!stopped) scheduleWakeReconnect();
    };
    const onError = () => {
      if (ws !== socket) return;
      if (socket.readyState >= 2) return;
      try { socket.close(); } catch {}
    };

    if (typeof socket.addEventListener === 'function') {
      socket.addEventListener('open', onOpen, { once: true });
      socket.addEventListener('message', onMessage);
      socket.addEventListener('close', onClose, { once: true });
      socket.addEventListener('error', onError);
    } else if (typeof socket.on === 'function') {
      socket.on('open', onOpen);
      socket.on('message', data => onMessage({ data: typeof data === 'string' ? data : String(data) }));
      socket.on('close', code => onClose({ code }));
      socket.on('error', onError);
    }
  }

  function scheduleWakeReconnect() {
    if (stopped || wsReconnectTimer) return;
    const delayMs = WS_BACKOFF_MS[Math.min(wsAttempt, WS_BACKOFF_MS.length - 1)];
    wsAttempt += 1;
    wsReconnectTimer = setTimer(() => {
      wsReconnectTimer = null;
      void ensureWakeSocket();
    }, delayMs);
  }

  async function reconcileSessionsWithHost(epoch = lifecycleEpoch) {
    const active = sessions.filter(item => !isTerminalStatus(item.status) && findAllowedEntry(item.profile) && item.workspaceId);
    let dirty = false;
    for (const item of active) {
      if (!isLive(epoch)) break;
      let result;
      try {
        result = await hostCall('agents.list', { workspaceId: item.workspaceId });
      } catch {
        continue;
      }
      if (!isLive(epoch)) break;
      if (!findAllowedEntry(item.profile)) continue;
      if (!Array.isArray(result?.agents)) continue;
      const list = result.agents;
      const match = (item.terminalId || item.orcaSessionId)
        ? ((item.terminalId ? list.find(agent => agent.terminalId && agent.terminalId === item.terminalId) : null)
          || (item.orcaSessionId
            ? list.find(agent => agent.sessionId === item.orcaSessionId && (!item.terminalId || !agent.terminalId || agent.terminalId === item.terminalId))
            : null)
          || null)
        : (() => {
            const claimedTerminals = new Set(sessions.map(s => s.terminalId).filter(Boolean));
            return list.find(agent => (!agent.agent || agent.agent === item.agent) && (!agent.terminalId || !claimedTerminals.has(agent.terminalId)))
              ?? null;
          })();
      const terminalMissing = Boolean(item.terminalId && match && match.sessionId === item.orcaSessionId && !match.terminalId && match.state !== 'done');
      if (!match || terminalMissing) {
        if (!restoredTasks.has(item.task) && !observedAgents.has(item.task)) continue;
        const misses = (missingAgentChecks.get(item.task) ?? 0) + 1;
        if (misses >= MISSING_AGENT_THRESHOLD) {
          missingAgentChecks.delete(item.task);
          restoredTasks.delete(item.task);
          observedAgents.delete(item.task);
          item.status = 'unavailable';
          item.terminalId = null;
          item.paneKey = null;
          item.orcaSessionId = null;
          item.updatedAt = now();
          dirty = true;
        } else {
          missingAgentChecks.set(item.task, misses);
        }
        continue;
      }
      missingAgentChecks.delete(item.task);
      restoredTasks.delete(item.task);
      observedAgents.add(item.task);
      if (match.terminalId && !item.terminalId) {
        item.terminalId = match.terminalId;
        dirty = true;
      }
      if (match.sessionId && !item.orcaSessionId) {
        item.orcaSessionId = match.sessionId;
        dirty = true;
      }
      const canFinish = item.status === 'starting'
        || item.status === 'working'
        || item.status === 'blocked'
        || item.status === 'unreported';
      const nextState = match.state === 'working'
        ? 'working'
        : (match.state === 'blocked' || match.state === 'waiting')
          ? 'blocked'
          : (match.state === 'done' && canFinish)
            ? 'turn-finished'
            : null;
      if (nextState && nextState !== item.status) {
        if (nextState === 'working' && (item.status === 'turn-finished' || item.status === 'idle' || item.status === 'blocked')) {
          item.turn = (item.turn ?? 1) + 1;
        }
        item.status = nextState;
        item.updatedAt = now();
        dirty = true;
      }
    }
    if (dirty) await saveSessions();
  }

  function findLiveReplySession(task, sessionId, turn) {
    const current = sessions.find(entry => entry.task === task && entry.id === sessionId);
    if (!current || current.status !== 'turn-finished' || !current.terminalId || current.shareReplies !== true) {
      return null;
    }
    if ((current.turn ?? 1) !== turn || (current.replyUploadedTurn ?? 0) >= turn) return null;
    if (!findAllowedEntry(current.profile)) return null;
    return current;
  }

  async function maybeUploadReplies(connection, epoch = lifecycleEpoch) {
    for (const item of [...sessions]) {
      if (!isLive(epoch) || !canShareReplies()) return;
      const turn = item.turn ?? 1;
      if (!findLiveReplySession(item.task, item.id, turn)) continue;
      let reading;
      try {
        reading = await hostCall('terminal.read', { terminalId: item.terminalId, maxLines: 120 });
      } catch {
        continue;
      }
      if (!isLive(epoch) || !canShareReplies()) return;
      if (!findLiveReplySession(item.task, item.id, turn)) continue;
      const currentConn = await getConnection();
      if (!isLive(epoch) || !currentConn || currentConn.secret !== connection.secret || !canShareReplies()) return;
      const liveItem = findLiveReplySession(item.task, item.id, turn);
      if (!liveItem) continue;
      const rawText = stripTerminalOutput(reading?.lines);
      const cleaned = sanitizeReplyText(rawText, connection.secret);
      if (!cleaned) continue;
      const res = await postDevice(connection, {
        op: 'reply',
        task: liveItem.task,
        session: liveItem.id,
        terminal: liveItem.terminalId,
        id: randomUUID(),
        turn,
        text: cleaned,
      });
      if (!isLive(epoch) || res.revoked) return;
      if (res.body?.ok === true) {
        const current = sessions.find(entry => entry.task === liveItem.task && entry.id === liveItem.id);
        if (current) {
          current.replyUploadedTurn = Math.max(current.replyUploadedTurn ?? 0, turn);
          await saveSessions();
        }
      }
    }
  }

  function sanitizeReplyText(text, deviceSecret) {
    if (typeof text !== 'string') return '';
    const cleaned = redactCredentials(text, [deviceSecret]).trim();
    if (!cleaned) return '';
    return cleaned.length > MAX_REPLY_CHARS ? cleaned.slice(-MAX_REPLY_CHARS).trim() : cleaned;
  }

  async function canDispatchToSession(connection, item, epoch) {
    if (!isLive(epoch) || !findAllowedEntry(item.profile)) return false;
    const current = sessions.find(entry => entry.task === item.task && entry.id === item.id);
    if (!current || isTerminalStatus(current.status) || !current.terminalId) return false;
    const currentConn = await getConnection();
    if (!isLive(epoch) || !currentConn || currentConn.secret !== connection.secret || !findAllowedEntry(item.profile)) {
      return false;
    }
    const after = sessions.find(entry => entry.task === item.task && entry.id === item.id);
    return Boolean(after && !isTerminalStatus(after.status) && after.terminalId);
  }

  async function sendFollowupText(connection, item, text, epoch = lifecycleEpoch) {
    try {
      const sent = await hostCall('terminal.sendText', { terminalId: item.terminalId, text, enter: true });
      return sent?.accepted === true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (item.workspaceId && /outside the active worktree|no active worktree/i.test(msg) && hasCapability('workspace:write')) {
        try {
          if (!await canDispatchToSession(connection, item, epoch)) return false;
          await hostCall('workspace.open', { workspaceId: item.workspaceId });
          if (!await canDispatchToSession(connection, item, epoch)) return false;
          const retried = await hostCall('terminal.sendText', { terminalId: item.terminalId, text, enter: true });
          return retried?.accepted === true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  async function processInputOffer(connection, offer, epoch = lifecycleEpoch) {
    if (!isLive(epoch) || handlingInputs.has(offer.task)) return;
    const item = sessions.find(entry => entry.task === offer.task && entry.id === offer.session);
    if (!item || !item.terminalId || !findAllowedEntry(item.profile)) return;
    handlingInputs.add(offer.task);
    try {
      const taken = await postDevice(connection, {
        op: 'take',
        task: item.task,
        session: item.id,
        id: offer.id,
        terminal: item.terminalId,
      });
      if (!isLive(epoch) || taken.revoked || !taken.body || typeof taken.body.text !== 'string') return;

      const check = await postDevice(connection, {
        op: 'check',
        task: item.task,
        session: item.id,
        id: offer.id,
        terminal: item.terminalId,
      });
      if (!isLive(epoch) || check.revoked || check.body?.ok !== true) return;

      const currentConn = await getConnection();
      if (!isLive(epoch)) return;
      if (!currentConn || currentConn.secret !== connection.secret || !findAllowedEntry(item.profile)) {
        await postDevice(connection, {
          op: 'result',
          task: item.task,
          session: item.id,
          id: offer.id,
          terminal: item.terminalId,
          outcome: 'refused',
        });
        return;
      }

      const accepted = await sendFollowupText(connection, item, taken.body.text, epoch);
      if (!isLive(epoch)) return;
      const currentConnAfter = await getConnection();
      if (!isLive(epoch)) return;
      const currentItem = sessions.find(entry => entry.task === item.task && entry.id === item.id);
      const stillAllowed = Boolean(
        currentConnAfter
        && currentConnAfter.secret === connection.secret
        && findAllowedEntry(item.profile)
        && currentItem
        && !isTerminalStatus(currentItem.status),
      );
      if (accepted && stillAllowed) {
        currentItem.status = 'working';
        currentItem.turn = (currentItem.turn ?? 1) + 1;
        currentItem.updatedAt = now();
        await saveSessions();
      }
      await postDevice(connection, {
        op: 'result',
        task: item.task,
        session: item.id,
        id: offer.id,
        terminal: item.terminalId,
        outcome: accepted && stillAllowed ? 'sent' : 'refused',
      });
    } catch {
      if (isLive(epoch)) {
        await postDevice(connection, {
          op: 'result',
          task: item.task,
          session: item.id,
          id: offer.id,
          terminal: item.terminalId,
          outcome: 'unknown',
        }).catch(() => undefined);
      }
    } finally {
      handlingInputs.delete(offer.task);
      onStateChanged?.();
    }
  }

  async function processPendingTask(connection, pending, epoch = lifecycleEpoch) {
    if (!isLive(epoch)) return;
    const allowed = findAllowedEntry(pending?.profile);
    if (!allowed) return;
    if (sessions.some(item => item.task === pending.task)) return;

    const currentConn = await getConnection();
    if (!isLive(epoch) || !currentConn || currentConn.secret !== connection.secret || !findAllowedEntry(allowed.id)) return;

    const sessionId = randomUUID();
    const shareReplies = canShareReplies();
    const claimed = await postDevice(connection, {
      op: 'claim',
      task: pending.task,
      profile: allowed.id,
      session: sessionId,
      ...(shareReplies ? { shareReplies: true } : {}),
    });
    if (!isLive(epoch) || !findAllowedEntry(allowed.id) || claimed.revoked || !claimed.body || claimed.body.task !== pending.task || typeof claimed.body.prompt !== 'string') {
      return;
    }

    const sessionRecord = {
      task: pending.task,
      id: sessionId,
      profile: allowed.id,
      projectId: allowed.projectId,
      hostId: allowed.hostId ?? null,
      agent: allowed.agent,
      workspaceId: allowed.workspaceId ?? null,
      terminalId: null,
      paneKey: null,
      orcaSessionId: null,
      shareReplies,
      status: 'starting',
      detail: null,
      turn: 1,
      replyUploadedTurn: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    sessions = [sessionRecord, ...sessions].slice(0, MAX_SESSIONS);
    await saveSessions();
    if (!isLive(epoch) || !findAllowedEntry(allowed.id)) {
      const idx = sessions.findIndex(entry => entry.task === pending.task);
      if (idx >= 0) {
        sessions[idx] = { ...sessions[idx], status: 'unavailable', updatedAt: now() };
        await saveSessions();
      }
      onStateChanged?.();
      return;
    }
    onStateChanged?.();

    try {
      const connBeforeLaunch = await getConnection();
      if (!isLive(epoch) || !connBeforeLaunch || connBeforeLaunch.secret !== connection.secret || !findAllowedEntry(allowed.id)) {
        const idx = sessions.findIndex(entry => entry.task === pending.task);
        if (idx >= 0) sessions[idx] = { ...sessions[idx], status: 'unavailable', updatedAt: now() };
        await saveSessions();
        return;
      }

      if (allowed.workspaceId) {
        const launched = await hostCall('agent.launch', {
          workspaceId: allowed.workspaceId,
          agent: allowed.agent,
          prompt: claimed.body.prompt,
        });
        sessionRecord.workspaceId = allowed.workspaceId;
        sessionRecord.terminalId = launched?.terminalId ?? null;
      } else {
        const created = await hostCall('workspace.create', {
          projectId: allowed.projectId,
          ...(allowed.hostId ? { hostId: allowed.hostId } : {}),
          name: workspaceNameForTask(pending.task),
          agent: allowed.agent,
          prompt: claimed.body.prompt,
          open: false,
        });
        sessionRecord.workspaceId = created?.workspaceId ?? null;
        sessionRecord.terminalId = created?.terminalId ?? null;
      }
      const aborted = !isLive(epoch) || !findAllowedEntry(allowed.id);
      const nextStatus = aborted ? 'unavailable' : (sessionRecord.terminalId ? 'working' : 'launch-failed');
      const idx = sessions.findIndex(entry => entry.task === pending.task);
      if (idx >= 0) {
        sessions[idx] = {
          ...sessions[idx],
          workspaceId: aborted ? sessions[idx].workspaceId : sessionRecord.workspaceId,
          terminalId: aborted ? sessions[idx].terminalId : sessionRecord.terminalId,
          status: nextStatus,
          updatedAt: now(),
        };
      }
      await saveSessions();
    } catch (error) {
      const aborted = !isLive(epoch) || !findAllowedEntry(allowed.id);
      const detail = sanitizeDetail(error instanceof Error ? error.message : String(error), [connection.secret]) || 'Launch failed';
      const idx = sessions.findIndex(entry => entry.task === pending.task);
      if (idx >= 0) {
        sessions[idx] = {
          ...sessions[idx],
          status: aborted ? 'unavailable' : 'launch-failed',
          ...(aborted ? {} : { detail }),
          updatedAt: now(),
        };
      }
      await saveSessions();
    }
    onStateChanged?.();
  }

  function buildReports(connection) {
    return sessions
      .filter(item => item && typeof item.task === 'string' && typeof item.id === 'string')
      .slice(0, MAX_SESSIONS)
      .map(item => {
        const terminal = item.terminalId ? String(item.terminalId).slice(0, 200) : null;
        const canSend = Boolean(terminal && ['working', 'idle', 'turn-finished'].includes(item.status) && findAllowedEntry(item.profile));
        const detail = item.status === 'agent-error' && item.detail ? sanitizeDetail(item.detail, [connection.secret]) : undefined;
        return {
          task: item.task,
          session: item.id,
          status: item.status,
          ...(terminal ? { terminal } : { terminal: null }),
          canSend,
          ...(Number.isInteger(item.turn) && item.turn > 0 ? { turn: item.turn } : {}),
          ...(detail ? { detail } : {}),
        };
      });
  }

  async function runSync() {
    const epoch = lifecycleEpoch;
    if (!isLive(epoch)) return null;
    const connection = await getConnection();
    if (!isLive(epoch) || !connection) {
      closeWakeSocket();
      return null;
    }

    await ensureWakeSocket();
    if (!isLive(epoch)) return null;
    await reconcileSessionsWithHost(epoch);
    if (!isLive(epoch)) return null;

    const profiles = toDesktopProfiles();
    const reports = buildReports(connection);
    const res = await postDevice(connection, {
      op: 'sync',
      profiles,
      offlineProfiles: [],
      reports,
    });
    if (!isLive(epoch) || res.revoked) return null;
    if (res.status >= 400 || !res.body) {
      lastError = `Sync failed (${res.status})`;
      onStateChanged?.();
      return null;
    }
    lastError = '';
    lastSyncAt = now();

    await maybeUploadReplies(connection, epoch);
    if (!isLive(epoch)) return null;

    for (const offer of Array.isArray(res.body.inputs) ? res.body.inputs.slice(0, 4) : []) {
      if (!isLive(epoch)) return null;
      await processInputOffer(connection, offer, epoch);
    }
    if (!isLive(epoch)) return null;

    const nextPending = Array.isArray(res.body.pending)
      ? res.body.pending.find(entry => findAllowedEntry(entry.profile) && !sessions.some(item => item.task === entry.task))
      : null;
    if (nextPending) {
      await processPendingTask(connection, nextPending, epoch);
      if (!isLive(epoch)) return null;
      const afterConn = await getConnection();
      if (isLive(epoch) && afterConn && afterConn.secret === connection.secret) {
        await postDevice(afterConn, { op: 'sync', profiles: toDesktopProfiles(), offlineProfiles: [], reports: buildReports(afterConn) }).catch(() => undefined);
      }
    }

    if (isLive(epoch)) onStateChanged?.();
    return res.body;
  }

  function scheduleSync(delayMs = syncIntervalMs) {
    if (stopped) return;
    clearTimer(wakeTimer);
    wakeTimer = setTimer(() => {
      wakeTimer = null;
      void syncNow().finally(() => {
        if (!stopped && syncIntervalMs > 0) scheduleSync(syncIntervalMs);
      });
    }, Math.max(0, delayMs));
  }

  async function syncNow() {
    if (stopped) return null;
    if (syncInFlight) {
      syncRequested = true;
      return syncInFlight;
    }
    syncInFlight = (async () => {
      let last;
      do {
        syncRequested = false;
        last = await runSync().catch(error => {
          lastError = error instanceof Error ? error.message : String(error);
          onStateChanged?.();
          return null;
        });
      } while (syncRequested && !stopped);
      return last;
    })();
    try {
      return await syncInFlight;
    } finally {
      syncInFlight = null;
    }
  }

  async function onAgentStatusChanged(event) {
    if (stopped || !event || typeof event !== 'object') return false;
    const mapped = outcomeToStatus(event.state, event.mainAgent);
    if (!mapped) return false;
    const eventWorkspace = event.workspaceListId ?? event.workspaceId ?? null;
    const candidates = [];
    for (const item of sessions) {
      if (isTerminalStatus(item.status) || !findAllowedEntry(item.profile)) continue;
      const terminalConflict = Boolean(event.terminalId && item.terminalId && event.terminalId !== item.terminalId);
      const sessionConflict = Boolean(event.sessionId && item.orcaSessionId && event.sessionId !== item.orcaSessionId);
      const paneConflict = Boolean(event.paneKey && item.paneKey && event.paneKey !== item.paneKey);
      if (terminalConflict || sessionConflict || paneConflict) continue;

      const matchesTerminal = Boolean(event.terminalId && item.terminalId && event.terminalId === item.terminalId);
      const matchesPane = Boolean(event.paneKey && item.paneKey && event.paneKey === item.paneKey);
      const matchesSession = Boolean(event.sessionId && item.orcaSessionId && event.sessionId === item.orcaSessionId);
      const matchesWorkspace = Boolean(eventWorkspace && item.workspaceId && eventWorkspace === item.workspaceId);

      if (matchesTerminal || matchesPane || matchesSession) {
        candidates.push({ item, strong: true, matchesTerminal, matchesSession, matchesWorkspace });
      } else if (matchesWorkspace) {
        candidates.push({ item, strong: false, matchesTerminal, matchesSession, matchesWorkspace });
      }
    }

    const strongEntries = candidates.filter(entry => entry.strong);
    const workspaceFallback = !strongEntries.length && candidates.length === 1 && (
      (!event.terminalId && !event.sessionId) || (!candidates[0].item.terminalId && !candidates[0].item.orcaSessionId)
    ) ? candidates : [];
    const matchedEntries = strongEntries.length ? strongEntries : workspaceFallback;

    let matchedAny = false;
    for (const { item, matchesTerminal, matchesSession, matchesWorkspace } of matchedEntries) {
      if (!item.paneKey && event.paneKey && (matchesTerminal || matchesWorkspace || matchesSession)) {
        item.paneKey = event.paneKey;
      }
      if (!item.terminalId && event.terminalId) item.terminalId = event.terminalId;
      if (!item.orcaSessionId && event.sessionId) item.orcaSessionId = event.sessionId;

      if (mapped.status === 'working' && (item.status === 'turn-finished' || item.status === 'blocked' || item.status === 'idle')) {
        item.turn = (item.turn ?? 1) + 1;
      }
      missingAgentChecks.delete(item.task);
      item.status = mapped.status;
      item.detail = mapped.detail;
      item.updatedAt = now();
      matchedAny = true;
    }
    if (matchedAny) {
      await saveSessions();
      onStateChanged?.();
      scheduleSync(0);
    }
    return matchedAny;
  }

  async function disconnect() {
    stopped = true;
    lifecycleEpoch += 1;
    clearTimer(wakeTimer);
    wakeTimer = null;
    clearTimer(wsReconnectTimer);
    wsReconnectTimer = null;
    closeWakeSocket();
    missingAgentChecks.clear();
    const connection = await getConnection();
    if (connection) {
      await postDevice(connection, { op: 'disconnect' }).catch(() => undefined);
    }
    sessions = sessions.map(item => (
      isTerminalStatus(item.status) ? item : { ...item, status: 'unavailable', updatedAt: now() }
    ));
    await saveSessions();
    wakeStatus = 'disconnected';
    lastError = '';
    onStateChanged?.();
  }

  function state() {
    return {
      wakeStatus,
      lastError,
      lastSyncAt,
      shareReplies: canShareReplies(),
      supportedAgents: [...SUPPORTED_DISPATCH_AGENTS],
      projects: projectsCache.map(project => ({
        id: project.id,
        name: trimLabel(project.name ?? project.path, project.id, 80),
        hostId: project.hostId ?? null,
        ...(project.kind ? { kind: project.kind } : {}),
      })),
      allowlist: [...allowlist],
      profiles: toDesktopProfiles(),
      sessions: [...sessions],
    };
  }

  async function start() {
    stopped = false;
    lifecycleEpoch += 1;
    missingAgentChecks.clear();
    await init();
    const connection = await getConnection();
    if (connection && !stopped) {
      await refreshProjects();
      if (!stopped) {
        await ensureWakeSocket();
        scheduleSync(0);
      }
    }
  }

  function dispose() {
    stopped = true;
    lifecycleEpoch += 1;
    missingAgentChecks.clear();
    closeWakeSocket();
    clearTimer(wakeTimer);
    wakeTimer = null;
  }

  return {
    init,
    start,
    dispose,
    syncNow,
    refreshProjects,
    setAllowlist,
    onAgentStatusChanged,
    disconnect,
    state,
  };
}
