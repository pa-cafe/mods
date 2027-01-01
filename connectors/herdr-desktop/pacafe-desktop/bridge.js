import { afterActivity, afterAttempt, helperLimit } from './usage-policy.mjs';
import { modelChoice, modelIssue } from './codex-choice.js';
import { appHome, exec, hc, notify, panes, terminals, window as herdrWindow } from 'herdr';
import { adapter, allowed, codexHasProfiles, coreSocket, discovery, endCheck, executable, label, launch, leadName, lifecycle, placeInMain, prepare, releaseShellRecovery, startCheck, terminalBinding, terminalFor, uuid, verifyWorkspace } from './core.js';
import { launchStudio, addressMatches, agentDetail, detailLimit, matches, sendStatus } from './session.js';
import { checkLabel, checkRetryDelay, checkRow, checkTries, checkable, firstRunOutcome, launchGrace, openCheckLimit } from './first-run.js';
import { automaticPermissionDiscoveries, dispatchProfileLimit, editablePermissions, permittedProfiles, planPermissions, readPermissions, spacePermissionKey } from './dispatch-permissions.js';
import { isOwnedSpace } from './owned-space.js';
import { historyRequest, historyCursor } from './history-protocol.js';
import { leadPrompt, teamBrief, teammates } from './team.js';

const helper = async (action, ...args) => {
  const home = appHome();
  const result = await exec('node', [`${home}/mods/pacafe-desktop/credentials.mjs`, action, home, ...args], { timeout: action === 'studio' ? 3_600_000 : action === 'codex-test' ? 75000 : action === 'codex-list' ? 30000 : action === 'wake' ? 100_000 : action === 'tokscale-usage' ? helperLimit : action === 'answer' ? 35_000 : 15_000 });
  if (result.code !== 0) throw new Error('The PA Cafe helper could not finish. Check that Node.js 18.17+ is on Herdr’s PATH.');
  return JSON.parse(result.stdout);
};
const retryDelays = [2000, 4000, 8000];
const captureLifetime = 45_000;
// A reply the helper holds for this turn but could not hand to the cafe.
const heldReplyDelay = 30_000;
const discoveryInterval = 15_000;
const placementDelays = [2500, 5000, 10_000];
// A Codex task that has not pinned its conversation yet (it may wait at a
// first-run screen) is looked up again after this long.
const agentSessionRetry = 30_000;
const watchesStandby = status => status === 'turn-finished' || status === 'unavailable' || status === 'manual-start';
// Leads are the CLIs the mod starts with the task; OpenCode starts by hand,
// so it can only be a helper.
const leadClis = new Set(['claude', 'codex']);
const helperCli = row => leadClis.has(row.lifecycle) ? row.lifecycle
  : row.lifecycle === 'generic' && row.key === 'opencode' && row.run?.length === 1 && row.run[0] === 'opencode' ? 'opencode' : null;
const terminalSignature = terminal => terminal ? JSON.stringify([
  terminal.state, terminal.reason,
  typeof terminal.status === 'string' ? terminal.status : terminal.status?.state,
  (terminal.report ?? terminal.status)?.app, terminal.report?.state,
  terminal.turn, terminal.keep, terminal.pid, terminal.created_ms,
  terminal.foreground?.pid, terminal.foreground?.cwd, terminal.foreground?.argv?.[0],
]) : null;

const displayProfile = ({ id, machine, workspace, agent, lifecycle }) => ({ id, machine, workspace, agent, lifecycle });
// eslint-disable-next-line no-control-regex
const validPrompt = value => typeof value === 'string' && value.trim() && value.length <= 4000 && !/[\x00-\x08\x0b-\x1f\x7f]/.test(value);

// The agent's own session, which Tokscale names its usage after. Claude Code
// was started with `--session-id` set to the task's session when replies are
// captured; Codex picks its own and the helper reads it from the hook's pin.
export function agentSessionOf(session) {
  if (session.replyPolicy !== 1 || !session.replyNonce) return null;
  if (session.replyLifecycle === 'claude') return uuid(session.id) ? session.id : null;
  return session.replyLifecycle === 'codex' && uuid(session.agentSession) ? session.agentSession : null;
}

export class DispatchBridge {
  profiles = [];
  sessions = [];
  taskStatus = new Map();
  deliveries = new Set();
  viewing = false;
  replyUploads = new Map();
  replyTurns = new Map();
  assistance = [];
  assistanceSent = new Map();
  assistanceNotice = '';
  reportedTerminalSignatures = new Map();
  placementAttempts = new Map();
  agentSessionChecks = new Map();
  // First-run checks: when each one started, why the last one failed, and
  // how often a launch was refused. Core's labels say which terminals are open.
  checkStarts = new Map();
  checkAttempts = new Map();
  checkAgain = null;
  revision = 0;
  wakeMode = 'check';
  wakeDelay = 500;
  awakeUntil = 0;

  constructor({ dispatchEnabled = true } = {}) {
    this.dispatchEnabled = dispatchEnabled;
  }

  nextUsageAt = 0;
  lastUsageAt = 0;

  codex = {};
  modelState = {};

  async checkModel(choice) {
    if (!this.connection || this.closed || this.modelState.busy) return;
    const state = this.modelState;
    state.busy = true;
    state.applied = false;
    state.issue = null;
    state.verified = null;
    this.changed();
    try {
      const command = await executable('codex', null);
      if (choice) {
        if (!state.models?.some(row => row.model === choice.model && row.efforts.includes(choice.effort))) throw new Error();
        Object.assign(state, await helper('codex-test', command, JSON.stringify(choice)));
      } else {
        Object.assign(state, await helper('codex-list', command));
        state.choice = state.current ?? modelChoice(state.models[0]);
        if (!state.choice) state.issue = 'list';
      }
    } catch {
      state.issue = choice ? 'unknown' : 'list';
    } finally {
      state.busy = false;
      this.changed();
    }
  }

  async applyModel(slot) {
    const state = this.modelState;
    if (state.busy || !this.connection || !['selected', 'backup', 'reset', 'swap'].includes(slot)) return;
    const choice = slot === 'swap' ? this.codex.backup : state.verified;
    if (slot !== 'reset' && !modelChoice(choice)) return;
    const previous = this.codex;
    if (slot === 'reset') this.codex = {};
    else if (slot === 'swap') this.codex = { selected: choice };
    else this.codex = { ...previous, [slot]: modelChoice(choice) };
    if (this.codex.backup && this.codex.selected?.model === this.codex.backup.model) this.codex.backup = null;
    try { await this.save(); }
    catch (error) { this.codex = previous; throw error; }
    state.verified = null;
    state.issue = null;
    state.applied = true;
  }

  async syncUsage(mode) {
    if (!this.connection?.usageHelperAvailable || this.usageBusy || this.closed) return;
    const device = this.connection;
    this.usageBusy = true;
    this.usageResult = null;
    this.changed();
    try {
      const result = await helper('tokscale-usage', device.url, mode);
      if (this.connection === device) {
        this.usageResult = result;
        if (result.sharing) device.sharing = result.sharing;
        if (result.history === 'off') device.sharing = null;
        if (['auto', 'upload', 'enable', 'quota-on'].includes(mode)) {
          const now = Date.now();
          if (['sent', 'partial'].includes(result.history) || result.quota === 'sent') this.lastUsageAt = now;
          const retry = !['sent', 'empty', 'unchanged'].includes(result.history) || !['off', 'sent'].includes(result.quota);
          const deadline = afterAttempt(now, retry);
          this.nextUsageAt = mode === 'quota-on' ? Math.min(this.nextUsageAt, deadline) : deadline;
        }
      }
    } catch {
      if (this.connection === device) {
        this.usageResult = { history: 'unavailable', quota: 'unavailable' };
        if (mode === 'auto') this.nextUsageAt = afterAttempt(Date.now(), true);
      }
    } finally {
      this.usageBusy = false;
      this.changed();
      this.wake?.();
    }
  }

