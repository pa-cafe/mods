// A first-run check starts an approved agent in its folder with no task, once
// per choice, on this computer. It finds the screens only the barista can
// answer (the agent's own folder trust, Codex's hook review) while they are
// still at the computer, instead of on the first task sent from the phone.
// It sends the agent nothing, so it costs no usage.
export const checkLabel = 'pacafe.check';
// An agent that reports within this time started cleanly. One that is still
// silent is waiting at a screen of its own.
export const firstRunWait = 15_000;
// Core's terminal list can trail a launch by a moment.
export const launchGrace = 5_000;
// Terminals left open at a confirmation screen, across all choices.
export const openCheckLimit = 4;
export const checkTries = 3;
export const checkRetryDelay = 30_000;

export const checkName = id => `pa-check-${String(id).slice(0, 13)}`;

// Other machines are left alone: their terminals are not always in Desktop's
// list, and reply hooks (the reason for Codex's review screen) run only here.
export const checkable = profile => profile?.on === null && ['claude', 'codex'].includes(profile.lifecycle);

// `status` is core.js lifecycle() for the check's terminal.
export function firstRunOutcome(status, waited) {
  if (status === 'ended' || status === 'unavailable') return 'closed';
  if (status === 'idle' || status === 'working' || status === 'turn-finished') return 'ready';
  if (status === 'agent-error') return 'failed';
  // A request reported this early is a first-run screen too.
  if (status === 'blocked') return 'confirm';
  return waited >= firstRunWait ? 'confirm' : 'waiting';
}

// What Settings shows for one choice. `open` is its check terminal, if any.
export function checkRow(profile, { open = false, starting = false, note = null } = {}) {
  const state = profile.firstRun === 'confirm' ? 'confirm' : profile.firstRun === 'failed' ? 'failed' : open || starting ? 'trying' : 'queued';
  return { id: profile.id, name: `${profile.agent} · ${profile.workspace}`, state, open, ...(state === 'failed' && note ? { note } : {}) };
}
