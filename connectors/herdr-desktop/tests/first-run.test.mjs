import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { checkLabel, checkName, checkRow, checkTries, checkable, firstRunOutcome, firstRunWait, launchGrace, openCheckLimit } from '../pacafe-desktop/first-run.js';
import { agentDetail, detailLimit } from '../pacafe-desktop/session.js';

// Stub only the native SDK; the check, launch and bridge code run as shipped.
const native = { calls: [], live: [], notes: [], run: null, helperCalls: [], threads: null };
globalThis.__herdrFirstRunTest = native;
const sdk = `
  const host = globalThis.__herdrFirstRunTest;
  export const hc = async args => {
    host.calls.push(args);
    if (args[0] === 'server') return { code: 0, stdout: JSON.stringify({ core: { id: 'core' } }) };
    if (args[0] === 'run') return host.run ? host.run(args) : { code: 0, stdout: JSON.stringify({ address: 't' + (host.calls.filter(call => call[0] === 'run').length + 10) }) };
    return { code: 0, stdout: '' };
  };
  export const terminals = () => host.live;
  export const panes = () => [];
  export const spaces = () => [{ id: 'space', machine: null, folder: '/work/app' }, { id: 'docs', machine: null, folder: '/work/docs' }];
  export const knownAgents = async () => [];
  export const exec = async (command, args) => {
    if (command === 'which') return { code: 0, stdout: '/bin/' + args[0] + '\\n' };
    if (command !== 'node') return { code: 1, stdout: '' };
    host.helperCalls.push(args.slice(1));
    if (args[1] === 'id') return { code: 0, stdout: JSON.stringify('1a2b3c4d-0000-4000-8000-000000000001') };
    if (args[1] === 'reply-args') return { code: 0, stdout: JSON.stringify({ nonce: 'n', args: ['-c', 'hooks.Stop=[stop]'] }) };
    if (args[1] === 'codex-threads') return host.threads ? { code: 0, stdout: JSON.stringify(host.threads(JSON.parse(args[4]))) } : { code: 1, stdout: '' };
    return { code: 1, stdout: '' };
  };
  export const run = () => null;
  export const notify = note => { host.notes.push(note); return 'note'; };
  export const appHome = () => '/fixture/herdr';
  export const window = () => null;
`;
const url = 'data:text/javascript,' + encodeURIComponent(sdk);
const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'herdr' ? { url, shortCircuit: true } : next(specifier, context);
} });
const { adapter, agentArgv, endCheck, launch, startCheck } = await import('../pacafe-desktop/core.js');
const { DispatchBridge } = await import('../pacafe-desktop/bridge.js');
hook.deregister();
delete globalThis.__herdrFirstRunTest;

const start = 1_800_000_000_000;
const choice = (id, lifecycle, fields = {}) => ({ id, on: null, core: 'core', space: 'space', folder: '/work/app', machine: 'Mac', workspace: 'app',
  key: lifecycle, agent: lifecycle === 'codex' ? 'Codex' : 'Claude Code', lifecycle, run: [lifecycle], ...fields });
const checkTerminal = (address, id, fields = {}) => ({ address, state: 'live', cwd: '/work/app', created_ms: Date.now(), status: null, report: null,
  labels: { [checkLabel]: id }, ...fields });
const reported = (app, state, msg) => ({ status: state, report: { app, state, ...(msg && { msg }) } });
const argvOf = call => call.slice(call.indexOf('--') + 1);
const runs = () => native.calls.filter(call => call[0] === 'run');
const ended = () => native.calls.filter(call => call[0] === 'kill' || call[0] === 'rm').map(call => call.join(' '));

function fixture(t, profiles, options) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  return started(profiles, options);
}

// A bridge as Herdr Desktop builds it at start, from the saved choices.
function started(profiles, { replyCapture = true } = {}) {
  Object.assign(native, { calls: [], live: [], notes: [], run: null, helperCalls: [], threads: null });
  const bridge = new DispatchBridge();
  bridge.activate({ url: 'fixture' });
  bridge.profiles = profiles;
  bridge.catalog = {};
  bridge.usable = id => bridge.profiles.find(row => row.id === id);
  bridge.replyCapture = replyCapture;
  bridge.saves = [];
  bridge.save = async () => { bridge.saves.push(bridge.profiles.map(row => row.firstRun ?? null)); };
  return bridge;
}

