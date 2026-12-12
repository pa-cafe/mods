import { spacePermissionKey } from '../pacafe-desktop/dispatch-permissions.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { endingTurn, replyName } from '../pacafe-desktop/reply-hook.mjs';

const sessionId = '12345678-1234-1234-1234-123456789abc';
const nonce = 'abcdef12-1111-2222-3333-abcdef123456';
const hook = fileURLToPath(new URL('../pacafe-desktop/reply-hook.mjs', import.meta.url));
const helper = fileURLToPath(new URL('../pacafe-desktop/credentials.mjs', import.meta.url));
const secret = 'hdd_' + 'x'.repeat(43);

test('the capture names the turn it ends, whichever side of the done report the Stop hook runs on', () => {
  assert.equal(endingTurn({ turn: 2, status: { app: 'claude-code', state: 'working' } }), 3);
  assert.equal(endingTurn({ turn: 3, status: { app: 'claude-code', state: 'done' } }), 3);
  assert.equal(endingTurn({ turn: 0, status: 'working' }), 1);
  assert.equal(endingTurn({ turn: 1, status: 'done' }), 1);
  assert.equal(endingTurn({ status: 'done' }), null);
  assert.equal(endingTurn({ turn: -1, status: 'done' }), null);
  assert.equal(endingTurn(null), null);
});

// One paired Claude Code session on a local Core, a fake `hc` that prints the
// terminal the test wrote, and a cafe that answers what the test tells it to.
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'herdr-late-reply-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const directory = join(home, 'data', 'pacafe-desktop-link');
  const bin = join(home, 'bin');
  const workspace = realpathSync(home);
  mkdirSync(directory, { recursive: true });
  mkdirSync(bin);
  const profile = { id: 'fixture-profile', key: 'claude', on: null, core: 'fixture-core', folder: workspace, lifecycle: 'claude' };
  const session = { id: sessionId, task: sessionId, profile: profile.id, address: 'ta1', command: '/usr/bin/claude', replyNonce: nonce, replyLifecycle: 'claude' };
  const target = { profile, session, terminal: 'ta1:123:456' };
  const nativeFixture = join(home, 'native.json');
  const terminal = (state, turn, created = 456) => writeFileSync(nativeFixture, JSON.stringify({
    address: 'ta1', state: 'live', reason: null, pid: 123, created_ms: created, cwd: workspace, argv: [session.command],
    foreground: { pid: 123, cwd: workspace, argv: [session.command] }, status: { app: 'claude-code', state }, turn,
    labels: { 'pacafe.task': sessionId, 'pacafe.profile': profile.id, 'pacafe.session': sessionId },
  }));
  writeFileSync(join(bin, 'hc'), `#!/bin/sh\ncase "$1" in server) printf '%s' '{"core":{"id":"fixture-core"}}';; get) cat "$NATIVE_FIXTURE";; esac\n`, { mode: 0o700 });
  const cafe = { status: 200, seen: [] };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(req.headers.authorization, 'Bearer ' + secret);
    cafe.seen.push(JSON.parse(body));
    res.statusCode = cafe.status;
    res.setHeader('content-type', 'application/json');
    res.end('{"ok":true}');
  });
  t.after(() => server.close());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const url = origin + '/api/herdr/desktop/device/' + sessionId;
  writeFileSync(join(directory, 'dispatch.json'), JSON.stringify({
    device: url, permissions: { version: 1, spaces: [spacePermissionKey(profile)], agents: ['claude'] },
    sessions: [{ ...session, replyPolicy: 1 }], profiles: [profile],
  }));
  writeFileSync(join(directory, 'connection.json'), JSON.stringify({ url, secret, cafe: 'Fixture' }));
  writeFileSync(join(directory, 'target.json'), JSON.stringify({ origin }));
  const run = (script, argv, input, env = {}) => new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [script, ...argv], { env: { PATH: `${bin}:/usr/bin:/bin`, NATIVE_FIXTURE: nativeFixture, ...env }, timeout: 10_000 },
      (err, out) => err ? reject(err) : resolve(out ? JSON.parse(out) : null));
    child.stdin.end(input && JSON.stringify(input));
  });
  const spool = join(directory, replyName(sessionId));
  const inTerminal = { HC_TERMINAL_ID: 'ta1', HC_TERMINAL_SOCKET: join(home, 'core.sock') };
  return {
    cafe, spool, terminal, server,
    // The hook gives Core 800 ms to answer. A busy machine can miss that, and the
    // hook then records no turn, as it should; the tests ask again instead of failing on it.
    stop: async (text, env = inTerminal) => {
      for (let tries = 0; tries < 5; tries += 1) {
        await run(hook, [directory, sessionId, nonce], { session_id: sessionId, hook_event_name: 'Stop', last_assistant_message: text }, env);
        if (env !== inTerminal || 'turn' in JSON.parse(readFileSync(spool, 'utf8'))) return;
      }
    },
    capture: () => JSON.parse(readFileSync(spool, 'utf8')),
    age: ms => { const reply = JSON.parse(readFileSync(spool, 'utf8')); writeFileSync(spool, JSON.stringify({ ...reply, time: reply.time - ms })); },
    upload: (turn, binding = target.terminal) => run(helper, ['reply-upload', home, url, JSON.stringify({ ...target, terminal: binding, turn })]),
    requestHelp: (turn, binding = target.terminal) => run(helper, ['request', home, url,
      JSON.stringify({ op: 'request-help', task: session.task, session: session.id, terminal: binding, turn, toAgent: 'another-resident', text: 'unsupported input' })]),
  };
}

