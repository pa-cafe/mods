import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify, stripVTControlCharacters } from 'node:util';
import { test } from 'node:test';

const scanner = process.env.PACAFE_TEST_USAGE_SCANNER;
const exec = promisify(execFile);

test('native usage helper reads synthetic history, previews offline and uploads only after matched scoped proof',
  { skip: !scanner, timeout: 30_000 }, async t => {
    const fresh = await mkdtemp(join(tmpdir(), 'pacafe-native-usage-test-'));
    t.after(() => rm(fresh, { recursive: true, force: true }));
    const home = join(fresh, 'home'), profile = join(fresh, 'profile'), mod = join(profile, 'mods', 'pacafe-desktop');
    const config = join(home, '.config', 'tokscale'), codex = join(home, '.codex'), claude = join(home, '.claude');
    const linked = join(profile, 'data', 'pacafe-desktop-link');
    const day = new Date(Date.now() - 172800000).toISOString().slice(0, 10);
    const id = '11111111-1111-1111-1111-111111111111';
    const sessions = join(codex, 'sessions', ...day.split('-'));
    await mkdir(join(profile, 'mods'), { recursive: true });
    await cp(fileURLToPath(new URL('../pacafe-desktop/', import.meta.url)), mod, { recursive: true, filter: src => !src.endsWith('/bin') });
    await Promise.all([mkdir(sessions, { recursive: true }), mkdir(claude, { recursive: true }), mkdir(join(config, 'cache'), { recursive: true }),
      mkdir(join(mod, 'bin'), { recursive: true }), mkdir(linked, { recursive: true })]);
    const binary = join(mod, 'bin', process.platform === 'win32' ? 'pacafe-tokscale-history.exe' : 'pacafe-tokscale-history');
    await copyFile(scanner, binary);
    await chmod(binary, 0o700);
    const secret = 'hdd_' + 'Y'.repeat(43), house = 'fixture-house';
    const seen = [];
    let proof = false;
    const server = createServer(async (req, res) => {
      let input = '';
      for await (const chunk of req) input += chunk;
      seen.push({ url: req.url, method: req.method, authorization: req.headers.authorization, data: input ? JSON.parse(input) : null });
      const result = req.url?.endsWith('/usage/check') ? proof ? { version: 1, houseMatched: true } : { user: { username: 'Older fixture' } }
        : req.url.endsWith('/usage/quota') ? { pools: 1 } : { submissionId: 'isolated-fixture' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    });
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).on('error', reject));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = `${origin}/api/herdr/desktop/device/00000000-0000-0000-0000-000000000001`;
    const json = (prefix, file, data) => writeFile(join(prefix, file), JSON.stringify(data), { mode: 0o600 });
    await json(linked, 'connection.json', { url, secret, cafe: 'Synthetic Cafe', house });
    await json(linked, 'dispatch.json', { device: url, sessions: [{ replyPolicy: 1, replyNonce: 'fixture', replyLifecycle: 'codex', agentSession: id }] });
    await json(config, 'device.json', { id: 'tokscale-existing-device', name: 'not transmitted' });
    await json(config, 'settings.json', { scanner: { bucketTimezone: 'Asia/Taipei' }, autosubmit: { enabled: false } });
    await json(config, 'cache/subscription-usage-cache.json', { timestamp: Math.floor(Date.now() / 1000), data: [
      { provider: 'Codex', account: { id: 'acct_fixture', email: 'not-transmitted@example.test' },
        metrics: [{ label: '5h', used_percent: 40, remaining_percent: 60 }] },
    ] });
    const usage = { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3 };
    await writeFile(join(sessions, `rollout-${day}T16-00-00-${id}.jsonl`), [
      { timestamp: `${day}T16:00:00Z`, type: 'turn_context', payload: { model: 'gpt-5.2', rawPrompt: 'not transmitted' } },
      { timestamp: `${day}T16:00:01Z`, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage, last_token_usage: usage } } },
    ].map(line => JSON.stringify(line)).join('\n') + '\n');
    const env = { HOME: home, USERPROFILE: home, CODEX_HOME: codex, CLAUDE_CONFIG_DIR: claude, TOKSCALE_CONFIG_DIR: config, TZ: 'UTC',
      PACAFE_DESKTOP_ORIGIN: origin, ...(process.platform === 'win32' && { SYSTEMROOT: process.env.SYSTEMROOT }) };
    const call = async (action, ...args) => JSON.parse((await exec(process.execPath, [join(mod, 'credentials.mjs'), action, profile, ...args], { env })).stdout);
    assert.deepEqual(await call('load'), { url, cafe: 'Synthetic Cafe', usageHelperAvailable: true });
    const run = mode => call('tokscale-usage', url, mode);
    const base = new URL(url).pathname + '/usage/';
    const preview = await run('preview');
    assert.equal(preview.history, 'preview');
    assert.equal(preview.tokens, 13);
    assert.equal(preview.quota, 'off');
    assert.deepEqual(seen, []);
    assert.equal((await run('upload')).history, 'house-not-verified');
    assert.deepEqual(seen.map(hit => hit.url), [base + 'check']);
    proof = true;
    seen.length = 0;
    await json(config, 'settings.json', {});
    assert.equal((await run('preview')).history, 'provisional');
    assert.equal((await run('upload')).history, 'no-timezone');
    assert.deepEqual(seen, []);
    assert.deepEqual(JSON.parse(await readFile(join(config, 'settings.json'), 'utf8')), {});
    await json(config, 'settings.json', { scanner: { bucketTimezone: 'Asia/Taipei' } });
    assert.equal((await run('enable')).history, 'sent');
    assert.deepEqual(seen.map(hit => hit.url), [base + 'check', base + 'submit']);
    assert.deepEqual(seen[1].data.device, { id: 'tokscale-existing-device' });
    assert.equal(seen[1].data.contributions[0].totals.tokens, 13);
    assert.equal(seen[1].data.contributions[0].date, new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10));
    assert.ok(seen[1].data.sessions?.[0].sessionId.endsWith(id));
    assert.ok(seen[1].data.sessions[0].firstSeen >= Date.parse(day));
    assert.equal((await run('quota-on')).quota, 'sent');
    assert.deepEqual(seen[3].data.data[0].account, { id: 'acct_fixture' });
    assert.ok(seen.every(hit => hit.authorization === 'Bearer ' + secret));
    assert.doesNotMatch(JSON.stringify(seen.map(hit => hit.data)), /not[ -]transmitted|hdd_|\.codex|rawPrompt/u);
    assert.equal((await call('load')).sharing.quota, true);
    await run('disable');
    assert.equal((await run('auto')).history, 'off');
    assert.equal(seen.length, 4);
    await call('forget');
    assert.equal((await run('upload')).history, 'disconnected');
  });

