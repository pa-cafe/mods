import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { historyEnvelope, observedQuota, stableDevice, syncTokscale } from '../pacafe-desktop/tokscale.mjs';

const origin = 'https://fixture.example';
const house = 'fixture-house';
const paired = { url: origin + '/api/herdr/desktop/device/00000000-0000-0000-0000-000000000001', house, secret: 'hdd_' + 'A'.repeat(43) };
const now = 1_790_000_000_000;
const day = { date: '2026-09-20', totals: { tokens: 7, cost: 0, messages: 1, costIsComplete: false },
  clients: [{ client: 'codex', modelId: 'model-fixture', providerId: 'openai', tokens: { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, cost: 0, messages: 1 }] };
const graph = { meta: { generatedAt: new Date(now).toISOString(), version: '4.25.0' }, contributions: [day] };
const quota = { timestamp: now / 1000, data: [{ provider: 'Codex', email: 'do-not-send@example.test',
  account: { id: 'account-abcd', label: 'Do not send' }, metrics: [{ label: '5h', remaining_percent: 30,
    used_percent: 70, resets_at: '2026-09-21T00:00:00Z', remaining_label: 'private' }] }] };

async function fixture(t, extra = {}) {
  const home = await mkdtemp(join(tmpdir(), 'pacafe-usage-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const config = join(home, '.config', 'tokscale');
  await mkdir(join(config, 'cache'), { recursive: true });
  const save = (file, body) => writeFile(join(config, file), JSON.stringify(body));
  let source, sharing = { enabled: false, quota: false, revision: 0 };
  await save('device.json', { id: 'existing_device', name: 'Do not send' });
  await save('settings.json', { scanner: { bucketTimezone: 'Asia/Taipei' }, autosubmit: { enabled: false } });
  await save('cache/subscription-usage-cache.json', quota);
  const calls = [];
  const semaphore = { locked: false };
  const opts = { env: { TOKSCALE_CONFIG_DIR: config, HOME: home }, home, paired,
    readSource: () => source, saveSource: value => { source = value; },
    readSharing: () => sharing, saveSharing: value => { sharing = { ...value, revision: sharing.revision + 1 }; },
    lockFile: join(home, 'upload.lock'), now: () => now,
    lock: async () => {
      if (semaphore.locked) return { error: 'busy' };
      semaphore.locked = true;
      return { signal: new AbortController().signal, release: () => { semaphore.locked = false; } };
    },
    scan: async scanner => { assert.equal(scanner.bucketTimezone, 'Asia/Taipei'); return graph; },
    request: async (url, init) => {
      calls.push({ url, init });
      const reply = url.endsWith('/usage/check') ? { version: 1, houseMatched: true }
        : url.endsWith('/usage/quota') ? { pools: 1 } : { submissionId: 'fixture-submission' };
      return Response.json(reply);
    }, ...extra };
  return { opts, calls, save, config, semaphore, run: (mode, more = {}) => syncTokscale(origin, { ...opts, mode, ...more }) };
}

test('history envelope never forwards new scanner fields, paths, or arbitrary cost details', () => {
  const incoming = { meta: { ...graph.meta, rawPrompt: 'private' }, contributions: [{ ...day, path: '/synthetic/private',
    totals: { ...day.totals, costIsComplete: true, raw: 'private' }, clients: [{ ...day.clients[0], command: 'private',
      tokens: { ...day.clients[0].tokens, raw: 'private' }, costMetadata: { source: '/private' } }] }] };
  const result = historyEnvelope(incoming, { id: 'fixture', name: 'private' });
  assert.equal(result.contributions[0].totals.costIsComplete, false);
  assert.deepEqual(result.contributions[0].clients[0].costMetadata,
    { currency: 'USD', provenance: 'estimated', pricingVersion: null, source: 'Tokscale core cache' });
  assert.doesNotMatch(JSON.stringify(result), /private|command|rawPrompt/);
});

test('one model through two providers in a day keeps the whole history', () => {
  const merged = { ...day.clients[0], providerId: 'headroom, openai' };
  const result = historyEnvelope({ ...graph, contributions: [day, { ...day, date: '2026-09-21', clients: [merged] }] }, { id: 'fixture' });
  assert.deepEqual(result.contributions.map(d => d.clients[0].providerId), ['openai', 'headroom, openai']);
});

test('a name that is not a plain identifier is hidden and its tokens stay', () => {
  const odd = { ...day.clients[0], modelId: '/home/private/data', providerId: 'https://private.example/?key=1' };
  const long = { ...day.clients[0], providerId: Array(20).fill('openai').join(', ') };
  const [first, second] = historyEnvelope({ ...graph, contributions: [{ ...day, clients: [odd, long] }] }, { id: 'fixture' }).contributions[0].clients;
  assert.deepEqual([first.modelId, first.providerId, first.tokens], ['unknown', null, day.clients[0].tokens]);
  assert.equal(second.providerId, null);
  assert.equal(historyEnvelope({ ...graph, contributions: [{ ...day, clients: [{ ...day.clients[0], client: 'other' }] }] }, { id: 'fixture' }), null);
});
test('offline preview never sends, persists or queries quota even with sharing enabled', async t => {
  const f = await fixture(t);
  f.opts.saveSharing({ enabled: true, quota: true });
  assert.deepEqual(await f.run('preview'), { history: 'preview', quota: 'off', days: 1, tokens: 7, cost: 0 });
  assert.deepEqual(f.calls, []);
  assert.equal(f.opts.readSource(), undefined);
});

test('one-time upload reuses the legacy device and timezone without enabling sharing', async t => {
  const f = await fixture(t);
  const before = await readFile(join(f.config, 'settings.json'), 'utf8');
  assert.equal((await f.run('auto')).history, 'off');
  assert.equal((await f.run('upload')).history, 'sent');
  assert.equal((await f.run('auto')).history, 'off');
  assert.deepEqual(f.calls.map(c => c.url), ['check', 'submit'].map(path => paired.url + '/usage/' + path));
  for (const c of f.calls) {
    assert.equal(c.init.headers.Authorization, 'Bearer ' + paired.secret);
    assert.equal(c.init.headers['X-PA-Cafe-House'], house);
    assert.equal(c.init.redirect, 'error');
  }
  assert.deepEqual(JSON.parse(f.calls[1].init.body).device, { id: 'existing_device' });
  assert.deepEqual(f.opts.readSource(), { id: 'existing_device', zone: 'Asia/Taipei' });
  assert.equal(await readFile(join(f.config, 'settings.json'), 'utf8'), before);
  assert.equal(stableDevice({ id: 'one' }, 'two'), null);
});

test('a new install persists one source without any Tokscale profile or account', async t => {
  const f = await fixture(t, { scan: async () => graph });
  await rm(f.config, { recursive: true });
  assert.equal((await f.run('enable')).history, 'sent');
  assert.equal((await f.run('auto')).history, 'sent');
  const id = JSON.parse(f.calls[1].init.body).device.id;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal(JSON.parse(f.calls[3].init.body).device.id, id);
  const device = JSON.parse(await readFile(join(f.config, 'device.json'), 'utf8'));
  assert.equal(device.id, id);
  assert.equal(device.pacafeTimezone, f.opts.readSource().zone);
  assert.ok(Date.parse(device.createdAt));
});

test('only fresh quota with independent consent is sent, sanitized and revocable', async t => {
  let refreshes = 0;
  const f = await fixture(t, { refresh: async () => { refreshes++; return quota; } });
  await f.save('cache/subscription-usage-cache.json', { ...quota, timestamp: now / 1000 - 301 });
  assert.equal((await f.run('quota-on')).quota, 'off');
  assert.equal((await f.run('enable')).quota, 'off');
  assert.equal(refreshes, 0);
  assert.equal((await f.run('quota-on')).quota, 'sent');
  assert.equal(refreshes, 1);
  assert.doesNotMatch(f.calls.at(-1).init.body, /do-not-send|Do not send|private/);
  assert.deepEqual(JSON.parse(f.calls.at(-1).init.body), observedQuota(quota, now));
  await f.run('quota-off');
  assert.equal((await f.run('auto')).history, 'sent');
  assert.equal(refreshes, 1);
  await f.run('disable');
  assert.equal((await f.run('auto')).history, 'off');
  assert.equal(observedQuota({ ...quota, timestamp: now / 1000 + 1 }, now), null);
  assert.equal(observedQuota({ ...quota, data: [{ ...quota.data[0], freshness: { stale: true } }] }, now), null);
});

test('only recent Herdr task sessions are included and no context is sent', async t => {
  const id = '12345678-1234-1234-1234-123456789012';
  const item = { ...day.clients[0], sessionId: 'rollout-fixture-' + id, firstSeen: now - 500, lastSeen: now,
    models: [{ modelId: 'model', providerId: 'headroom, openai', path: 'private' }], cwd: 'private' };
  const f = await fixture(t, { scan: async () => ({ ...graph, sessions: [item, { ...item, sessionId: 'private' },
    { ...item, sessionId: id, firstSeen: 1, lastSeen: 2 }] }) });
  await f.run('upload', { tracked: [{ replyPolicy: 1, replyNonce: 'fixture', replyLifecycle: 'codex', agentSession: id }] });
  const { sessions } = JSON.parse(f.calls[1].init.body);
  assert.equal(sessions.length, 1);
  assert.deepEqual(sessions[0].models, [{ modelId: 'model', providerId: 'headroom, openai' }]);
  assert.doesNotMatch(f.calls[1].init.body, /private|cwd|path/);
});

test('no uploads to another origin, legacy host, mismatched house or after revocation', async t => {
  const f = await fixture(t);
  assert.equal((await f.run('upload', { paired: { ...paired, url: paired.url.replace('fixture', 'other') } })).history, 'disconnected');
  for (const proof of [{}, { houseMatched: true }, { version: 1, houseMatched: false }]) {
    assert.equal((await f.run('enable', { request: async (_url, init) => {
      assert.equal(init.method, 'GET');
      return Response.json(proof);
    } })).history, 'house-not-verified');
  }
  assert.equal(f.opts.readSharing().enabled, false);
  let permitted = true;
  const reply = await f.run('upload', { permitted: () => permitted, scan: async () => { permitted = false; return graph; } });
  assert.equal(reply.history, 'disconnected');
  assert.equal(f.calls.length, 1);
  assert.equal((await f.run('enable', { scan: async () => { await f.run('disable'); return graph; } })).history, 'disconnected');
  assert.equal(f.calls.length, 2);
});

test('legacy conflicts, missing timezone, concurrent upload leave history untouched', async t => {
  const f = await fixture(t);
  f.semaphore.locked = true;
  assert.equal((await f.run('upload')).history, 'busy');
  f.semaphore.locked = false;
  await f.save('settings.json', {});
  assert.equal((await f.run('upload')).history, 'no-timezone');
  f.opts.saveSource({ id: 'different', zone: 'UTC' });
  assert.equal((await f.run('upload')).history, 'no-device');
  assert.deepEqual(f.calls, []);
});

test('refuses conflicting day boundaries before checking the house or scanning usage', async t => {
  const scan = t.mock.fn(async () => graph);
  const f = await fixture(t, { scan });
  await f.save('device.json', { id: 'existing_device', pacafeTimezone: 'Asia/Taipei' });
  await f.save('settings.json', {});
  f.opts.saveSource({ id: 'existing_device', zone: 'UTC' });
  assert.equal((await f.run('upload')).history, 'no-timezone');

  f.opts.saveSource(undefined);
  await f.save('settings.json', { scanner: { bucketTimezone: 'UTC' } });
  assert.equal((await f.run('enable')).history, 'no-timezone');
  assert.equal(f.opts.readSharing().enabled, false);
  assert.equal(f.opts.readSource(), undefined);
  assert.equal(scan.mock.callCount(), 0);
  assert.deepEqual(f.calls, []);
});

test('Tokscale, the desktop companion and Herdr share an identity with autosubmit still active', async t => {
  const f = await fixture(t);
  const settings = { scanner: { bucketTimezone: 'Asia/Taipei' }, autosubmit: { enabled: true } };
  await f.save('settings.json', settings);
  for (const mode of ['upload', 'enable', 'auto']) {
    assert.equal((await f.run(mode)).history, 'sent');
    assert.equal(JSON.parse(f.calls.at(-1).init.body).device.id, 'existing_device');
  }
  assert.deepEqual(JSON.parse(await readFile(join(f.config, 'settings.json'), 'utf8')), settings);
  const fresh = await fixture(t);
  await fresh.save('settings.json', {});
  await fresh.save('device.json', { id: 'pet', createdAt: new Date().toISOString(), pacafeTimezone: 'Asia/Taipei' });
  assert.equal((await fresh.run('enable')).history, 'sent');
  assert.equal(JSON.parse(fresh.calls.at(-1).init.body).device.id, 'pet');
});

test('terminal and desktop share one submit and verify the two receipts independently', async t => {
  const f = await fixture(t);
  await f.save('cache/subscription-usage-cache.json', null);
  f.opts.saveSharing({ enabled: true, quota: true });
  for (const terminal of [false, true]) {
    const base = terminal ? 'https://pacafe.dnplus.dev' : origin;
    const calls = [];
    const result = await syncTokscale(base, { ...f.opts, mode: 'auto', terminal,
      paired: terminal ? { url: base, house: paired.house, secret: 'test-upload' } : paired,
      refresh: async (_, id) => ({ report: { device: { id }, quota: { pools: [{}] } } }),
      request: async (url, init) => {
        calls.push(url);
        if (init.method === 'GET') return Response.json({ version: 1, houseMatched: true, ok: true });
        const data = JSON.parse(init.body);
        assert.equal(data.contributions.length, 1);
        assert.equal(data.quota.pools.length, 1);
        return Response.json({ submissionId: 'fixture', quota: terminal ? { pools: 1 } : undefined });
      } });
    assert.equal(result.history, 'sent');
    assert.equal(result.quota, terminal ? 'sent' : 'rejected');
    assert.equal(calls.length, 2);
    assert.equal(calls[1], terminal ? base + '/api/submit' : paired.url + '/usage/submit');
  }
});

test('activity coalesces within the cooldown and cannot delay the fallback', async () => {
  const { afterActivity, afterAttempt } = await import('../pacafe-desktop/usage-policy.mjs');
  const due = afterAttempt(1000, false);
  assert.equal(due, 2701000);
  assert.equal(afterActivity(due, 1000, 2000), 61000);
  assert.equal(afterActivity(due, 1000, due - 100), due);
  assert.equal(afterAttempt(1000, true), 301000);
});

test('the helper outlasts a long first scan, the quota reading and every request', async () => {
  const { helperLimit, quotaLimit, requestLimit, scanLimit } = await import('../pacafe-desktop/usage-policy.mjs');
  assert.ok(scanLimit >= 120_000);
  assert.ok(helperLimit > scanLimit + quotaLimit + 3 * requestLimit);
});