test('a Claude Code capture records the turn only from the terminal the session runs in', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  await f.stop('第三輪的回覆');
  assert.equal(f.capture().turn, 3);
  f.terminal('done', 3);
  await f.stop('第三輪的回覆');
  assert.equal(f.capture().turn, 3);
  // Another terminal, or no Core to ask: the reply is still captured, without a turn.
  await f.stop('沒有輪次', { HC_TERMINAL_ID: 'tb9', HC_TERMINAL_SOCKET: '/nowhere/core.sock' });
  assert.equal(f.capture().text, '沒有輪次');
  assert.equal('turn' in f.capture(), false);
  await f.stop('沒有 Core', {});
  assert.equal(f.capture().text, '沒有 Core');
  assert.equal('turn' in f.capture(), false);
});

test('a reply captured while Herdr Desktop was closed is delivered later, as long as no other turn has ended', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  await f.stop('關著的時候跑完');
  f.terminal('done', 3);
  f.age(10 * 60_000);
  assert.deepEqual(await f.upload(), { retry: false });
  assert.equal(f.cafe.seen.length, 1);
  assert.equal(f.cafe.seen[0].text, '關著的時候跑完');
  assert.equal(existsSync(f.spool), false);
});

test('an old reply is dropped once a later turn has ended, and waits while its own turn is not counted yet', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  await f.stop('第三輪');
  f.age(60_000);
  // The done report has not reached Core yet.
  assert.deepEqual(await f.upload(), { retry: true });
  assert.equal(existsSync(f.spool), true);
  // The barista typed at the desk and that turn ended without a reply of its own.
  f.terminal('done', 4);
  assert.equal(await f.upload(), null);
  assert.equal(existsSync(f.spool), false);
  assert.deepEqual(f.cafe.seen, []);
});

test('an old capture without a turn is still erased, and a fresh one is sent as before', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('done', 3);
  await f.stop('沒有輪次', {});
  f.age(46_000);
  assert.equal(await f.upload(), null);
  assert.equal(existsSync(f.spool), false);
  await f.stop('剛寫好', {});
  assert.deepEqual(await f.upload(), { retry: false });
  assert.equal(f.cafe.seen.at(-1).text, '剛寫好');
});

test('a reply the cafe cannot take yet is held for another try, not given up', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 0);
  await f.stop('小屋暫時連不上');
  f.terminal('done', 1);
  f.cafe.status = 503;
  assert.deepEqual(await f.upload(), { retry: true, held: true });
  assert.equal(existsSync(f.spool), true);
  await new Promise(resolve => f.server.close(resolve));
  f.server.closeAllConnections?.();
  assert.deepEqual(await f.upload(), { retry: true, held: true });
  assert.equal(existsSync(f.spool), true);
});

test('a cafe that requires the captured turn receives that turn on every reply retry', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  await f.stop('這一輪的回覆');
  f.terminal('done', 3);
  f.cafe.status = 503;
  assert.deepEqual(await f.upload(3), { retry: true, held: true });
  assert.equal(existsSync(f.spool), true);
  f.cafe.status = 200;
  assert.deepEqual(await f.upload(3), { retry: false });
  const expected = { op: 'reply', task: sessionId, session: sessionId, terminal: 'ta1:123:456',
    id: f.cafe.seen[0].id, turn: 3, text: '這一輪的回覆' };
  assert.deepEqual(f.cafe.seen, [expected, expected]);
  assert.equal(existsSync(f.spool), false);
});

test('a fresh capture cannot become the reply for a different turn or a restarted terminal', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  await f.stop('第三輪');
  f.terminal('done', 4);
  await f.upload(4);
  await f.upload(3);
  f.terminal('done', 3, 789);
  await f.upload(3, 'ta1:123:789');
  assert.deepEqual(f.cafe.seen, []);
  await f.stop('新終端機的第三輪');
  assert.deepEqual(await f.upload(3, 'ta1:123:789'), { retry: false });
  assert.equal(f.cafe.seen[0].text, '新終端機的第三輪');
});

test('a capture without a known turn stays private with a numbered cafe and still works with a legacy cafe', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('done', 3);
  await f.stop('沒有輪次', {});
  await f.upload(3);
  assert.deepEqual(f.cafe.seen, []);
  assert.deepEqual(await f.upload(), { retry: false });
  assert.equal(f.cafe.seen[0].text, '沒有輪次');
  assert.equal('turn' in f.cafe.seen[0], false);
});

test('native assistance is sent only for the live, finished turn and carries no recipient or text', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  f.terminal('working', 2);
  assert.equal((await f.requestHelp(2)).status, 409);
  f.terminal('done', 3);
  assert.equal((await f.requestHelp(2)).status, 409);
  assert.equal((await f.requestHelp(3, 'ta1:123:789')).status, 409);
  assert.deepEqual(f.cafe.seen, []);
  assert.deepEqual(await f.requestHelp(3), { status: 200, body: { ok: true } });
  assert.deepEqual(f.cafe.seen, [{ op: 'request-help', task: sessionId, session: sessionId, terminal: 'ta1:123:456', turn: 3 }]);
});