test('an agent that reports started cleanly; a silent one waits at a screen of its own', () => {
  for (const status of ['idle', 'working', 'turn-finished']) assert.equal(firstRunOutcome(status, 0), 'ready', status);
  assert.equal(firstRunOutcome('unreported', firstRunWait - 1), 'waiting');
  assert.equal(firstRunOutcome('unreported', firstRunWait), 'confirm');
  assert.equal(firstRunOutcome('blocked', 0), 'confirm', 'a request this early is a first-run screen too');
  assert.equal(firstRunOutcome('agent-error', 0), 'failed');
  assert.equal(firstRunOutcome('ended', 0), 'closed');
  assert.equal(firstRunOutcome('unavailable', firstRunWait), 'closed');
});

test('only Claude Code and Codex on this computer are checked', () => {
  assert.ok(checkable(choice('a', 'claude')));
  assert.ok(checkable(choice('a', 'codex')));
  assert.ok(!checkable(choice('a', 'generic')), 'started by hand');
  assert.ok(!checkable(choice('a', 'claude', { on: 'mini' })), 'another machine');
  assert.ok(!checkable(null));
  assert.equal(checkName('1a2b3c4d-0000-4000-8000-000000000001'), 'pa-check-1a2b3c4d-0000');
});

test('the error reason is one line of plain text within the limit', () => {
  const limit = "You've hit your session limit · resets 4:50pm";
  assert.equal(agentDetail({ status: 'error', report: { app: 'claude-code', state: 'error', msg: limit } }), limit, 'Desktop keeps the report beside the word');
  assert.equal(agentDetail({ status: { app: 'codex', state: 'error', msg: limit } }), limit, 'Core reports it as the status itself');
  assert.equal(agentDetail({ status: { state: 'error', msg: ' one\r\n\ttwo \n' } }), 'one two');
  assert.equal(agentDetail({ status: { state: 'error', msg: 'a‮b' } }), null, 'text that reads unlike what it says');
  assert.equal(agentDetail({ status: { state: 'error', msg: 'a\x1b[31mb' } }), null);
  assert.equal(agentDetail({ status: { state: 'error', msg: '   ' } }), null);
  assert.equal(agentDetail({ status: 'error', report: null }), null);
  assert.equal(agentDetail({ status: { state: 'error' } }), null);
  const long = agentDetail({ status: { state: 'error', msg: 'x'.repeat(500) } });
  assert.equal(long.length, detailLimit);
  assert.ok(long.endsWith('…'));
  const pair = agentDetail({ status: { state: 'error', msg: `${'x'.repeat(detailLimit - 2)}😀tail` } });
  assert.equal(pair, `${'x'.repeat(detailLimit - 2)}…`, 'never half of a surrogate pair');
});

