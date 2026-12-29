import { deliverSignedWebhook, SENT_EVENTS_STORAGE_KEY, stableWebhookId } from './protocol.mjs';

const DEFAULT_DONE_SETTLE_MS = 15_000;
const SENT_CACHE_LIMIT = 200;

function mapAgentStatus(state) {
  if (state === 'done') return 'done';
  if (state === 'blocked' || state === 'waiting') return 'blocked';
  if (state === 'working') return 'working';
  return null;
}

function normalizeText(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function resolveIds(event, match) {
  const paneId = normalizeText(event.terminalId, 200) || normalizeText(match?.terminalId, 200) || normalizeText(event.paneKey, 200);
  const workspaceId = normalizeText(event.workspaceListId, 200) || normalizeText(event.workspaceId, 200) || 'unknown';
  return paneId ? { paneId, workspaceId } : null;
}

function findMatchedAgent(agents, event) {
  if (!Array.isArray(agents) || !agents.length) return null;
  if (event.terminalId) {
    return agents.find(item => item.terminalId === event.terminalId) ?? null;
  }
  if (event.sessionId) {
    return agents.find(item => item.sessionId === event.sessionId) ?? null;
  }
  const eventState = mapAgentStatus(event.state);
  const candidates = agents.filter(item => {
    if (!eventState) return true;
    const itemState = mapAgentStatus(item.state);
    return itemState === eventState;
  });
  if (candidates.length === 1) return candidates[0];
  const ts = event.mainAgent?.stateStartedAt ?? event.receivedAt;
  if (typeof ts === 'number') {
    const byTime = candidates.find(item => Math.abs((item.stateStartedAt ?? 0) - ts) <= 2_000);
    if (byTime) return byTime;
  }
  return null;
}

export function createStatusNotifier({
  getConnection,
  listAgents,
  storageGet,
  storageSet,
  fetcher = fetch,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  doneSettleMs = DEFAULT_DONE_SETTLE_MS,
  retryDelaysMs = [1000, 3000],
  onSent,
  onError,
}) {
  const paneEpochs = new Map();
  const pendingTimers = new Map();
  let sentKeys = null;
  let disposed = false;

  async function ensureSentLoaded() {
    if (sentKeys !== null) return;
    try {
      const saved = await storageGet(SENT_EVENTS_STORAGE_KEY);
      sentKeys = Array.isArray(saved) ? saved.filter(item => typeof item === 'string').slice(-SENT_CACHE_LIMIT) : [];
    } catch {
      sentKeys = [];
    }
  }

  async function rememberSent(claimKey) {
    await ensureSentLoaded();
    if (!sentKeys.includes(claimKey)) {
      sentKeys = [...sentKeys.slice(-(SENT_CACHE_LIMIT - 1)), claimKey];
      await storageSet(SENT_EVENTS_STORAGE_KEY, sentKeys).catch(() => undefined);
    }
  }

  function paneTrackKey(event) {
    return normalizeText(event.paneKey, 200) || normalizeText(event.terminalId, 200) || normalizeText(event.sessionId, 200) || 'default';
  }

  function cancelPending(trackKey, reason = 'superseded') {
    const entry = pendingTimers.get(trackKey);
    if (entry !== undefined) {
      pendingTimers.delete(trackKey);
      clearTimer(entry.timer);
      entry.resolve({ sent: false, reason });
    }
  }

  async function readWorkspaceAgents(event) {
    try {
      const workspaceId = normalizeText(event.workspaceListId, 200) || normalizeText(event.workspaceId, 200);
      const result = await listAgents(workspaceId ? { workspaceId } : undefined);
      return Array.isArray(result?.agents) ? result.agents : [];
    } catch {
      return null;
    }
  }

  function staleReason(trackKey, epoch) {
    if (disposed) return 'disposed';
    if (!paneEpochs.has(trackKey)) return 'reset';
    if (paneEpochs.get(trackKey) !== epoch) return 'superseded';
    return null;
  }

  async function verifyAndDeliver(event, targetStatus, epoch, trackKey) {
    const initialStale = staleReason(trackKey, epoch);
    if (initialStale) return { sent: false, reason: initialStale };
    const connection = await getConnection();
    const connStale = staleReason(trackKey, epoch);
    if (connStale) return { sent: false, reason: connStale };
    if (!connection?.url || !connection?.secret) return { sent: false, reason: 'not_connected' };

    const agents = await readWorkspaceAgents(event);
    const agentsStale = staleReason(trackKey, epoch);
    if (agentsStale) return { sent: false, reason: agentsStale };
    const matched = agents ? findMatchedAgent(agents, event) : null;
    if (targetStatus === 'done' && (agents === null || !matched)) {
      return { sent: false, reason: agents === null ? 'verify_failed' : 'agent_not_found' };
    }
    if (agents !== null && agents.length > 0 && matched) {
      const currentMapped = mapAgentStatus(matched.state);
      if (currentMapped !== targetStatus) {
        return { sent: false, reason: 'state_changed' };
      }
      const eventStartedAt = event.mainAgent?.stateStartedAt;
      if (
        typeof eventStartedAt === 'number' &&
        typeof matched.stateStartedAt === 'number' &&
        matched.stateStartedAt > eventStartedAt &&
        targetStatus === 'done'
      ) {
        return { sent: false, reason: 'newer_transition' };
      }
    }

    const ids = resolveIds(event, matched);
    if (!ids) return { sent: false, reason: 'missing_pane' };
    const agentKind = normalizeText(matched?.agent, 100);
    const turnStamp = matched?.stateStartedAt ?? event.mainAgent?.stateStartedAt ?? event.receivedAt ?? 0;
    const claimParts = [connection.house ?? connection.url, ids.workspaceId, ids.paneId, targetStatus, turnStamp];
    const claimKey = stableWebhookId(claimParts);
    await ensureSentLoaded();
    const sentStale = staleReason(trackKey, epoch);
    if (sentStale) return { sent: false, reason: sentStale };
    if (sentKeys.includes(claimKey)) return { sent: false, reason: 'duplicate' };

    // Strictly privacy-minimal payload: only ids, mapped status, and optional agent kind.
    const body = JSON.stringify({
      event: 'pane.agent_status_changed',
      data: {
        pane_id: ids.paneId,
        workspace_id: ids.workspaceId,
        agent_status: targetStatus,
        ...(agentKind ? { agent: agentKind } : {}),
      },
    });

    const outcome = await deliverSignedWebhook({
      url: connection.url,
      secret: connection.secret,
      method: 'POST',
      body,
      webhookId: claimKey,
      fetcher,
      now,
      sleep,
      retryDelaysMs,
    });
    if (!outcome.ok) {
      onError?.(outcome);
      return { sent: false, reason: outcome.reason || 'delivery_failed', webhookId: claimKey };
    }
    const postStale = staleReason(trackKey, epoch);
    if (postStale) return { sent: false, reason: postStale };
    await rememberSent(claimKey);
    onSent?.({ status: targetStatus, ids, agent: agentKind, webhookId: claimKey });
    return { sent: true, status: targetStatus, webhookId: claimKey };
  }

  async function handleEvent(event) {
    if (disposed || !event || typeof event !== 'object') return { sent: false, reason: 'invalid_event' };
    const mapped = mapAgentStatus(event.state);
    if (!mapped) return { sent: false, reason: 'ignored_state' };
    const trackKey = paneTrackKey(event);
    const nextEpoch = (paneEpochs.get(trackKey) ?? 0) + 1;
    paneEpochs.set(trackKey, nextEpoch);
    cancelPending(trackKey);

    if (mapped === 'working') {
      return { sent: false, reason: 'working' };
    }

    if (mapped === 'blocked') {
      return verifyAndDeliver(event, 'blocked', nextEpoch, trackKey);
    }

    if (doneSettleMs <= 0) {
      return verifyAndDeliver(event, 'done', nextEpoch, trackKey);
    }

    return new Promise(resolve => {
      const timer = setTimer(() => {
        pendingTimers.delete(trackKey);
        void verifyAndDeliver(event, 'done', nextEpoch, trackKey).then(resolve, () => resolve({ sent: false, reason: 'error' }));
      }, doneSettleMs);
      pendingTimers.set(trackKey, { timer, resolve });
    });
  }

  function reset() {
    for (const key of [...pendingTimers.keys()]) cancelPending(key, 'reset');
    paneEpochs.clear();
    sentKeys = [];
  }

  function dispose() {
    disposed = true;
    for (const key of [...pendingTimers.keys()]) cancelPending(key, 'disposed');
  }

  return { handleEvent, reset, dispose };
}