  get busy() { return Boolean(this.pending || this.acting); }

  enqueue(action) {
    if (!this.ready || this.busy || this.closed) return false;
    this.pending = action;
    this.changed();
    return true;
  }

  changed() { this.revision++; }

  stopHistory() {
    if (this.historySocket) void helper('history-stop', this.historySocket).catch(() => {});
    this.historySocket = null;
  }

  stop() {
    this.stopHistory();
    this.closed = true;
    this.pending = null;
    this.wake?.();
  }

  /** @param {import('gpui-kit').AsyncContext} cx */
  async run(cx) {
    this.waitForLaunch = ms => cx.sleep(ms);
    let sync = true;
    while (!this.closed) {
      if (this.pending) {
        const action = this.pending;
        this.pending = null;
        this.acting = true;
        sync = true;
        try { await action(this); this.actionError = ''; }
        catch (error) { this.actionError = error.message; }
        finally { this.acting = false; }
        if (this.closed) return;
        this.changed();
        cx.notify();
      }
      try {
        await this.poll(sync);
        this.pollError = this.wakeIssue ? 'Herdr is reconnecting to the cafe.' : '';
      } catch (error) { this.pollError = error.message; }
      if (this.closed) return;
      this.changed();
      cx.notify();
      if (this.pending) continue;
      const automatic = this.dispatchEnabled && this.connection?.usageHelperAvailable && this.connection.sharing?.enabled;
      if (automatic && !this.usageBusy && Date.now() >= this.nextUsageAt) void this.syncUsage('auto');
      const actionQueued = new Promise(resolve => { this.wake = () => resolve('action'); });
      const idle = Boolean(this.dispatchEnabled && this.connection && this.wakeMode !== 'legacy' && !this.viewing && !this.hasActiveSession());
      const settled = idle && this.sessions.some(session => this.usable(session.profile) && this.taskStatus.get(session.task) === 'turn-finished');
      const wait = idle ? this.waitForWake(cx, settled).then(outcome => ({ outcome })) : cx.sleep(this.viewing ? 400 : 2500).then(() => 'poll');
      const watchLocal = idle && this.sessions.some(session => watchesStandby(this.taskStatus.get(session.task)));
      const localCheck = watchLocal ? cx.sleep(this.pollError ? 10_000 : 1_000).then(() => 'local')
        : idle && (this.studioEnabled || this.profiles.length || this.permissions?.agents.length) ? cx.sleep(discoveryInterval).then(() => 'discovery') : new Promise(() => {});
      // A first-run check moves on its own clock, without asking the cafe.
      // While a task runs, the regular poll above already advances it.
      const checkTick = this.checkAgain && idle ? cx.sleep(this.checkAgain).then(() => 'check') : new Promise(() => {});
      const events = [wait, actionQueued, localCheck, checkTick];
      if (this.studioEnabled && !this.studioBusy && idle) events.push(cx.sleep(Math.max(500, this.nextStudioAt - Date.now())).then(() => 'discovery'));
      if (automatic && idle && !this.usageBusy) events.push(cx.sleep(Math.max(1000, this.nextUsageAt - Date.now())).then(() => 'usage'));
      const queuedAction = cx.timer.every(250, () => { if (this.pending) this.wake?.(); });
      const result = await Promise.race(events).finally(() => queuedAction.cancel());
      const outcome = typeof result === 'string' ? result : result.outcome;
      this.wake = null;
      if (this.closed) return;
      if (typeof result !== 'string') {
        this.wakeWait = null;
        // Replace a normally expired listener before running local discovery.
        // If a local check wins while it completes, consume its outcome next loop.
        if (outcome === 'idle' || outcome === 'idle-settled') void this.waitForWake(cx, settled);
      }
      if (outcome === 'revoked') {
        this.activate(null);
        await helper('forget').catch(() => undefined);
        this.actionError = 'The cafe revoked this desktop. Pair again to reconnect.';
      }
      sync = ['wake', 'wake-settled', 'legacy', 'unsupported-settled', 'poll', 'action'].includes(outcome) ||
        (outcome === 'local' || outcome === 'check' && watchLocal) && (this.replyRetryDue() || this.placementRetryDue() || await this.standbyChanged());
    }
  }

  wakeMac() {
    if (!this.dispatchEnabled || !this.keepAwake || !this.connection || this.closed || Date.now() < this.awakeUntil) return;
    this.awakeUntil = Date.now() + 8000;
    // Short AC-only assertion. It outlives neither the receiver nor a crash by more than 12 seconds.
    void exec('/usr/bin/caffeinate', ['-s', '-t', '12'], { timeout: 15_000 }).catch(() => undefined);
  }

  hasActiveSession() {
    return this.sessions.some(session => {
      const status = this.taskStatus.get(session.task);
      return this.usable(session.profile) && !['ended', 'launch-failed'].includes(status) &&
        (!watchesStandby(status) || status === 'turn-finished' && this.wakeMode === 'older-socket');
    });
  }

  settledSignature() {
    const live = new Map(terminals().map(terminal => [terminal.address, terminal]));
    return JSON.stringify(this.sessions.filter(session => watchesStandby(this.taskStatus.get(session.task)))
      .map(session => {
        const terminal = live.get(session.address);
        const profile = this.usable(session.profile);
        const exact = profile && matches(profile, session, terminal);
        return [session.id, Boolean(profile), terminalSignature(exact ? terminal : null),
          ...(this.teamReports && exact ? [teammates(session.address, this.withParents([...live.values()]))] : [])];
      }));
  }

  async standbyChanged() {
    if (this.settledSignature() !== this.lastSettledSignature) return true;
    // The Desktop snapshot can omit a remote terminal. Check one exact Core
    // binding per interval, without asking the cafe while merely waiting.
    if (Date.now() < this.nextStandbyProbe) return false;
    const live = new Map(terminals().map(terminal => [terminal.address, terminal]));
    const candidates = this.sessions.filter(session => {
      if (!watchesStandby(this.taskStatus.get(session.task)) || !session.address) return false;
      const profile = this.usable(session.profile);
      return profile && !matches(profile, session, live.get(session.address));
    });
    if (!candidates.length) return false;
    this.nextStandbyProbe = Date.now() + 5000;
    const session = candidates[this.standbyProbeIndex++ % candidates.length];
    const profile = this.usable(session.profile);
    try {
      const terminal = await terminalFor(profile, session);
      return !this.closed && this.usable(session.profile) === profile &&
        terminalSignature(terminal) !== (this.reportedTerminalSignatures.get(session.id) ?? null);
    } catch {
      // Core itself may be temporarily unreachable; don't advertise a change
      // just because the probe failed to observe the terminal.
      return false;
    }
  }

  replyRetryDue(now = Date.now()) {
    return [...this.replyUploads.values()].some(entry => entry.nextAt <= now && now < entry.until);
  }