test('the quota reader knows every tool the bundled Tokscale lists', { skip: !scanner, timeout: 60_000 }, async t => {
  const home = await mkdtemp(join(tmpdir(), 'pacafe-usage-tools-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cli = join(dirname(scanner), process.platform === 'win32' ? 'tokscale.exe' : 'tokscale');
  // Nothing is signed in here, so the CLI names each tool as left out.
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'roaming'), LOCALAPPDATA: join(home, 'local'),
    TOKSCALE_CONFIG_DIR: join(home, '.config', 'tokscale'), PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin',
    ...(process.platform === 'win32' && { SYSTEMROOT: process.env.SYSTEMROOT }) };
  const { stdout, stderr } = await exec(cli, ['--debug', '--no-spinner', 'usage', '--json'], { env });
  assert.deepEqual(JSON.parse(stdout), []);
  const plain = stripVTControlCharacters(stderr);
  const listed = [...plain.matchAll(/usage provider filtered out: no credentials detected provider="([^"]+)"/g)].map(match => match[1]);
  const source = await readFile(new URL('../tools/tokscale-history/src/quota.rs', import.meta.url), 'utf8');
  const known = source.slice(source.indexOf('const TOOLS'), source.indexOf('];', source.indexOf('const TOOLS')));
  assert.deepEqual([...known.matchAll(/\("[a-z-]+", "([^"]+)"\)/g)].map(match => match[1]).sort(), listed.sort());
  // Without JSON it starts an error with the tool's name. The reader takes a tool it does not name as having no quota.
  await mkdir(join(home, '.grok'));
  await writeFile(join(home, '.grok', 'auth.json'), '{}');
  assert.match((await exec(cli, ['--no-spinner', 'usage'], { env })).stderr, /^Grok: .*login/m);
});
