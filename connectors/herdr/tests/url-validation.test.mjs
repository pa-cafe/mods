import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { connect } from '../connect.mjs';
import { readConnection, revokeConnection, validateCafeOrigin, validateConnectionUrl } from '../link.mjs';
import { notifyHerdrEvent } from '../notify.mjs';

const INFO = new TextEncoder().encode('pa-cafe herdr link v1');
const TEST_SECRET = 'whsec_dGVzdC1zaWduaW5nLWtleS0wMTIzNDU2Nzg5';

async function sealHandover(devicePublicKey, handover) {
  const { subtle } = webcrypto;
  const device = await subtle.importKey('raw', Buffer.from(devicePublicKey, 'base64url'), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ephemeral = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: device }, ephemeral.privateKey, 256);
  const hkdf = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: INFO }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: INFO }, key, new TextEncoder().encode(JSON.stringify(handover)));
  return {
    v: 1,
    epk: Buffer.from(await subtle.exportKey('raw', ephemeral.publicKey)).toString('base64url'),
    iv: Buffer.from(iv).toString('base64url'),
    ct: Buffer.from(ct).toString('base64url'),
  };
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address;
}

async function close(server) {
  await new Promise(resolve => server.close(() => resolve()));
}

function makeTempDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function readJsonBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')));
  });
}