  uploadReply(connection, report, target, replyNonce, turn, replyLifecycle) {
    if (!Number.isSafeInteger(turn) || (this.numberedReplies && turn < 1) || this.replyTurns.get(report.session) === turn) return;
    const now = Date.now();
    let entry = this.replyUploads.get(report.session);
    // A different turn waits for the prior operation to settle.
    if (entry?.pending || (entry?.turn === turn && !(entry.nextAt <= now && now < entry.until))) return;
    if (!entry || entry.turn !== turn) {
      entry = { turn, until: now + captureLifetime, nextAt: now, tries: 0, pending: false };
      this.replyUploads.set(report.session, entry);
    }
    entry.pending = true;
    entry.nextAt = Infinity;
    const retry = held => {
      // The short window is for a Stop hook that has not written yet. A reply
      // that is written and only waits for the cafe is offered again until it
      // is taken or the session leaves this turn.
      // Once held it stays held: a helper that fails to run on a later try
      // has not lost the written reply.
      if (held) entry.held = true;
      if (entry.held) entry.until = Infinity;
      const delay = retryDelays[entry.tries++] ?? (entry.held ? heldReplyDelay : undefined);
      if (delay !== undefined && Date.now() + delay < entry.until) entry.nextAt = Date.now() + delay;
    };
    const upload = { ...target, terminal: report.terminal, ...(this.numberedReplies && { turn }),
      session: { ...target.session, replyNonce, ...(replyLifecycle && { replyLifecycle }) } };
    void helper('reply-upload', connection.url, JSON.stringify(upload))
      .then(result => {
        if (this.closed || this.connection !== connection || this.replyUploads.get(report.session) !== entry) return;
        if (result?.retry) retry(result.held === true);
        else {
          this.replyTurns.set(report.session, turn);
          this.replyUploads.delete(report.session);
        }
      })
      .catch(() => retry(false))
      .finally(() => { entry.pending = false; });
  }

  async waitForWake(cx, settled) {
    if (this.wakeWait) return this.wakeWait;
    const connection = this.connection;
    const mode = settled && this.wakeMode !== 'settled' ? 'check-settled' : this.wakeMode;
    const delay = this.wakeDelay;
    const pending = (async () => {
      const result = await helper('wake', connection.url, mode).catch(() => 'retry');
      if (this.closed || this.connection !== connection) return 'idle';
      if (result === 'legacy') this.wakeMode = 'legacy';
      else if (result === 'wake-settled' || result === 'idle-settled') this.wakeMode = 'settled';
      else if (result === 'unsupported-settled') this.wakeMode = 'older-socket';
      else if (result === 'wake' || result === 'idle') this.wakeMode = this.wakeMode === 'older-socket' ? 'older-socket' : 'socket';
      this.wakeIssue = result === 'retry';
      if (result === 'retry') {
        this.wakeMode = 'check';
        await cx.sleep(delay);
        this.wakeDelay = Math.min(30_000, delay * 2);
      } else this.wakeDelay = 500;
      return result;
    })();
    this.wakeWait = pending;
    return pending;
  }

  async poll(sync) {
    if (!this.ready) {
      this.target = await helper('target');
      if (this.closed) return;
      const connection = await helper('load');
      if (this.closed) return;
      this.activate(connection, connection ? await helper('load-state', connection.url) : null);
      if (this.closed) return;
      if (!this.connection) this.pairing = await helper('pending');
      this.ready = true;
    }
    if (this.closed) return;
    if (this.pairing) {
      const result = await helper('poll');
      if (this.closed) return;
      if (result.status === 'approved') {
        this.activate(result.connection);
        this.justPaired = true;
        sync = true;
        this.pairing = null;
        this.actionError = '';
      } else if (result.status === 'expired' || result.status === 'denied') {
        this.pairing = null;
        this.actionError = `Pairing ${result.status}.`;
      }
    }
    if (!this.refreshed || Date.now() - this.refreshed >= discoveryInterval) await this.refresh();
    if (!this.dispatchEnabled || this.closed || this.busy) return;
    await this.advanceChecks();
    if (!this.connection || this.closed || this.busy) return;
    const profiles = this.availableProfiles();
    if (this.studioEnabled && !this.studioBusy && Date.now() >= this.nextStudioAt) {
      const current = this.connection;
      const local = this.profiles.find(row => row.on === null && row.lifecycle === 'codex' && this.usable(row.id));
      this.studioBusy = true;
      void helper('studio', current.url, local?.id ?? '').then(active => {
        if (current === this.connection && !active) this.studioEnabled = false;
      }).catch(() => {}).finally(() => {
        this.studioBusy = false;
        this.nextStudioAt = Date.now() + 12000;
      });
    }
    const offlineProfiles = this.offlineProfiles(profiles);
    // An approved machine reconnecting can make the first task dispatchable.
    // Discovery stays local; only a changed advertisement wakes up the cafe.
    if (sync || this.profileSignature(profiles, offlineProfiles) !== this.lastAdvertisedProfiles) await this.sync(profiles);
  }

  activate(connection, state = null) {
    this.usageResult = null;
    this.stopHistory();
    this.historySupported = false;
    this.justPaired = false;
    this.connection = connection;
    this.studioEnabled = false;
    this.nextStudioAt = 0;
    this.nextUsageAt = 0;
    this.lastUsageAt = 0;
    this.wakeWait = null;
    this.wakeMode = 'check';
    this.wakeIssue = false;
    this.wakeDelay = 500;
    this.nextStandbyProbe = 0;
    this.standbyProbeIndex = 0;
    this.lastSettledSignature = undefined;
    this.profileAvailability = false;
    this.turnReports = false;
    this.numberedReplies = false;
    this.approvals = false;
    this.teamReports = false;
    this.detailReports = false;
    this.agentSessionReports = false;
    this.agentSessionChecks.clear();
    this.replyCapture = undefined;
    this.checkStarts.clear();
    this.checkAttempts.clear();
    this.checkAgain = null;
    this.checkPause = 0;
    this.parents = new Map();
    this.lastAdvertisedProfiles = this.profileSignature([], []);
    this.codex = { selected: modelChoice(state?.codex?.selected), backup: modelChoice(state?.codex?.backup) };
    this.modelState = {};
    this.permissions = readPermissions(state?.permissions);
    this.profiles = permittedProfiles(this.permissions, state?.profiles);
    this.keepAwake = state?.keepAwake === true;
    this.sessions = state?.sessions ?? [];
    this.viewing = false;
    this.taskStatus.clear();
    this.replyTurns.clear();
    this.assistance = [];
    this.assistanceSent.clear();
    this.assistanceNotice = '';
    this.reportedTerminalSignatures.clear();
    this.placementAttempts.clear();
    this.replyUploads.clear();
    this.fileRelay = false;
    this.unsaved = false;
  }

  async save() {
    if (!this.connection || this.closed) return;
    this.unsaved = true;
    // Manual prompts live only in this bridge.
    const sessions = this.sessions.map(({ task, profile, id, command, address, preview, shown, recoveryReleased, replyNonce, replyLifecycle, replyPolicy, ownedSpace, agentSession }) => ({ task, profile, id, command, address, ...(preview && { preview }), ...(isOwnedSpace(ownedSpace, null) ? { ownedSpace } : {}), ...(shown ? { shown } : {}), ...(recoveryReleased ? { recoveryReleased } : {}), ...(replyPolicy === 1 && replyNonce ? { replyNonce, replyLifecycle, replyPolicy } : {}), ...(uuid(agentSession) ? { agentSession } : {}) }));
    const state = { codex: this.codex, permissions: this.permissions, profiles: this.profiles, sessions, keepAwake: this.keepAwake };
    await helper('save-state', this.connection.url, JSON.stringify(state));
    this.unsaved = false;
  }

