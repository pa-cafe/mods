import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { notifyHerdrEvent } from '../notify.mjs';

const data = { pane_id: 'p', workspace_id: 'w', agent_status: 'blocked', agent: 'codex' };
const event = { event: 'pane.agent_status_changed', data };
const snapshot = { ...data, terminal_id: 't', state_change_seq: 42 };
const key = createHash('sha256').update(JSON.stringify(['socket', 'w', 'p', 't', 42, 'blocked'])).digest('hex');
const duplicate = { sent: false, reason: 'duplicate' };

function setup(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'herdr-notify-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  mkdirSync(join(stateDir, 'claims'));
  const config = { stateDir, socketPath: 'socket', endpoint: 'http://127.0.0.1:8787/api/inbound/house/src_1', secret: 'whsec_dGVzdC1rZXk=' };
  const ids = [];
  const notify = (send = () => ({ ok: true })) => notifyHerdrEvent(event, {
    ...config, readAgent: async () => snapshot,
    fetcher: async (_, { headers }) => { ids.push(headers['webhook-id']); return send(); },
  });
  return { path: join(stateDir, 'claims', key), config, ids, notify };
}

test('leaves an unfinished legacy claim alone until its lease expires', async t => {
  const { path, ids, notify } = setup(t);
  writeFileSync(path, '');
  assert.deepEqual(await notify(), duplicate);
  assert.deepEqual(ids, []);
  const old = new Date(Date.now() - 90_000);
  utimesSync(path, old, old);
  assert.equal((await notify()).sent, true);
  assert.deepEqual(await notify(), duplicate);
  assert.deepEqual(ids, ['herdr-' + key]);
});

test('respects delivered and active legacy claims and reclaims expired ones', async t => {
  const { path, ids, notify } = setup(t);
  const claim = (expires, sent) => writeFileSync(path, JSON.stringify({ owner: 'legacy', expires, sent }));
  claim(0, Date.now());
  assert.deepEqual(await notify(), duplicate);
  claim(Date.now() + 60_000, null);
  assert.deepEqual(await notify(), duplicate);
  assert.deepEqual(ids, []);
  claim(Date.now() - 1, null);
  assert.equal((await notify()).sent, true);
  assert.deepEqual(ids, ['herdr-' + key]);
});

test('retries a failed request with the same delivery ID', async t => {
  const { ids, notify } = setup(t);
  assert.deepEqual(await notify(() => ({ ok: false })), { sent: false, reason: 'delivery_failed' });
  assert.equal((await notify()).sent, true);
  assert.deepEqual(await notify(), duplicate);
  assert.deepEqual(ids, ['herdr-' + key, 'herdr-' + key]);
});

test('keeps a sent receipt until the retention window ends and the next event is delivered', async t => {
  const { path, config, notify } = setup(t);
  assert.equal((await notify()).sent, true);
  const ageReceipt = days => {
    const time = new Date(Date.now() - days * 86_400_000);
    for (const file of readdirSync(path)) utimesSync(join(path, file), time, time);
    utimesSync(path, time, time);
  };
  const another = seq => notifyHerdrEvent(event, {
    ...config, readAgent: async () => ({ ...snapshot, state_change_seq: seq }),
    fetcher: async () => ({ ok: true }),
  });
  ageReceipt(6);
  assert.equal((await another(43)).sent, true);
  assert.deepEqual(await notify(), duplicate);
  ageReceipt(8);
  assert.equal((await another(44)).sent, true);
  assert.equal(existsSync(path), false);
});

test('another process can take over only after expiry and the late sender cannot commit', async t => {
  const { config, ids, notify } = setup(t);
  const runner = `
    import { notifyHerdrEvent } from ${JSON.stringify(new URL('../notify.mjs', import.meta.url).href)};
    const now = Date.now() + Number(process.argv[1]);
    Date.now = () => now;
    const result = await notifyHerdrEvent(${JSON.stringify(event)}, {
      ...${JSON.stringify(config)}, readAgent: async () => (${JSON.stringify(snapshot)}),
      fetcher: async () => ({ ok: true }),
    });
    process.stdout.write(JSON.stringify(result));
  `;
  const attempt = offset => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', runner, String(offset)]));
  const other = [];
  const late = await notify(() => {
    other.push(attempt(0), attempt(90_000));
    return { ok: true };
  });
  assert.deepEqual(other, [duplicate, { sent: true, status: 'blocked' }]);
  assert.deepEqual(late, { sent: false, reason: 'delivery_failed' });
  assert.deepEqual(await notify(), duplicate);
  assert.deepEqual(ids, ['herdr-' + key]);
});

test('two processes reclaiming an expired lease report one delivery and one duplicate', { timeout: 15_000 }, async t => {
  const runner = `
    import { notifyHerdrEvent } from ${JSON.stringify(new URL('../notify.mjs', import.meta.url).href)};
    process.on('message', async config => {
      let requests = 0;
      const result = await notifyHerdrEvent(${JSON.stringify(event)}, {
        ...config, readAgent: async () => (${JSON.stringify(snapshot)}),
        fetcher: async () => { requests++; return { ok: true }; },
      });
      process.send({ result, requests });
    });
    process.send('ready');
  `;
  const peers = [1, 2].map(() => spawn(process.execPath, ['--input-type=module', '-e', runner], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }));
  t.after(() => peers.forEach(child => child.kill()));
  const receive = () => Promise.all(peers.map(child => once(child, 'message').then(([message]) => message)));
  assert.deepEqual(await receive(), ['ready', 'ready']);
  for (const kind of ['legacy', 'marker']) {
    for (let i = 0; i < 16; i++) {
      const { config, path } = setup(t);
      if (kind === 'legacy') writeFileSync(path, JSON.stringify({ owner: 'old', expires: 0, sent: null }));
      else {
        mkdirSync(path);
        const marker = join(path, 'old'), old = new Date(Date.now() - 90_000);
        writeFileSync(marker, '');
        utimesSync(marker, old, old);
      }
      const pending = receive();
      for (const child of peers) child.send(config);
      const pair = await pending;
      assert.deepEqual(pair.sort((a, b) => a.requests - b.requests), [
        { result: duplicate, requests: 0 },
        { result: { sent: true, status: 'blocked' }, requests: 1 },
      ], kind + ' ' + JSON.stringify(pair));
    }
  }
});