test('a check starts the agent as a task would, with no task and no pane', async () => {
  native.calls = [];
  native.run = null;
  const claude = choice('1a2b3c4d-0000-4000-8000-000000000001', 'claude');
  assert.equal(await startCheck(claude, '/bin/claude', ['-c', 'ignored']), 't11');
  const call = native.calls[0];
  assert.deepEqual(call.slice(0, call.indexOf('--name')), ['run', '--json', '--bg', '--no-parent', '--no-notify', '--cwd', '/work/app']);
  assert.equal(call[call.indexOf('--name') + 1], 'pa-check-1a2b3c4d-0000');
  assert.equal(call[call.indexOf('--label') + 1], `${checkLabel}=${claude.id}`);
  assert.ok(!call.some(value => String(value).startsWith('pacafe.task=')), 'never mistaken for a task');
  assert.deepEqual(argvOf(call), ['/bin/claude', '--permission-mode', 'default'], 'Claude Code takes its hooks without a review');

  const hooks = ['-c', 'hooks.UserPromptSubmit=[prompt]', '-c', 'hooks.Stop=[stop]'];
  await startCheck(choice('b', 'codex'), '/bin/codex', hooks);
  assert.deepEqual(argvOf(native.calls[1]), ['/bin/codex', '--no-daemon', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', ...hooks],
    'the hooks a task would bring, so their review screen shows up now');
  await startCheck(choice('c', 'codex', { run: ['codex', '--no-daemon'] }), '/bin/codex');
  assert.deepEqual(argvOf(native.calls[2]), ['/bin/codex', '--no-daemon', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request']);

  // The same builder gives a task its prompt.
  assert.deepEqual(agentArgv(claude, '/bin/claude', [], null, 'do it'), ['/bin/claude', '--permission-mode', 'default', '--', 'do it']);
  await launch(claude, '/bin/claude', '0f0e0d0c-0b0a-4908-8706-050403020100', claude.id, 'do it', [], 'sp-pacafe-0123456789abcdef01234567');
  assert.deepEqual(argvOf(native.calls[3]).slice(-2), ['--', 'do it']);

  await assert.rejects(startCheck(choice('d', 'claude', { on: 'mini' }), '/bin/claude'), /no first-run check/);
  native.run = () => ({ code: 1, stdout: '' });
  await assert.rejects(startCheck(claude, '/bin/claude'), /could not launch/);
  native.run = () => ({ code: 0, stdout: JSON.stringify({ address: 'mini/t3' }) });
  await assert.rejects(startCheck(claude, '/bin/claude'), /approved machine/);
  native.run = null;
  native.calls = [];
  await endCheck('t9');
  assert.deepEqual(native.calls, [['kill', 't9'], ['rm', 't9']]);
});

test('each choice is tried once, one at a time, and a clean start is closed and remembered', async t => {
  const bridge = fixture(t, [choice('p1', 'claude'), choice('p2', 'codex'), choice('p3', 'generic'), choice('p4', 'claude', { on: 'mini' })]);
  await bridge.advanceChecks();
  assert.equal(runs().length, 1, 'one start at a time');
  assert.deepEqual(argvOf(runs()[0]), ['/bin/claude', '--permission-mode', 'default']);
  assert.equal(bridge.checkAgain, 1000);
  assert.deepEqual(bridge.checkRows().map(row => [row.id, row.state]), [['p1', 'trying'], ['p2', 'queued']], 'nothing for agents started by hand or other machines');

  // Core's list has not caught up yet: still the same single start.
  await bridge.advanceChecks();
  assert.equal(runs().length, 1);
  native.live = [checkTerminal('t11', 'p1')];
  t.mock.timers.tick(2000);
  await bridge.advanceChecks();
  assert.equal(runs().length, 1, 'silent, but not for long enough to say anything');
  assert.deepEqual(ended(), []);

  native.live = [checkTerminal('t11', 'p1', reported('claude-code', 'idle'))];
  await bridge.advanceChecks();
  assert.deepEqual(ended(), ['kill t11', 'rm t11']);
  assert.equal(bridge.profiles[0].firstRun, 'ready');
  assert.deepEqual(bridge.saves.at(-1), ['ready', null, null, null]);
  assert.equal(runs().length, 2, 'the next choice starts in the same round');
  assert.deepEqual(argvOf(runs()[1]), ['/bin/codex', '--no-daemon', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', '-c', 'hooks.Stop=[stop]']);
  assert.deepEqual(native.helperCalls.map(call => call[0]), ['id', 'reply-args']);

  native.live = [checkTerminal('t12', 'p2', reported('codex', 'working'))];
  await bridge.advanceChecks();
  assert.deepEqual(ended().slice(-2), ['kill t12', 'rm t12']);
  native.live = [];
  await bridge.advanceChecks();
  assert.equal(runs().length, 2, 'ready choices are never started again on their own');
  assert.equal(bridge.checkAgain, null);
  assert.deepEqual(bridge.checkRows(), []);
  assert.deepEqual(native.notes, [], 'a clean start interrupts nobody');
});

test('a cafe without reply capture gets Codex checked without the hooks', async t => {
  const bridge = fixture(t, [choice('p2', 'codex')], { replyCapture: false });
  await bridge.advanceChecks();
  assert.deepEqual(argvOf(runs()[0]), ['/bin/codex', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request']);
  assert.deepEqual(native.helperCalls, []);
});

test('nothing starts before the cafe has said whether tasks bring reply hooks', async t => {
  const bridge = fixture(t, [choice('p1', 'claude')]);
  bridge.replyCapture = undefined;
  await bridge.advanceChecks();
  assert.equal(runs().length, 0);
  assert.equal(bridge.checkAgain, 5000);
  bridge.replyCapture = false;
  await bridge.advanceChecks();
  assert.equal(runs().length, 1);
});

test('a silent agent keeps its terminal open and the barista is told once', async t => {
  const bridge = fixture(t, [choice('p1', 'claude'), choice('p2', 'claude', { space: 'docs', folder: '/work/docs', workspace: 'docs' })]);
  await bridge.advanceChecks();
  native.live = [checkTerminal('t11', 'p1')];
  t.mock.timers.tick(firstRunWait);
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'confirm');
  assert.deepEqual(ended(), [], 'the terminal stays for the barista to answer');
  assert.equal(native.notes.length, 1);
  assert.deepEqual(native.notes[0].action, { name: 'mod.open', args: { name: 'pacafe-desktop' } }, 'Settings can always be shown; a mod command needs a shown copy');
  assert.match(native.notes[0].body, /Claude Code 第一次在「app」啟動/);
  assert.ok(bridge.needsBarista());
  assert.deepEqual(bridge.checkRows()[0], { id: 'p1', name: 'Claude Code · app', state: 'confirm', open: true });
  assert.equal(runs().length, 2, 'the next folder is not held back by this one');

  native.live.push(checkTerminal('t12', 'p2', { cwd: '/work/docs', ...reported('claude-code', 'idle') }));
  await bridge.advanceChecks();
  await bridge.advanceChecks();
  assert.equal(native.notes.length, 1, 'no second notice for the same screen');
  assert.equal(bridge.profiles[1].firstRun, 'ready');
  assert.equal(bridge.checkAgain, 3000, 'keeps watching the open confirmation');

  // The barista answers the agent's screen; it reports and the check closes itself.
  native.live = [checkTerminal('t11', 'p1', reported('claude-code', 'idle'))];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'ready');
  assert.deepEqual(ended().slice(-2), ['kill t11', 'rm t11']);
  assert.ok(!bridge.needsBarista());
  assert.deepEqual(bridge.checkRows(), []);
});

test('a confirmation screen closed without an answer stays unconfirmed, and opens again on request', async t => {
  const bridge = fixture(t, [choice('p1', 'claude', { firstRun: 'confirm' })]);
  native.live = [checkTerminal('t7', 'p1', { state: 'finished', created_ms: start - 60_000 })];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'confirm');
  assert.deepEqual(ended(), ['kill t7', 'rm t7'], 'the finished terminal is removed');
  native.live = [];
  await bridge.advanceChecks();
  assert.equal(runs().length, 0, 'never started again on its own');
  assert.deepEqual(bridge.checkRows()[0], { id: 'p1', name: 'Claude Code · app', state: 'confirm', open: false });

  const target = await bridge.confirmTerminal();
  assert.deepEqual([target.profile.id, target.address], ['p1', 't11']);
  assert.equal(runs().length, 1);
  native.live = [checkTerminal('t11', 'p1')];
  assert.deepEqual(await bridge.confirmTerminal('p1'), { profile: bridge.profiles[0], address: 't11' }, 'the open one is reused');
  assert.equal(runs().length, 1);
  t.mock.timers.tick(firstRunWait + 1);
  await bridge.advanceChecks();
  assert.equal(native.notes.length, 0, 'they are already looking at it');

  bridge.profiles[0].firstRun = 'ready';
  await assert.rejects(bridge.confirmTerminal(), /沒有需要確認的組合/);
});

test('a restart finds the open confirmation again by its label', async t => {
  const bridge = fixture(t, [choice('p1', 'codex', { firstRun: 'confirm' })]);
  native.live = [checkTerminal('t4', 'p1', { created_ms: start - 3_600_000 })];
  await bridge.advanceChecks();
  assert.equal(runs().length, 0);
  assert.deepEqual(native.notes, []);
  assert.deepEqual(bridge.checkRows()[0], { id: 'p1', name: 'Codex · app', state: 'confirm', open: true });
  native.live = [checkTerminal('t4', 'p1', reported('codex', 'idle'))];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'ready');
});

test('an agent that reports an error, or ends at once, is shown with the reason and tried again only on request', async t => {
  const bridge = fixture(t, [choice('p1', 'claude'), choice('p2', 'codex')]);
  await bridge.advanceChecks();
  native.live = [checkTerminal('t11', 'p1', reported('claude-code', 'error', 'Not logged in · run /login'))];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'failed');
  assert.deepEqual(ended(), ['kill t11', 'rm t11']);
  native.live = [];
  assert.deepEqual(bridge.checkRows()[0], { id: 'p1', name: 'Claude Code · app', state: 'failed', open: false, note: 'Not logged in · run /login' });
  native.live = [checkTerminal('t12', 'p2', { state: 'finished' })];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[1].firstRun, 'failed');
  assert.equal(bridge.checkRows()[1].note, '代理程式一啟動就結束了。');
  native.live = [];
  await bridge.advanceChecks();
  assert.equal(runs().length, 2);
  assert.equal(bridge.checkAgain, null);

  await bridge.recheck('p1');
  assert.equal(runs().length, 3, 'the barista asked');
  assert.equal(bridge.profiles[0].firstRun, undefined);
  assert.equal(bridge.profiles[1].firstRun, 'failed', 'the other row is left alone');
  native.live = [checkTerminal('t13', 'p1', reported('claude-code', 'idle'))];
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'ready');

  native.live = [];
  await bridge.recheck();
  assert.equal(bridge.profiles[0].firstRun, 'ready', 'ready rows are kept unless everything is asked again');
  assert.equal(bridge.profiles[1].firstRun, undefined);
  await bridge.recheck(null, true);
  assert.equal(bridge.profiles[0].firstRun, undefined);
});