  async refresh() {
    this.catalog = await discovery();
    this.refreshed = Date.now();
    await this.includeNewPermissionSpaces();
  }

  async includeNewPermissionSpaces() {
    const connection = this.connection;
    if (!this.dispatchEnabled || !connection || this.closed || !this.permissions || !this.catalog) return;
    const opts = this.permissionOptions();
    const selection = editablePermissions(this.permissions, opts.spaces);
    const plan = () => planPermissions(selection, this.profiles,
      automaticPermissionDiscoveries(this.profiles, this.permissionOptions().discovered));
    const next = plan();
    if (next.profiles.length > dispatchProfileLimit || (!next.added.length && this.permissions.version === 2)) return;
    await this.savePermissionPlan(next, connection, plan);
  }

  async response(promise, connection) {
    const result = await promise;
    if (result.status === 401 || result.status === 403) {
      if (!this.closed && this.connection === connection) {
        this.activate(null);
        await helper('forget');
      }
      throw new Error('The cafe revoked this desktop. Pair again to reconnect.');
    }
    if (result.status === 409) return null;
    if (result.status < 200 || result.status >= 300) throw Object.assign(new Error(`The cafe is unavailable (HTTP ${result.status}).`), { status: result.status });
    return result.body;
  }

  post(op, connection = this.connection) {
    return this.response(helper('request', connection.url, JSON.stringify(op)), connection);
  }

  usable(id) {
    if (this.closed || !this.connection || !this.catalog) return;
    return this.profiles.find(profile => profile.id === id && allowed(profile, this.catalog));
  }

  availableProfiles() {
    return this.profiles.filter(profile => this.usable(profile.id)).slice(0, dispatchProfileLimit).map(displayProfile);
  }

  offlineProfiles(available) {
    const online = new Set(available.map(profile => profile.id));
    return this.profiles.filter(profile => !online.has(profile.id)).slice(0, dispatchProfileLimit - available.length).map(displayProfile);
  }

  profileSignature(available, offline, negotiated = this.profileAvailability) {
    return JSON.stringify(negotiated ? [available, offline] : available);
  }

  async advertise(connection, profiles, reports, nativeTurns, teams = new Map(), agents = new Map()) {
    // An older cafe refuses the prompt field, so the plain body never has it.
    // The same goes for the error's reason.
    const plain = reports.map(row => {
      const copy = { ...row };
      delete copy.prompt;
      delete copy.detail;
      return copy;
    });
    const body = { op: 'sync', profiles, reports: plain, ...(this.fileRelay && { fileRelay: true }) };
    const extended = this.profileAvailability === true;
    const history = this.historySupported === true && ['macos', 'linux'].includes(herdrWindow()?.platform);
    const offline = extended ? this.offlineProfiles(profiles) : [];
    const turnReports = this.turnReports === true;
    const approvals = this.approvals === true;
    const details = this.detailReports === true;
    const negotiated = reports.map(row => {
      const copy = { ...row };
      if (!approvals) delete copy.prompt;
      if (!details) delete copy.detail;
      return copy;
    });
    const observedTurns = negotiated.map(row => {
      if (!turnReports) return row;
      const turn = nativeTurns.get(row.session);
      return row.terminal && Number.isSafeInteger(turn) && turn > 0 ? { ...row, turn } : row;
    });
    // A cafe that has not said `teammates: true` refuses the field.
    const teamReports = this.teamReports === true;
    const withTeams = teamReports ? observedTurns.map(row => teams.has(row.session) ? { ...row, teammates: teams.get(row.session) } : row) : observedTurns;
    // A cafe that has not said `agentSessions: true` refuses the field too.
    const agentSessions = this.agentSessionReports === true;
    const observed = agentSessions ? withTeams.map(row => agents.has(row.session) ? { ...row, agentSession: agents.get(row.session) } : row) : withTeams;
    let result;
    try {
      result = await this.post({ ...body, reports: observed, ...(extended && { offlineProfiles: offline }),
        ...(history && { terminalHistory: true }) }, connection);
    } catch (error) {
      if ((!extended && !history && !turnReports && !approvals && !teamReports && !details && !agentSessions) || error.status !== 400 || this.closed || this.connection !== connection) throw error;
      this.profileAvailability = false;
      this.turnReports = false;
      this.approvals = false;
      this.teamReports = false;
      this.detailReports = false;
      this.agentSessionReports = false;
      this.historySupported = false;
      this.stopHistory();
      result = await this.post(body, connection);
      return { result, signature: this.profileSignature(profiles, [], false), compatible: true };
    }
    return { result, signature: this.profileSignature(profiles, offline, extended) };
  }