test('validateCafeOrigin accepts HTTPS and loopback HTTP origins', () => {
  assert.equal(validateCafeOrigin('https://pacafe.dnplus.dev'), 'https://pacafe.dnplus.dev');
  assert.equal(validateCafeOrigin('https://pacafe.dnplus.dev/'), 'https://pacafe.dnplus.dev');
  assert.equal(validateCafeOrigin('https://cafe.example:8443'), 'https://cafe.example:8443');
  assert.equal(validateCafeOrigin('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.equal(validateCafeOrigin('http://localhost:8787'), 'http://localhost:8787');
  assert.equal(validateCafeOrigin('http://[::1]:8787'), 'http://[::1]:8787');
});

test('validateCafeOrigin rejects disallowed schemes, credentials, paths, queries, and fragments', () => {
  const invalid = [
    'http://pacafe.dnplus.dev',
    'http://169.254.169.254',
    'file:///etc/passwd',
    'ftp://pacafe.dnplus.dev',
    'https://user:pass@pacafe.dnplus.dev',
    'https://user@pacafe.dnplus.dev',
    'https://pacafe.dnplus.dev/api',
    'https://pacafe.dnplus.dev//',
    'https://pacafe.dnplus.dev/?a=1',
    'https://pacafe.dnplus.dev/#frag',
    'not-a-url',
    '',
    null,
  ];
  for (const input of invalid) {
    assert.throws(() => validateCafeOrigin(input), /Invalid cafe origin/, String(input));
  }
});

test('validateConnectionUrl accepts valid webhook URLs and enforces origin and path rules', () => {
  assert.equal(
    validateConnectionUrl('https://pacafe.dnplus.dev/api/inbound/my-house/source-123', 'https://pacafe.dnplus.dev'),
    'https://pacafe.dnplus.dev/api/inbound/my-house/source-123',
  );
  assert.equal(
    validateConnectionUrl('http://127.0.0.1:8787/api/inbound/house/src_1', 'http://127.0.0.1:8787'),
    'http://127.0.0.1:8787/api/inbound/house/src_1',
  );
  assert.equal(
    validateConnectionUrl('http://localhost:8787/api/inbound/house/src_1'),
    'http://localhost:8787/api/inbound/house/src_1',
  );
  assert.equal(
    validateConnectionUrl('http://[::1]:8787/api/inbound/house/src_1'),
    'http://[::1]:8787/api/inbound/house/src_1',
  );

  const invalid = [
    'http://pacafe.dnplus.dev/api/inbound/house/source',
    'file:///api/inbound/house/source',
    'https://user:pass@pacafe.dnplus.dev/api/inbound/house/source',
    'https://pacafe.dnplus.dev/api/inbound/house/source?token=1',
    'https://pacafe.dnplus.dev/api/inbound/house/source#frag',
    'https://pacafe.dnplus.dev/wrong/path',
    'https://pacafe.dnplus.dev/api/inbound/',
    'https://pacafe.dnplus.dev/api/inbound/only-house',
    'https://pacafe.dnplus.dev/api/inbound/house/source/extra',
    'https://pacafe.dnplus.dev/api/inbound/house/../../admin',
    'https://pacafe.dnplus.dev/api/inbound/house/%2e%2e',
  ];
  for (const input of invalid) {
    assert.throws(() => validateConnectionUrl(input), /Invalid connection URL/, input);
  }

  assert.throws(
    () => validateConnectionUrl('https://other.example/api/inbound/house/source', 'https://pacafe.dnplus.dev'),
    /Invalid connection URL/,
  );
});

test('readConnection rejects invalid URLs in pacafe.json and PACAFE_HERDR_URL', t => {
  const configDir = makeTempDir(t, 'herdr-config-');
  const configPath = join(configDir, 'pacafe.json');

  writeFileSync(configPath, JSON.stringify({ url: 'http://169.254.169.254/api/inbound/house/source', secret: TEST_SECRET }));
  assert.equal(readConnection({ HERDR_PLUGIN_CONFIG_DIR: configDir }), null);

  writeFileSync(configPath, JSON.stringify({ url: 'https://user:pass@pacafe.dnplus.dev/api/inbound/house/source', secret: TEST_SECRET }));
  assert.equal(readConnection({ HERDR_PLUGIN_CONFIG_DIR: configDir }), null);

  writeFileSync(configPath, JSON.stringify({ url: 'https://pacafe.dnplus.dev/api/inbound/house/source', secret: TEST_SECRET, cafe: 'Cafe', house: 'house' }));
  assert.deepEqual(readConnection({ HERDR_PLUGIN_CONFIG_DIR: configDir }), {
    url: 'https://pacafe.dnplus.dev/api/inbound/house/source',
    secret: TEST_SECRET,
    cafe: 'Cafe',
    house: 'house',
  });

  assert.equal(readConnection({ PACAFE_HERDR_URL: 'file:///etc/passwd', PACAFE_HERDR_SECRET: TEST_SECRET }), null);
  assert.equal(readConnection({ PACAFE_HERDR_URL: 'http://evil.example/api/inbound/house/source', PACAFE_HERDR_SECRET: TEST_SECRET }), null);
  assert.deepEqual(readConnection({ PACAFE_HERDR_URL: 'https://pacafe.dnplus.dev/api/inbound/house/source', PACAFE_HERDR_SECRET: TEST_SECRET }), {
    url: 'https://pacafe.dnplus.dev/api/inbound/house/source',
    secret: TEST_SECRET,
    cafe: null,
    house: null,
  });
});

test('revokeConnection and notifyHerdrEvent reject invalid URLs before sending any request', async t => {
  const stateDir = makeTempDir(t, 'herdr-state-');
  const event = { event: 'pane.agent_status_changed', data: { pane_id: 'w1:p1', workspace_id: 'w1', agent_status: 'blocked', agent: 'codex' } };
  let readCalled = false;
  let fetchCalled = false;

  for (const badUrl of [
    'http://evil.example/api/inbound/house/source',
    'file:///etc/passwd',
    'https://user:pass@pacafe.dnplus.dev/api/inbound/house/source',
    'http://127.0.0.1:8787/unexpected',
  ]) {
    assert.equal(await revokeConnection({ url: badUrl, secret: TEST_SECRET }), false, badUrl);
    const result = await notifyHerdrEvent(event, {
      socketPath: '/tmp/herdr-test.sock',
      serverIdentity: 'test-server',
      stateDir,
      endpoint: badUrl,
      secret: TEST_SECRET,
      readAgent: async () => { readCalled = true; return null; },
      fetcher: async () => { fetchCalled = true; return new Response('ok'); },
    });
    assert.deepEqual(result, { sent: false, reason: 'missing_config' }, badUrl);
  }
  assert.equal(readCalled, false);
  assert.equal(fetchCalled, false);
});

for (const statusCode of [307, 308]) {
  test(`revokeConnection and notifyHerdrEvent block HTTP ${statusCode} redirects to a canary server`, async t => {
    const stateDir = makeTempDir(t, 'herdr-redirect-');
    let canaryHits = 0;
    const canary = createServer((_req, res) => {
      canaryHits += 1;
      res.writeHead(200).end('canary');
    });
    const internalAddr = await listen(canary);
    t.after(() => close(canary));

    const cafe = createServer((_req, res) => {
      res.writeHead(statusCode, {
        location: `http://127.0.0.1:${internalAddr.port}/internal-canary`,
      });
      res.end();
    });
    const cafeAddr = await listen(cafe);
    t.after(() => close(cafe));

    const endpoint = `http://127.0.0.1:${cafeAddr.port}/api/inbound/house/source-1`;
    const event = { event: 'pane.agent_status_changed', data: { pane_id: 'w1:p1', workspace_id: 'w1', agent_status: 'blocked', agent: 'codex' } };
    const agentSnapshot = {
      agent: 'codex',
      agent_status: 'blocked',
      completion_seq: null,
      state_change_seq: 1,
      terminal_id: 'term-1',
      workspace_id: 'w1',
      pane_id: 'w1:p1',
      terminal_title: 'test',
    };

    const revokeResult = await revokeConnection({ url: endpoint, secret: TEST_SECRET });
    const notifyResult = await notifyHerdrEvent(event, {
      socketPath: '/tmp/herdr-test.sock',
      serverIdentity: 'test-server',
      stateDir,
      endpoint,
      secret: TEST_SECRET,
      readAgent: async () => agentSnapshot,
    });

    assert.equal(revokeResult, false);
    assert.deepEqual(notifyResult, { sent: false, reason: 'delivery_failed' });
    assert.equal(canaryHits, 0);
  });
}

test('connect rejects invalid PACAFE_ORIGIN before making requests', async t => {
  const configDir = makeTempDir(t, 'herdr-connect-origin-');
  for (const badOrigin of [
    'http://evil.example',
    'file:///tmp',
    'https://user:pass@pacafe.dnplus.dev',
    'https://pacafe.dnplus.dev/subpath',
  ]) {
    await assert.rejects(
      () => connect({ PACAFE_ORIGIN: badOrigin, PACAFE_NO_BROWSER: '1', HERDR_PLUGIN_CONFIG_DIR: configDir }),
      /Invalid cafe origin/,
      badOrigin,
    );
  }
});

test('connect blocks HTTP 307 redirect on pairing start without hitting canary server', async t => {
  const configDir = makeTempDir(t, 'herdr-connect-redirect-');
  let canaryHits = 0;
  const canary = createServer((_req, res) => {
    canaryHits += 1;
    res.writeHead(200).end('canary');
  });
  const canaryAddr = await listen(canary);
  t.after(() => close(canary));

  const cafe = createServer((_req, res) => {
    res.writeHead(307, { location: `http://127.0.0.1:${canaryAddr.port}/internal-canary` });
    res.end();
  });
  const cafeAddr = await listen(cafe);
  t.after(() => close(cafe));

  await assert.rejects(() => connect({
    PACAFE_ORIGIN: `http://127.0.0.1:${cafeAddr.port}`,
    PACAFE_NO_BROWSER: '1',
    HERDR_PLUGIN_CONFIG_DIR: configDir,
  }));
  assert.equal(canaryHits, 0);
  assert.equal(existsSync(join(configDir, 'pacafe.json')), false);
});

test('connect rejects cross-origin and invalid handover URLs and accepts valid loopback pairing', async t => {
  async function runPairing(makeHandoverUrl) {
    const configDir = makeTempDir(t, 'herdr-connect-handover-');
    let publicKey = null;
    const cafe = createServer(async (req, res) => {
      const body = await readJsonBody(req);
      if (req.url === '/api/herdr/link') {
        publicKey = body.publicKey;
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
          deviceCode: 'hd_test',
          userCode: 'BCDF-2345',
          verificationUrl: `http://127.0.0.1:${cafeAddr.port}/?herdr=BCDF-2345`,
          interval: 0.01,
          expiresAt: Date.now() + 5_000,
        }));
        return;
      }
      if (req.url === '/api/herdr/link/poll') {
        const sealed = await sealHandover(publicKey, {
          url: makeHandoverUrl(`http://127.0.0.1:${cafeAddr.port}`),
          secret: TEST_SECRET,
          house: 'my-house',
          cafe: 'Test Cafe',
        });
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'approved', sealed }));
        return;
      }
      res.writeHead(404).end();
    });
    const cafeAddr = await listen(cafe);
    try {
      const result = await connect({
        PACAFE_ORIGIN: `http://127.0.0.1:${cafeAddr.port}`,
        PACAFE_NO_BROWSER: '1',
        HERDR_PLUGIN_CONFIG_DIR: configDir,
        HERDR_BIN_PATH: '/bin/true',
      });
      return { result, configDir, origin: `http://127.0.0.1:${cafeAddr.port}` };
    } finally {
      await close(cafe);
    }
  }

  for (const badFactory of [
    () => 'https://other.example/api/inbound/my-house/source-1',
    () => 'http://169.254.169.254/api/inbound/my-house/source-1',
    () => 'file:///api/inbound/my-house/source-1',
    origin => origin.replace('http://', 'http://user:pass@') + '/api/inbound/my-house/source-1',
    origin => `${origin}/wrong/path`,
  ]) {
    const configDir = makeTempDir(t, 'herdr-connect-bad-');
    let publicKey = null;
    const cafe = createServer(async (req, res) => {
      const body = await readJsonBody(req);
      if (req.url === '/api/herdr/link') {
        publicKey = body.publicKey;
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
          deviceCode: 'hd_test',
          userCode: 'BCDF-2345',
          verificationUrl: `http://127.0.0.1:${cafeAddr.port}/?herdr=BCDF-2345`,
          interval: 0.01,
          expiresAt: Date.now() + 5_000,
        }));
        return;
      }
      if (req.url === '/api/herdr/link/poll') {
        const sealed = await sealHandover(publicKey, {
          url: badFactory(`http://127.0.0.1:${cafeAddr.port}`),
          secret: TEST_SECRET,
          house: 'my-house',
          cafe: 'Test Cafe',
        });
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'approved', sealed }));
        return;
      }
      res.writeHead(404).end();
    });
    const cafeAddr = await listen(cafe);
    try {
      await assert.rejects(
        () => connect({
          PACAFE_ORIGIN: `http://127.0.0.1:${cafeAddr.port}`,
          PACAFE_NO_BROWSER: '1',
          HERDR_PLUGIN_CONFIG_DIR: configDir,
          HERDR_BIN_PATH: '/bin/true',
        }),
        /Invalid connection URL/,
      );
      assert.equal(existsSync(join(configDir, 'pacafe.json')), false);
    } finally {
      await close(cafe);
    }
  }

  const good = await runPairing(origin => `${origin}/api/inbound/my-house/source-1`);
  assert.equal(good.result, true);
  const saved = JSON.parse(readFileSync(join(good.configDir, 'pacafe.json'), 'utf8'));
  assert.equal(saved.url, `${good.origin}/api/inbound/my-house/source-1`);
  assert.equal(saved.secret, TEST_SECRET);
  assert.equal(saved.house, 'my-house');
  assert.equal(saved.cafe, 'Test Cafe');
});