test('the reason a check failed is saved with the result and still shown after a restart', async t => {
  const bridge = fixture(t, [choice('p1', 'claude')]);
  await bridge.advanceChecks();
  native.live = [checkTerminal('t11', 'p1', reported('claude-code', 'error', 'Not logged in · run /login'))];
  await bridge.advanceChecks();
  const saved = JSON.parse(JSON.stringify(bridge.profiles));
  assert.equal(saved[0].firstRunNote, 'Not logged in · run /login');

  const restarted = started(saved);
  assert.deepEqual(restarted.checkRows()[0], { id: 'p1', name: 'Claude Code · app', state: 'failed', open: false, note: 'Not logged in · run /login' });
  await restarted.advanceChecks();
  assert.equal(runs().length, 0, 'a failed choice is tried again only on request');

  await restarted.recheck('p1');
  assert.equal(restarted.profiles[0].firstRunNote, undefined, 'asking again clears the old reason');
  native.live = [checkTerminal('t11', 'p1', reported('claude-code', 'idle'))];
  await restarted.advanceChecks();
  assert.deepEqual(restarted.profiles[0], choice('p1', 'claude', { firstRun: 'ready' }), 'a clean start leaves only the result');
});

test('a launch Core refuses is tried a few times, then shown as failed', async t => {
  const bridge = fixture(t, [choice('p1', 'claude')]);
  native.run = () => ({ code: 1, stdout: '' });
  for (let attempt = 1; attempt < checkTries; attempt++) {
    await bridge.advanceChecks();
    assert.equal(bridge.profiles[0].firstRun, undefined);
    await bridge.advanceChecks();
    assert.equal(runs().length, attempt, 'waits before asking Core again');
    t.mock.timers.tick(30_000);
  }
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'failed');
  assert.equal(bridge.checkRows()[0].note, 'Herdr Core could not launch the agent.');
  assert.equal(runs().length, checkTries);
});