  async sync(profiles = this.availableProfiles()) {
    const connection = this.connection;
    const live = new Map(terminals().map(terminal => [terminal.address, terminal]));
    let recovered = false;
    const reportTurns = new Map();
    const terminalSignatures = new Map();
    const teams = new Map();
    const family = this.teamReports ? await this.family([...live.values()]) : [];
    if (this.agentSessionReports && await this.pinAgentSessions(connection)) recovered = true;
    const reports = (await Promise.all(this.sessions.map(async session => {
      const profile = this.usable(session.profile);
      if (!profile) return null;
      if (this.taskStatus.get(session.task) === 'ended') return { task: session.task, session: session.id, status: 'ended', terminal: null, canSend: false };
      if (!session.address) {
        // A Core launch can survive losing its response. Adopt only an exact tagged match.
        const terminal = [...live.values()].find(terminal => matches(profile, { ...session, address: terminal.address }, terminal));
        if (terminal) {
          session.address = terminal.address;
          recovered = true;

        }
      }
      const snapshot = live.get(session.address);
      const inSnapshot = matches(profile, session, snapshot);
      const terminal = inSnapshot ? snapshot : session.address ? await terminalFor(profile, session).catch(() => null) : null;
      // Helpers come from the same snapshot as their lead; a lead missing
      // from it sends no list, and the cafe keeps the last one.
      if (this.teamReports && inSnapshot && snapshot.state === 'live') teams.set(session.id, teammates(session.address, family));
      const status = session.address ? terminal ? lifecycle(profile, terminal) : 'unavailable' : 'launch-failed';
      if (terminal?.state === 'live') {
        // Older clients persisted a queued placement as shown. Retry only if
        // it had never released native recovery and no pane is attached.
        if (session.shown && !session.recoveryReleased && !panes().some(pane => pane.terminal === session.address)) {
          session.shown = false;
          recovered = true;
        }
        if (!session.shown && this.reveal(profile, session)) {
          session.shown = true;
          recovered = true;
        }
      }
      if (session.shown && !session.recoveryReleased && terminal && await releaseShellRecovery(profile, session, terminal).catch(() => false)) {
        session.recoveryReleased = true;
        recovered = true;
      }
      if (status === 'turn-finished' && this.taskStatus.get(session.task) !== status && this.connection?.sharing?.enabled) {
        this.nextUsageAt = afterActivity(this.nextUsageAt, this.lastUsageAt, Date.now());
      }
      this.taskStatus.set(session.task, status);
      // A task whose agent reports is past every first-run screen. After the
      // barista asked for a new check, only a terminal started since then
      // counts: an older one says nothing about a fresh start.
      if (checkable(profile) && profile.firstRun !== 'ready' && ['working', 'idle', 'turn-finished', 'blocked'].includes(status) &&
          (profile.firstRunAsked === undefined || terminal?.created_ms > profile.firstRunAsked)) {
        profile.firstRun = 'ready';
        delete profile.firstRunNote;
        delete profile.firstRunAsked;
        recovered = true;
      }
      const detail = this.detailReports && status === 'agent-error' ? agentDetail(terminal) : null;
      if (profile.on === null && profile.lifecycle === 'codex' && status === 'agent-error' && this.modelState.failedSession !== session.id) {
        const issue = modelIssue(agentDetail(terminal) ?? '');
        if (issue !== 'unknown') {
          this.modelState.failedSession = session.id;
          this.modelState.issue = issue;
          this.modelState.applied = false;
        }
      }
      reportTurns.set(session.id, terminal?.turn);
      if (watchesStandby(status)) terminalSignatures.set(session.id, terminalSignature(terminal));
      const binding = await terminalBinding(profile, session, terminal);
      return { task: session.task, session: session.id, status, terminal: binding, canSend: Boolean(binding && sendStatus(profile, terminal)), ...(this.fileRelay && profile.on === null && { fileRelay: true }),
        // The helper reads the request from Core and replaces this, or drops it.
        ...(this.approvals && status === 'blocked' && binding && { prompt: true }),
        // Sent only after the cafe said `details: true`; an older cafe refuses the field.
        ...(detail && { detail }) };
    }))).filter(Boolean);
    if (connection !== this.connection || this.closed) return;
    if (recovered || this.unsaved) await this.save();
    if (this.closed || this.busy) return;
    const settledSignature = this.settledSignature();
    const advertised = profiles.filter(profile => this.usable(profile.id));
    const agents = new Map(this.sessions.map(session => [session.id, agentSessionOf(session)]).filter(([, agent]) => agent));
    const { result, signature, compatible } = await this.advertise(connection, advertised, reports, reportTurns, teams, agents);
    if (!result || this.closed || connection !== this.connection) return;
    this.lastAdvertisedProfiles = signature;
    if (result.studio === true) this.studioEnabled = true;
    this.profileAvailability = !compatible && result.profileAvailability === true;
    this.historySupported = !compatible && result.terminalHistory === true;
    if (!this.historySupported) this.stopHistory();
    const learnedTurnReports = !this.turnReports && !compatible && result.turnReports === true;
    this.turnReports = !compatible && result.turnReports === true;
    this.numberedReplies = result.replyTurns === true;
    // The cafe can switch phone answers off (HERDR_REMOTE_APPROVAL) without a new mod.
    this.approvals = !compatible && result.approvals === true;
    this.teamReports = !compatible && result.teammates === true;
    this.detailReports = !compatible && result.details === true;
    this.agentSessionReports = !compatible && result.agentSessions === true;
    // A first-run check starts Codex with the reply hooks only where a task would.
    this.replyCapture = result.replyCapture === true;
    // A finished terminal may go straight into standby after the capability
    // handshake. Make one local check carry its initial bound counter.
    this.lastSettledSignature = learnedTurnReports &&
      reports.some(report => report.status === 'turn-finished' && report.terminal) ? undefined : settledSignature;
    this.reportedTerminalSignatures = terminalSignatures;
    this.updateAssistance(result.assistance, reports, reportTurns);

    const finished = new Set(reports.filter(report => report.status === 'turn-finished').map(report => report.session));
    for (const [session, entry] of this.replyUploads) {
      if (!entry.pending && !finished.has(session)) this.replyUploads.delete(session);
    }
    for (const report of reports) {
      if (report.status !== 'turn-finished') continue;
      const target = this.targetFor(report, reports);
      const session = this.sessions.find(item => item.id === report.session);
      if (target && session?.replyPolicy === 1 && session.replyNonce) {
        this.uploadReply(connection, report, target, session.replyNonce, reportTurns.get(report.session), session.replyLifecycle);
      }
    }
    this.fileRelay = result.fileRelay === true;

    for (const offer of Array.isArray(result.inputs) ? result.inputs.slice(0, 4) : []) {
      if (this.busy) break;
      const target = this.targetFor(offer, reports.filter(report => report.canSend));
      if (!target || !uuid(offer.id) || this.deliveries.has(offer.task)) continue;
      this.deliveries.add(offer.task);
      void helper('deliver', connection.url, JSON.stringify({ ...target, input: offer.id, terminal: offer.terminal, ...(offer.file === true && { file: true }) }))
        .catch(() => undefined).finally(() => this.deliveries.delete(offer.task));
    }

    // An answer the barista gave on the phone. The helper presses only the
    // request they saw, after reading it again; never anything on its own.
    for (const offer of this.approvals && Array.isArray(result.answers) ? result.answers.slice(0, 4) : []) {
      if (this.busy) break;
      const target = this.targetFor(offer, reports.filter(report => report.status === 'blocked'));
      if (!target || !uuid(offer.id) || !/^[A-Za-z0-9_-]{43}$/.test(offer.prompt) || this.deliveries.has(offer.task)) continue;
      this.deliveries.add(offer.task);
      void helper('answer', connection.url, JSON.stringify({ ...target, terminal: offer.terminal, prompt: offer.prompt, id: offer.id }))
        // A helper that stopped after taking the answer may have pressed it.
        .then(outcome => outcome === 'unknown', () => true)
        .then(unclear => { if (unclear) this.actionError = 'A phone answer may not have reached the agent. Check the terminal.'; })
        .finally(() => this.deliveries.delete(offer.task));
    }

    const views = Array.isArray(result.views) ? result.views.slice(0, 4) : [];
    this.viewing = views.length > 0;
    await Promise.all(views.map(async view => {
      const target = this.targetFor(view, reports);
      if (!target || this.busy || !uuid(view.view)) return;
      await this.response(helper('frame', connection.url, JSON.stringify({ ...target, view: view.view, terminal: view.terminal })), connection);
    }));
    if (this.historySupported) {
      // Exactly one history request at a time; a regular foreground frame
      // remains independent while the native side takes a bounded capture.
      const requested = views.find(view => historyRequest(view.view) && historyRequest(view.history?.request) &&
        (view.history.cursor === null || historyCursor(view.history.cursor)) && this.targetFor(view, reports));
      if (requested && !this.deliveries.has(requested.task) && !this.busy)
        await this.sendHistory(connection, this.targetFor(requested, reports), requested);
    }

    const next = Array.isArray(result.pending) && result.pending.find(entry => uuid(entry.task) && this.usable(entry.profile) && !this.sessions.some(session => session.task === entry.task));
    if (!next || this.closed || this.busy || connection !== this.connection) return;
    const profile = this.usable(next.profile);
    const command = await prepare(profile);
    if (this.closed || this.busy) return;
    const id = await helper('id');
    if (this.busy || !uuid(id) || !this.usable(profile.id) || connection !== this.connection) return;
    const ownedSpace = await helper('owned-space', profile.core);
    if (!isOwnedSpace(ownedSpace, null)) return;
    const captureAllowed = ['claude', 'codex'].includes(profile.lifecycle);
    const capture = result.replyCapture === true && captureAllowed && profile.on === null
      ? await helper('reply-args', connection.url, id, profile.lifecycle).catch(() => null) : null;
    if (this.closed || this.busy || connection !== this.connection || !this.usable(profile.id)) return;
    const job = await this.post({ op: 'claim', task: next.task, profile: profile.id, session: id, ...(capture ? { shareReplies: true } : {}) }, connection);
    if (!job || job.task !== next.task || job.profile !== profile.id || !validPrompt(job.prompt) ||
        connection !== this.connection || !this.usable(profile.id)) return;
    const session = { task: next.task, profile: profile.id, id, command, address: null, ownedSpace, ...(profile.lifecycle === 'generic' ? { prompt: job.prompt } : {}) };
    if (capture) {
      session.replyNonce = capture.nonce;
      session.replyLifecycle = profile.lifecycle;
      session.replyPolicy = 1;
    }
    this.sessions = [session, ...this.sessions].slice(0, 100);
    for (const id of this.placementAttempts.keys()) {
      if (!this.sessions.some(item => item.id === id)) this.placementAttempts.delete(id);
    }
    await this.save();
    try {
      if (!this.usable(profile.id)) return;
      await verifyWorkspace(profile);
      const team = await this.teamFor(profile, command, next.task);
      if (connection === this.connection && this.usable(profile.id)) {
        const brief = profile.lifecycle === 'studio'
          ? job.preview && uuid(job.preview.projectId) && uuid(job.preview.taskId) ? job.preview.projectId + ':' + job.preview.taskId : ''
          : leadPrompt(team?.brief, job.prompt);
        const start = () => launch({ ...profile, codex: this.codex.selected }, command, session.task, id, brief, capture?.args, ownedSpace, team);
        session.address = profile.lifecycle === 'studio' && brief
          ? await launchStudio(profile, session, start, this.waitForLaunch, terminals, async () => {
            await verifyWorkspace(profile);
            return !this.closed && !this.busy && connection === this.connection && this.usable(profile.id) === profile;
          })
          : await start();
        if (profile.on === null && job.preview && uuid(job.preview.projectId) && uuid(job.preview.taskId)) {
          session.preview = { projectId: job.preview.projectId, taskId: job.preview.taskId };
        }
        session.shown = this.reveal(profile, session);
      }
    } finally {
      if (!this.closed) await this.save();
    }
  }

  // The lead may start helpers on the command line tools the barista
  // approved for this same workspace and computer, but only once the cafe
  // stores and shows them (`teammates: true`); an older cafe gets a solo agent.
  async teamFor(profile, command, task) {
    if (!this.teamReports || !leadClis.has(profile.lifecycle)) return null;
    const paths = new Map([[profile.run[0], command]]);
    const resolve = async name => {
      if (!paths.has(name)) paths.set(name, await executable(name, profile.on).catch(() => null));
      return paths.get(name);
    };
    const profiles = new Map();
    const codexReady = path => {
      if (!profiles.has(path)) profiles.set(path, codexHasProfiles(path, profile.on));
      return profiles.get(path);
    };
    // A Codex lead reaches Core only through the socket its profile allows.
    let socket = null;
    if (profile.lifecycle === 'codex') {
      if (!(await codexReady(command))) return null;
      socket = await coreSocket(profile);
      if (!socket) return null;
    }
    const helpers = [];
    for (const row of this.profiles) {
      const cli = helperCli(row);
      if (!cli || helpers.some(helper => helper.cli === cli) || row.on !== profile.on || row.core !== profile.core ||
        row.space !== profile.space || row.folder !== profile.folder || !this.usable(row.id)) continue;
      const path = await resolve(row.run[0]);
      if (path && (cli !== 'codex' || await codexReady(path))) helpers.push({ cli, path });
    }
    const brief = teamBrief({ lead: leadName(task), folder: profile.folder, helpers, codex: profile.on === null ? this.codex.selected : null });
    return brief ? { brief, socket } : null;
  }

  // Desktop's terminal list carries `parent`. For a build without it, ask Core
  // once per terminal; a terminal's parent never changes.
  async family(list) {
    const missing = list.filter(terminal => typeof terminal?.address === 'string' && !Object.hasOwn(terminal, 'parent') &&
      !this.parents.has(terminal.address)).slice(0, 24);
    await Promise.all(missing.map(async terminal => {
      const result = await hc(['get', terminal.address, '--json']).catch(() => null);
      let full = null;
      try { full = result?.code === 0 ? JSON.parse(result.stdout) : null; } catch { /* asked again next round */ }
      if (full && typeof full === 'object') {
        this.parents.set(terminal.address, { parent: typeof full.parent === 'string' ? full.parent : null, created_ms: full.created_ms, argv: full.argv });
      }
    }));
    if (this.parents.size > 512) this.parents = new Map([...this.parents].slice(-256));
    return this.withParents(list);
  }

  withParents(list) {
    return list.map(terminal => !terminal || Object.hasOwn(terminal, 'parent') || !this.parents.has(terminal.address) ? terminal
      : { ...this.parents.get(terminal.address), ...terminal, parent: this.parents.get(terminal.address).parent });
  }

  placementRetryDue() {
    return this.sessions.some(session => !session.shown && this.usable(session.profile) &&
      ['turn-finished', 'manual-start'].includes(this.taskStatus.get(session.task)) &&
      (this.placementAttempts.get(session.id)?.next ?? Infinity) <= Date.now());
  }

  reveal(profile, session) {
    if (!this.usable(profile.id)) return false;
    const address = session.address;
    // Core labels drive adoption. A pane is confirmation; never move a tab
    // or select another Space to make it visible in the background.
    if (panes().some(pane => pane.terminal === address)) {
      try {
        if (!placeInMain(profile, address, false, session.ownedSpace)) return false;
        this.placementAttempts.delete(session.id);
        return true;
      } catch { return false; }
    }
    if (!session.ownedSpace) return false;
    const now = Date.now();
    const previous = this.placementAttempts.get(session.id);
    if (previous?.next > now) return false;
    const attempt = (previous?.attempt ?? 0) + 1;
    if (attempt > placementDelays.length + 1) {
      this.placementAttempts.set(session.id, { attempt, next: Infinity });
      this.actionError = 'The task started, but Herdr has not shown its tab in the PA Cafe Space.';
      return false;
    }
    const delay = placementDelays[attempt - 1] ?? placementDelays[0];
    this.placementAttempts.set(session.id, { attempt, next: now + delay });
    return false;
  }

  // Reads the conversation each Codex task pinned at its first prompt. Claude
  // Code needs no lookup: it runs under the task's own session id.
  async pinAgentSessions(connection) {
    const now = Date.now();
    const waiting = this.sessions.filter(session => session.replyPolicy === 1 && session.replyLifecycle === 'codex' &&
      session.replyNonce && !uuid(session.agentSession) && (this.agentSessionChecks.get(session.id) ?? 0) <= now);
    if (!waiting.length) return false;
    const threads = await helper('codex-threads', connection.url, JSON.stringify(waiting.map(session => session.id))).catch(() => null);
    if (connection !== this.connection || this.closed) return false;
    let pinned = false;
    for (const session of waiting) {
      const thread = threads?.[session.id];
      if (uuid(thread)) { session.agentSession = thread; this.agentSessionChecks.delete(session.id); pinned = true; }
      else this.agentSessionChecks.set(session.id, now + agentSessionRetry);
    }
    for (const id of this.agentSessionChecks.keys()) if (!this.sessions.some(session => session.id === id)) this.agentSessionChecks.delete(id);
    return pinned;
  }