test('a terminal Core accepted that never shows up counts as failed after the grace time', async t => {
  const bridge = fixture(t, [choice('p1', 'claude')]);
  await bridge.advanceChecks();
  t.mock.timers.tick(launchGrace - 1);
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, undefined);
  t.mock.timers.tick(1);
  await bridge.advanceChecks();
  assert.equal(bridge.profiles[0].firstRun, 'failed');
  assert.equal(runs().length, 1);
});

test('check terminals for choices that are gone are closed; other terminals are never touched', async t => {
  const bridge = fixture(t, [choice('p1', 'claude', { firstRun: 'ready' })]);
  native.live = [
    checkTerminal('t3', 'removed-choice'),
    checkTerminal('t4', 'p1'),
    checkTerminal('mini/t5', 'p1'),
    { address: 't6', state: 'live', cwd: '/work/app', labels: { 'pacafe.task': 'x' } },
    { address: 't7', state: 'live', cwd: '/work/app' },
  ];
  await bridge.advanceChecks();
  assert.deepEqual(ended(), ['kill t3', 'rm t3', 'kill t4', 'rm t4'], 'a ready choice has nothing left to ask either');
  assert.equal(runs().length, 0);

  // Unpaired: every check terminal goes, and nothing is saved.
  bridge.activate(null);
  bridge.catalog = {};
  native.calls = [];
  native.live = [checkTerminal('t8', 'p1')];
  await bridge.advanceChecks();
  assert.deepEqual(ended(), ['kill t8', 'rm t8']);
  assert.deepEqual(bridge.checkRows(), []);
});

test('only a few confirmation screens stay open at once', async t => {
  const profiles = Array.from({ length: openCheckLimit + 1 }, (_, i) => choice(`p${i}`, 'claude'));
  const bridge = fixture(t, profiles);
  for (let i = 0; i < openCheckLimit; i++) {
    await bridge.advanceChecks();
    native.live.push(checkTerminal(`t${11 + i}`, `p${i}`));
    t.mock.timers.tick(firstRunWait);
    await bridge.advanceChecks();
  }
  assert.equal(runs().length, openCheckLimit);
  assert.equal(native.notes.length, openCheckLimit);
  await bridge.advanceChecks();
  assert.equal(runs().length, openCheckLimit, 'the last one waits for a screen to be answered');
  assert.equal(bridge.checkRows().at(-1).state, 'queued');
  assert.equal(bridge.checkAgain, 3000);
  native.live[0] = checkTerminal('t11', 'p0', reported('claude-code', 'idle'));
  await bridge.advanceChecks();
  native.live.shift();
  assert.equal(runs().length, openCheckLimit + 1);
});

test('rows say what Settings needs for each state', () => {
  const row = choice('p1', 'claude');
  assert.deepEqual(checkRow(row), { id: 'p1', name: 'Claude Code · app', state: 'queued', open: false });
  assert.equal(checkRow(row, { starting: true }).state, 'trying');
  assert.equal(checkRow(row, { open: true }).state, 'trying');
  assert.deepEqual(checkRow({ ...row, firstRun: 'failed' }, { note: 'why' }), { id: 'p1', name: 'Claude Code · app', state: 'failed', open: false, note: 'why' });
  assert.equal(checkRow({ ...row, firstRun: 'confirm' }, { note: 'stale' }).note, undefined);
});

const task = '0f0e0d0c-0b0a-4908-8706-050403020100';
const taskTerminal = fields => ({ address: 't1', state: 'live', cwd: '/work/app', argv: ['/bin/claude'], turn: 1, created_ms: 1,
  labels: { 'pacafe.task': task, 'pacafe.session': 'session', 'pacafe.profile': 'p1' }, ...fields });

function syncFixture(t, answers, terminal, profile = choice('p1', 'claude')) {
  const bridge = fixture(t, [profile]);
  native.live = [terminal];
  bridge.sessions = [{ id: 'session', task, profile: 'p1', address: 't1', command: '/bin/claude' }];
  bridge.posts = [];
  bridge.post = async op => {
    bridge.posts.push(JSON.parse(JSON.stringify(op)));
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return bridge;
}

test('a task whose agent reports marks its choice ready and closes the open check', async t => {
  const bridge = syncFixture(t, [{}], taskTerminal(reported('claude-code', 'working')), choice('p1', 'claude', { firstRun: 'confirm' }));
  native.live.push(checkTerminal('t9', 'p1', { created_ms: start - 60_000 }));
  await bridge.sync([]);
  assert.equal(bridge.profiles[0].firstRun, 'ready');
  assert.deepEqual(bridge.saves.at(-1), ['ready']);
  await bridge.advanceChecks();
  assert.deepEqual(ended(), ['kill t9', 'rm t9']);
});

test('after the barista asks again, a task terminal that was already open does not answer for the new check', async t => {
  const bridge = syncFixture(t, [{}, {}], taskTerminal(reported('claude-code', 'idle')), choice('p1', 'claude', { firstRun: 'ready' }));
  await bridge.recheck(null, true);
  assert.equal(runs().length, 1);
  native.live.push(checkTerminal('t11', 'p1'));
  await bridge.sync([]);
  assert.equal(bridge.profiles[0].firstRun, undefined, 'the older terminal says nothing about a fresh start');
  await bridge.advanceChecks();
  assert.deepEqual(ended(), [], 'the new check stays open');

  native.live[0] = taskTerminal({ ...reported('claude-code', 'working'), created_ms: start + 1 });
  await bridge.sync([]);
  assert.equal(bridge.profiles[0].firstRun, 'ready', 'a task started after the request does');
  assert.equal(bridge.profiles[0].firstRunAsked, undefined);
  await bridge.advanceChecks();
  assert.deepEqual(ended(), ['kill t11', 'rm t11']);
});

test('a task that never reports leaves the choice as it was', async t => {
  const bridge = syncFixture(t, [{}], taskTerminal({ status: null }));
  await bridge.sync([]);
  assert.equal(bridge.profiles[0].firstRun, undefined);
  assert.equal(bridge.posts[0].reports[0].status, 'unreported');
});

test('the error reason is sent only after the cafe says details: true', async t => {
  const limit = "You've hit your session limit · resets 4:50pm";
  const refused = Object.assign(new Error('HTTP 400'), { status: 400 });
  const bridge = syncFixture(t, [{ details: true }, {}, { details: true }, refused, {}, { details: true }, {}],
    taskTerminal(reported('claude-code', 'error', limit)), choice('p1', 'claude', { firstRun: 'ready' }));
  const sent = index => bridge.posts[index].reports[0];
  await bridge.sync([]);
  assert.equal(sent(0).status, 'agent-error');
  assert.ok(!('detail' in sent(0)), 'an unknown cafe never sees the field');
  await bridge.sync([]);
  assert.equal(sent(1).detail, limit);
  // The cafe stopped advertising it (an older version took over).
  await bridge.sync([]);
  assert.ok(!('detail' in sent(2)));
  // Advertised again, then refused: the retry is plain and the flag is learned afresh.
  await bridge.sync([]);
  assert.equal(sent(3).detail, limit);
  assert.ok(!('detail' in sent(4)), 'the retry is plain');
  assert.equal(bridge.detailReports, false);
  await bridge.sync([]);
  assert.ok(!('detail' in sent(5)));
  await bridge.sync([]);
  assert.equal(sent(6).detail, limit);
});

// Tokscale names usage after the agent's own session; the cafe matches it to the task.
const captured = (lifecycle, fields = {}) => ({ id: '5e55104e-0000-4000-8000-000000000001', task, profile: 'p1', address: 't1',
  command: '/bin/' + lifecycle, replyNonce: '3a2b1c0d-0000-4000-8000-000000000009', replyLifecycle: lifecycle, replyPolicy: 1, ...fields });
const capturedTerminal = (app, session) => taskTerminal({ ...reported(app, 'working'), labels: { 'pacafe.task': task, 'pacafe.session': session.id, 'pacafe.profile': 'p1' } });

test('a Claude Code task names its session only to a cafe that says agentSessions: true', async t => {
  const refused = Object.assign(new Error('HTTP 400'), { status: 400 });
  const session = captured('claude');
  const bridge = syncFixture(t, [{ agentSessions: true }, {}, { agentSessions: true }, refused, {}, {}], capturedTerminal('claude-code', session), choice('p1', 'claude', { firstRun: 'ready' }));
  bridge.sessions = [session];
  const sent = index => bridge.posts[index].reports[0];
  await bridge.sync([]);
  assert.ok(!('agentSession' in sent(0)), 'an unknown cafe never sees the field');
  await bridge.sync([]);
  assert.equal(sent(1).agentSession, session.id, 'Claude Code runs under the task session');
  await bridge.sync([]);
  assert.ok(!('agentSession' in sent(2)), 'the cafe stopped advertising it');
  await bridge.sync([]);
  assert.equal(sent(3).agentSession, session.id);
  assert.ok(!('agentSession' in sent(4)), 'the retry after a refusal is plain');
  assert.equal(bridge.agentSessionReports, false);
  await bridge.sync([]);
  assert.ok(!('agentSession' in sent(5)));
  assert.ok(!native.helperCalls.some(call => call[0] === 'codex-threads'), 'Claude Code needs no lookup');
});

test('a task without captured replies names no session: its agent picked one the mod does not know', async t => {
  const session = captured('claude');
  delete session.replyPolicy;
  const bridge = syncFixture(t, [{ agentSessions: true }, {}], capturedTerminal('claude-code', session), choice('p1', 'claude', { firstRun: 'ready' }));
  bridge.sessions = [session];
  await bridge.sync([]);
  await bridge.sync([]);
  assert.ok(!('agentSession' in bridge.posts[1].reports[0]));
});

test('a Codex task names the conversation its hook pinned, looked up again at most every 30 seconds until then', async t => {
  const session = captured('codex');
  const thread = '019a0000-1111-7222-8333-444455556666';
  const bridge = syncFixture(t, Array.from({ length: 5 }, () => ({ agentSessions: true })), capturedTerminal('codex', session), choice('p1', 'codex', { firstRun: 'ready' }));
  bridge.sessions = [session];
  let pinned = null;
  native.threads = ids => (pinned && ids.includes(session.id) ? { [session.id]: pinned, other: thread } : {});
  const lookups = () => native.helperCalls.filter(call => call[0] === 'codex-threads');
  await bridge.sync([]);
  assert.equal(lookups().length, 0, 'nothing is looked up before the cafe asks');
  await bridge.sync([]);
  assert.deepEqual(lookups().map(call => JSON.parse(call[3])), [[session.id]]);
  assert.ok(!('agentSession' in bridge.posts[1].reports[0]), 'Codex has not pinned a conversation yet');
  pinned = thread;
  await bridge.sync([]);
  assert.equal(lookups().length, 1, 'not again within 30 seconds');
  t.mock.timers.tick(30_000);
  await bridge.sync([]);
  assert.equal(lookups().length, 2);
  assert.equal(bridge.posts[3].reports[0].agentSession, thread);
  assert.equal(bridge.sessions[0].agentSession, thread, 'kept with the session');
  await bridge.sync([]);
  assert.equal(lookups().length, 2, 'a pinned conversation is not looked up again');
  assert.equal(bridge.posts[4].reports[0].agentSession, thread);
});

test('a status other than an error never carries a reason', async t => {
  const bridge = syncFixture(t, [{ details: true }, {}], taskTerminal(reported('claude-code', 'working', 'thinking')), choice('p1', 'claude', { firstRun: 'ready' }));
  await bridge.sync([]);
  await bridge.sync([]);
  assert.ok(!('detail' in bridge.posts[1].reports[0]));
});

test('local dispatch and checks use only a verified selection, with an explicit backup switch', async t => {
  const profile = choice('local', 'codex');
  const bridge = fixture(t, [profile]);
  const selected = { model: 'fixture-primary', effort: 'medium' };
  const backup = { model: 'fixture-backup', effort: 'low' };
  await bridge.applyModel('selected');
  assert.equal(bridge.codex.selected, null);
  bridge.modelState.verified = selected;
  await bridge.applyModel('selected');
  bridge.modelState.verified = backup;
  await bridge.applyModel('backup');
  assert.deepEqual(bridge.codex, { selected, backup });
  await bridge.beginCheck(profile);
  assert.deepEqual(argvOf(runs().at(-1)).slice(1, 5), ['--model', selected.model, '-c', 'model_reasoning_effort="medium"']);
  await bridge.applyModel('swap');
  const configured = { ...profile, codex: bridge.codex.selected };
  assert.deepEqual(agentArgv(configured, '/bin/codex', [], null, 'work').slice(1, 5), ['--model', backup.model, '-c', 'model_reasoning_effort="low"']);
  assert.equal(agentArgv({ ...configured, on: 'remote' }, '/bin/codex').includes('--model'), false);
  assert.equal(agentArgv({ ...configured, codex: { model: '--unsafe', effort: 'low' } }, '/bin/codex').includes('--model'), false);
  await bridge.applyModel('reset');
  assert.deepEqual(bridge.codex, {});
});

test('identifies Codex availability failures without mislabeling a timeout as exhausted quota', async () => {
  const { modelIssue } = await import('../pacafe-desktop/codex-choice.js');
  assert.equal(modelIssue('The selected model is not supported when using Codex with a ChatGPT account.'), 'unsupported');
  assert.equal(modelIssue("You have hit your usage limit"), 'quota');
  assert.equal(modelIssue('Please sign in'), 'login');
  assert.equal(modelIssue('Network request timeout'), 'unknown');
});

test('an invitation reuses a pending code and never replaces a different pairing or approves dispatch', async () => {
  const bridge = new DispatchBridge();
  const calls = [];
  bridge.target = { origin: 'https://old.example' };
  bridge.saveTarget = async origin => { calls.push(origin); bridge.target = { origin }; };
  bridge.pair = async () => { calls.push('pair'); bridge.pairing = {}; };
  bridge.openApproval = async () => { calls.push('approval'); };
  await bridge.acceptInvite('https://cafe.example');
  await bridge.acceptInvite('https://cafe.example');
  await assert.rejects(bridge.acceptInvite('https://other.example'));
  bridge.connection = {};
  bridge.pairing = null;
  await bridge.acceptInvite('https://cafe.example');
  await assert.rejects(bridge.acceptInvite('https://other.example'));
  assert.deepEqual(calls, ['https://cafe.example', 'pair', 'approval', 'approval']);
  assert.deepEqual(bridge.profiles, []);
});

test('a locally selected studio executable gets only the two identifiers', () => {
  const command = '/opt/studio/pacafe-studio';
  const profile = { on: null, key: 'pacafe-studio', run: [command], lifecycle: 'studio' };
  const ids = [globalThis.crypto.randomUUID(), globalThis.crypto.randomUUID()];
  assert.equal(adapter(profile), 'studio');
  assert.equal(adapter({ ...profile, run: ['pacafe-studio'] }), null);
  assert.equal(adapter({ ...profile, run: [command, '--shell'] }), null);
  assert.deepEqual(agentArgv(profile, command, [], null, ids.join(':')), [command, ...ids]);
  assert.throws(() => agentArgv(profile, command, [], null, 'untrusted message'));
  assert.throws(() => agentArgv({ ...profile, on: 'second' }, command, [], null, ids.join(':')));
});

test('studio retries a refused launch only while approved and adopts a matching terminal', async () => {
  const { launchStudio } = await import('../pacafe-desktop/session.js');
  const profile = { on:null, folder:'/project', id:'p' };
  const session = { id:'s', task:'t', command:'studio' };
  const terminal = { address:'t1', cwd:'/project', argv:['studio'], labels:{ 'pacafe.session':'s', 'pacafe.task':'t', 'pacafe.profile':'p' } };
  let tries = 0;
  const fail = () => { tries++; throw Object.assign(Error('refused'), {launchFailed:true}); };
  const run = (list, allowed=true) => launchStudio(profile, session, fail, async () => {}, () => list, () => allowed);
  assert.equal(await run([terminal]), 't1');
  assert.equal(tries, 1);
  await assert.rejects(run([], false));
  await assert.rejects(run([{...terminal, cwd:'/other'}]));
  assert.equal(tries, 3);
  await assert.rejects(run([]));
  assert.equal(tries, 6);
});