  targetFor(offer, reports) {
    if (!reports.some(row => row.task === offer.task && row.session === offer.session && row.terminal === offer.terminal && row.terminal)) return null;
    const session = this.sessions.find(row => row.task === offer.task && row.id === offer.session);
    const profile = session && this.usable(session.profile);
    if (!profile) return null;
    const { id, address, task, command } = session;
    return { profile, session: { id, address, task, command } };
  }

  updateAssistance(offers, reports, turns) {
    const choices = new Map();
    const finished = reports.filter(row => row.status === 'turn-finished');
    const sessions = new Set(this.sessions.map(row => row.id));
    for (const id of this.assistanceSent.keys()) if (!sessions.has(id)) this.assistanceSent.delete(id);
    for (const offer of Array.isArray(offers) ? offers.slice(0, 100) : []) {
      if (!uuid(offer?.task) || !uuid(offer.session) || !Number.isSafeInteger(offer.turn) || offer.turn < 1 ||
          turns.get(offer.session) !== offer.turn || this.assistanceSent.get(offer.session) === offer.turn) continue;
      const target = this.targetFor(offer, finished);
      if (target) choices.set(offer.task, { task: offer.task, session: offer.session, terminal: offer.terminal, turn: offer.turn,
        workspace: target.profile.workspace });
    }
    this.assistance = [...choices.values()];
  }

  async requestHelp({ task, session, terminal, turn }) {
    const connection = this.connection;
    this.assistanceNotice = '';
    const available = this.assistance.some(row => row.task === task && row.session === session && row.terminal === terminal && row.turn === turn);
    if (!available || !connection || this.closed) throw new Error('這一輪已無法送出求助。');
    const result = await this.post({ op: 'request-help', task, session, terminal, turn }, connection);
    if (this.closed || this.connection !== connection) return;
    if (result?.ok !== true) throw new Error('這一輪已無法送出求助。');
    this.assistanceSent.set(session, turn);
    this.assistance = this.assistance.filter(row => row.task !== task);
    this.assistanceNotice = `工作 ${task.slice(-8)} 的求助已送到小屋，等負責住民查看。`;
  }

  async sendHistory(connection, target, view) {
    if (this.closed || this.connection !== connection || !target) return;
    const body = JSON.stringify({ ...target, terminal: view.terminal, view: view.view, history: view.history });
    const upload = async () => {
      if (!this.historySocket) {
        const socket = await helper('history-start').catch(() => null);
        if (this.closed || this.connection !== connection || !this.usable(target.profile.id)) {
          if (socket) void helper('history-stop', socket).catch(() => {});
          return null;
        }
        this.historySocket = socket;
      }
      if (this.historySocket) return helper('history', this.historySocket, connection.url, body);
      return null;
    };
    let result = await upload();
    if (result?.status === 410) {
      this.historySocket = null;
      result = await upload();
    }
    if (!result || result.status === 410) return;
    await this.response(Promise.resolve(result), connection);
  }

  // Check terminals as Core lists them now, by the choice they were started for.
  openChecks() {
    const open = new Map();
    for (const terminal of terminals()) {
      const id = terminal?.labels?.[checkLabel];
      if (typeof id === 'string' && addressMatches({ on: null }, terminal.address) && !open.has(id)) open.set(id, terminal);
    }
    return open;
  }

  // One row per choice that is not known to start cleanly yet.
  checkRows() {
    if (!this.dispatchEnabled || !this.connection) return [];
    const open = this.openChecks();
    return this.profiles.filter(row => checkable(row) && row.firstRun !== 'ready').map(row => checkRow(row, {
      open: open.get(row.id)?.state === 'live', starting: this.checkStarts.has(row.id), note: row.firstRunNote ?? null }));
  }

  needsBarista() {
    return this.dispatchEnabled && Boolean(this.connection) && this.profiles.some(row => checkable(row) && row.firstRun === 'confirm');
  }

  async beginCheck(profile, connection = this.connection) {
    const command = await prepare(profile);
    let hooks = [];
    if (profile.lifecycle === 'codex' && this.replyCapture) {
      const id = await helper('id');
      hooks = uuid(id) ? (await helper('reply-args', connection.url, id, 'codex').catch(() => null))?.args ?? [] : [];
    }
    if (this.closed || connection !== this.connection || !this.usable(profile.id)) throw new Error('The approved workspace changed.');
    const address = await startCheck({ ...profile, codex: this.codex.selected }, command, hooks);
    this.checkStarts.set(profile.id, { address, at: Date.now() });
    return address;
  }

  // Every approved Claude Code or Codex choice on this computer is started
  // once with no task. The result stays on the choice: `ready` (it reported),
  // `confirm` (it waits at a screen of its own, and its terminal stays open
  // for the barista), or `failed`. After that only the barista tries again.
  async advanceChecks() {
    if (!this.dispatchEnabled || this.closed || !this.catalog) return;
    const connection = this.connection;
    const now = Date.now();
    const open = this.openChecks();
    let changed = false;
    let waiting = false;
    const settle = (profile, state, note = null) => {
      profile.firstRun = state;
      // The reason is saved with the result, so Settings still says why after a restart.
      if (note) profile.firstRunNote = String(note).slice(0, detailLimit);
      else delete profile.firstRunNote;
      if (state === 'ready') delete profile.firstRunAsked;
      this.checkStarts.delete(profile.id);
      this.checkAttempts.delete(profile.id);
      changed = true;
    };
    for (const [id, terminal] of open) {
      const profile = connection && this.profiles.find(row => row.id === id);
      // The choice was removed, or already starts cleanly: nothing left to ask.
      if (!profile || !checkable(profile) || terminal.cwd !== profile.folder || profile.firstRun === 'ready') {
        await endCheck(terminal.address);
        this.checkStarts.delete(id);
        open.delete(id);
        continue;
      }
      if (!this.checkStarts.has(id)) this.checkStarts.set(id, { address: terminal.address, at: Number.isSafeInteger(terminal.created_ms) ? terminal.created_ms : now });
      const outcome = firstRunOutcome(lifecycle(profile, terminal), now - this.checkStarts.get(id).at);
      if (outcome === 'waiting') { waiting = true; continue; }
      if (outcome === 'confirm') {
        if (profile.firstRun !== 'confirm') {
          settle(profile, 'confirm');
          this.checkStarts.set(id, { address: terminal.address, at: 0 });
          // Settings is the mod's one copy that can always be shown; a mod's own
          // command reaches only a copy that is on screen.
          notify({ title: 'PA Cafe：需要你確認一次', level: 'warning', action: { name: 'mod.open', args: { name: 'pacafe-desktop' } },
            body: `${profile.agent} 第一次在「${profile.workspace}」啟動，停在它自己的確認畫面。按這裡處理；確認後，手機派來的工作就不會卡在這一步。` });
        }
        continue;
      }
      const detail = outcome === 'failed' ? agentDetail(terminal) : null;
      await endCheck(terminal.address);
      open.delete(id);
      this.checkStarts.delete(id);
      if (outcome === 'ready') settle(profile, 'ready');
      else if (outcome === 'failed') settle(profile, 'failed', detail ?? '代理程式回報錯誤。');
      // The barista closed a confirmation screen without answering: still unconfirmed.
      else if (profile.firstRun === undefined) settle(profile, 'failed', '代理程式一啟動就結束了。');
    }
    // A launch Core accepted whose terminal never showed up, or went away.
    for (const [id, start] of this.checkStarts) {
      if (open.has(id)) continue;
      if (now - start.at < launchGrace) { waiting = true; continue; }
      this.checkStarts.delete(id);
      const profile = connection && this.profiles.find(row => row.id === id);
      if (profile && profile.firstRun === undefined) settle(profile, 'failed', '試開的終端機不見了。');
    }
    const untried = connection ? this.profiles.filter(row => checkable(row) && row.firstRun === undefined && !open.has(row.id) && this.usable(row.id)) : [];
    const ready = this.replyCapture !== undefined && now >= (this.checkPause ?? 0) && open.size < openCheckLimit;
    if (untried.length && ready && !waiting) {
      const profile = untried[0];
      try {
        await this.beginCheck(profile, connection);
        waiting = true;
      } catch (error) {
        if (this.closed || connection !== this.connection) return;
        const attempts = (this.checkAttempts.get(profile.id) ?? 0) + 1;
        if (attempts >= checkTries) settle(profile, 'failed', error.message);
        else {
          this.checkAttempts.set(profile.id, attempts);
          this.checkPause = now + checkRetryDelay;
        }
      }
    }
    if (this.closed || connection !== this.connection) return;
    this.checkAgain = waiting ? 1000
      : untried.length && open.size < openCheckLimit ? this.replyCapture === undefined ? 5000 : Math.max(1000, (this.checkPause ?? 0) - now)
      : open.size ? 3000 : null;
    if (changed) await this.save();
  }

  // The barista asks again: for one choice, or for every one not known ready
  // (`all` also asks the ready ones again, after an agent or Node update).
  async recheck(id = null, all = false) {
    for (const row of this.profiles) {
      if (!checkable(row) || (id ? row.id !== id : !all && row.firstRun === 'ready')) continue;
      delete row.firstRun;
      delete row.firstRunNote;
      row.firstRunAsked = Date.now();
      this.checkAttempts.delete(row.id);
    }
    this.checkPause = 0;
    await this.save();
    await this.advanceChecks();
  }

  // The terminal where the barista answers: the open one, or a fresh start.
  async confirmTerminal(id = null) {
    const open = this.openChecks();
    const waiting = this.profiles.filter(row => checkable(row) && this.usable(row.id) && (id ? row.id === id : row.firstRun === 'confirm'));
    const profile = waiting.find(row => open.get(row.id)?.state === 'live') ?? waiting[0];
    if (!profile) throw new Error('沒有需要確認的組合。');
    const terminal = open.get(profile.id);
    if (terminal?.state === 'live') return { profile, address: terminal.address };
    return { profile, address: await this.beginCheck(profile) };
  }

  permissionOptions() {
    const spaces = new Map();
    const agents = new Map();
    const discovered = [];
    const addSpace = row => spaces.set(spacePermissionKey(row), { key: spacePermissionKey(row), name: row.workspace, machine: row.machine, folder: row.folder });
    const addAgent = row => agents.set(row.key, { key: row.key, name: row.agent });
    for (const row of this.profiles) {
      addSpace(row);
      addAgent(row);
    }
    if (!this.catalog) return { spaces: [...spaces.values()], agents: [...agents.values()], discovered };
    for (const space of this.catalog.workspaces) {
      const machine = this.catalog.identities.get(space.machine);
      if (!machine?.id) continue;
      const base = { on: space.machine, core: machine.id, space: space.id, folder: space.folder,
        machine: label(space.machine ?? machine.name), workspace: label(space.name) };
      addSpace(base);
      for (const agent of this.catalog.agents.get(space.machine) ?? []) {
        const lifecycle = adapter(agent);
        if (!agent.installed || !lifecycle) continue;
        const row = { ...base, key: agent.key, agent: label(agent.name), lifecycle, run: agent.run };
        if (!allowed(row, this.catalog)) continue;
        addAgent(row);
        discovered.push(row);
      }
    }
    return { spaces: [...spaces.values()], agents: [...agents.values()], discovered };
  }

  async applyPermissions(selection, fingerprint) {
    const connection = this.connection;
    if (!connection || this.closed) return;
    const plan = () => planPermissions(selection, this.profiles, this.permissionOptions().discovered);
    const pending = plan();
    if (pending.fingerprint !== fingerprint) throw new Error('工作環境有變動，請確認清單後再套用。');
    if (pending.profiles.length > dispatchProfileLimit) throw new Error('最多開放 40 個工作區與 Agent 的組合。');
    await this.savePermissionPlan(pending, connection, plan);
    this.stopHistory();
  }

  async savePermissionPlan(pending, connection, plan) {
    const fingerprint = pending.fingerprint;
    const profiles = [];
    for (const row of pending.profiles) {
      if (row.id) profiles.push(row);
      else {
        const id = await helper('id');
        if (!uuid(id)) throw new Error('無法儲存派工設定。');
        profiles.push({ ...row, id });
      }
    }
    if (this.closed || connection !== this.connection) return;
    if (plan().fingerprint !== fingerprint) throw new Error('工作環境有變動，請確認清單後再套用。');
    const previous = { profiles: this.profiles, permissions: this.permissions, unsaved: this.unsaved };
    this.permissions = pending.permissions;
    this.profiles = profiles;
    try { await this.save(); }
    catch (error) {
      if (connection === this.connection) Object.assign(this, previous);
      throw error;
    }
  }

  async saveTarget(value) {
    const target = await helper('set-target', value);
    if (target.error === 'linked') throw new Error('請先中斷連線或取消配對，再變更小屋網址。');
    if (target.error) throw new Error('請輸入小屋的 HTTPS 網址；本機測試可用 HTTP。不要加路徑。');
    this.target = target;
  }

  async disconnect() {
    await this.post({ op: 'disconnect' });
    if (this.closed) return;
    await helper('forget');
    this.activate(null);
  }

  async cancelPairing() {
    await helper('cancel');
    this.pairing = null;
  }

  async acceptInvite(origin) {
    if (this.target?.origin !== origin) {
      if (this.connection || this.pairing) throw new Error('這台電腦已連到另一間小屋或有待確認的配對。請先核對連線目標。');
      await this.saveTarget(origin);
    }
    if (this.connection || this.closed) return;
    if (!this.pairing) await this.pair();
    if (!this.closed) await this.openApproval();
  }

  async pair() {
    if (!this.target || !this.catalog?.core?.name) throw new Error('Herdr 工作環境尚未就緒。');
    const pairing = await helper('pair', label(this.catalog.core.name).slice(0, 60));
    if (pairing.error === 404) throw new Error(`所選小屋尚未開放 Herdr 配對：${this.target.origin}`);
    if (pairing.error === 'offline') throw new Error(`連不到 ${this.target.origin}。若為本機測試，請確認測試站有開啟。`);
    if (pairing.error) throw new Error(`配對失敗（HTTP ${pairing.error}）：${this.target.origin}`);
    this.pairing = pairing;
  }

  async openApproval() {
    const url = this.pairing?.verificationUrl;
    if (!url) return;
    const platform = herdrWindow()?.platform;
    const commands = platform === 'macos' ? ['open', url] : platform === 'windows' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url];
    const result = await exec(commands[0], commands.slice(1));
    if (result.code !== 0) throw new Error('Open the cafe approval address in your browser.');
  }
}
