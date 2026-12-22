import { combineReports, quotaLimit, requestLimit, scanLimit } from './usage-policy.mjs';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { accessSync, constants, lstatSync } from 'node:fs';
import { open, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const maxHistory = 9 * 1024 * 1024;
const maxQuota = 250 * 1024;
const houseId = /^[a-z0-9-]{1,48}$/;
const graphTools = new Set(['codex', 'claude']);
const idPattern = /^[A-Za-z0-9._:-]{1,96}$/;
const quotaAge = 5 * 60;
const command = fileURLToPath(new URL(`./bin/pacafe-tokscale-history${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));

export function usageHelperAvailable() {
  try { accessSync(command, constants.X_OK); return lstatSync(command).isFile(); }
  catch { return false; }
}

async function boundedBytes(file, limit) {
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('oversize');
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== stat.size) throw new Error('changed');
    return bytes.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

const boundedJson = async (file, limit) => JSON.parse((await boundedBytes(file, limit)).toString('utf8'));

export function stableDevice(device, override) {
  if (typeof device?.id !== 'string' || !idPattern.test(device.id) || (override && override !== device.id)) return null;
  // Preserve the existing name on the server by omitting it; it can contain personal data.
  return { id: device.id };
}

const count = value => Number.isSafeInteger(value) && value >= 0;
const amount = value => Number.isFinite(value) && value >= 0;
const model = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:+/-]{0,159}$/.test(value) && !value.includes('..');
// Tokscale joins the names with ", " when one model ran through several providers.
const provider = value => typeof value === 'string' && value.length <= 100 && value.split(', ').every(model);
// A name that is not a plain identifier is hidden and its tokens stay, so one odd row does not block the history.
const names = row => ({ modelId: model(row.modelId) ? row.modelId : 'unknown', providerId: provider(row.providerId) ? row.providerId : null });
const isoTime = value => typeof value === 'string' && value.length <= 40 && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
const tokenFields = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning'];

export function historyEnvelope(graph, device) {
  const { generatedAt, version } = graph?.meta ?? {};
  if (!device || !isoTime(generatedAt) || typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[+-][A-Za-z0-9.-]+)?$/.test(version) ||
      !Array.isArray(graph?.contributions) || !graph.contributions.length) return null;
  const contributions = [];
  for (const day of graph.contributions) {
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day.date) ||
        !count(day.totals?.tokens) || !count(day.totals?.messages) || !amount(day.totals?.cost) ||
        !Array.isArray(day.clients) || !day.clients.length) return null;
    const clients = [];
    for (const row of day.clients) {
      if (!graphTools.has(row?.client) ||
          !count(row.messages) || !amount(row.cost) || !tokenFields.every(key => count(row.tokens?.[key]))) return null;
      clients.push({ client: row.client, ...names(row),
        tokens: Object.fromEntries(tokenFields.map(key => [key, row.tokens[key]])), cost: row.cost, messages: row.messages,
        ...(row.costMetadata && { costMetadata: { currency: 'USD', provenance: 'estimated', pricingVersion: null, source: 'Tokscale core cache' } }) });
    }
    contributions.push({ date: day.date, totals: { tokens: day.totals.tokens, messages: day.totals.messages,
      cost: day.totals.cost, costIsComplete: false }, clients });
  }
  // Project again at the upload boundary so future scanner fields cannot accidentally reach the host.
  return { meta: { generatedAt, version }, contributions, device: { id: device.id } };
}

const validPercent = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
const label = (value, limit = 60) => typeof value === 'string' && value.length > 0 && value.length <= limit && /^[\p{L}\p{N} .()+%:_-]+$/u.test(value);
const providers = new Set(['codex', 'claude', 'claude-code', 'openai', 'anthropic']);

export function observedQuota(cache, now = Date.now()) {
  const time = Math.floor(now / 1000);
  if (!Array.isArray(cache?.data) || !Number.isSafeInteger(cache.timestamp) || cache.timestamp > time ||
      time - cache.timestamp > quotaAge) return null;
  const data = cache.data.flatMap(row => {
    const accountId = row?.account?.id ?? (row?.provider === 'Claude' && !row.email ? 'unmapped' : null);
    if (!providers.has(typeof row?.provider === 'string' ? row.provider.toLowerCase() : '') ||
        typeof accountId !== 'string' || !/^[a-zA-Z0-9:_-]{1,120}$/.test(accountId) ||
        (row.freshness && (row.freshness.stale !== false || !Number.isSafeInteger(row.freshness.fetched_at) ||
          row.freshness.fetched_at > time || time - row.freshness.fetched_at > quotaAge)) || !Array.isArray(row.metrics)) return [];
    const metrics = row.metrics.flatMap(metric => {
      if (!label(metric?.label) || !validPercent(metric.used_percent) || !validPercent(metric.remaining_percent)) return [];
      const resets_at = typeof metric.resets_at === 'string' && /^\d{4}-\d\d-\d\dT/.test(metric.resets_at) && Number.isFinite(Date.parse(metric.resets_at)) ? metric.resets_at : null;
      return [{ label: metric.label, used_percent: metric.used_percent, remaining_percent: metric.remaining_percent, resets_at }];
    }).slice(0, 8);
    return metrics.length ? [{ provider: row.provider, ...(label(row.plan, 40) ? { plan: row.plan } : {}),
      account: { id: accountId }, metrics }] : [];
  }).slice(0, 50);
  return data.length ? { timestamp: cache.timestamp, data } : null;
}

async function graph(scanner, env, config) {
  const temporary = await mkdtemp(join(tmpdir(), 'pacafe-tokscale-'));
  try {
    if (config) {
      const sandboxCache = join(temporary, 'cache');
      await mkdir(sandboxCache, { mode: 0o700 });
      for (const name of ['pricing-litellm.json', 'pricing-openrouter.json', 'pricing-models-dev.json']) {
        const prices = await boundedBytes(join(config, 'cache', name), 8 * 1024 * 1024).catch(() => null);
        if (prices) await writeFile(join(sandboxCache, name), prices, { mode: 0o600 });
      }
    }
    return await new Promise((resolve, reject) => {
      // Explicit allowlist: do not give the scanner upload tokens or API settings.
      const childEnv = { TOKSCALE_CONFIG_DIR: temporary, TOKSCALE_PRICING_CACHE_ONLY: '1' };
      for (const key of ['HOME', 'USERPROFILE', 'PATH', 'SYSTEMROOT', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'TZ']) {
        if (env[key]) childEnv[key] = env[key];
      }
      const proc = spawn(command, { env: childEnv, stdio: ['pipe', 'pipe', 'ignore'], timeout: scanLimit });
      const chunks = [];
      let size = 0;
      proc.stdout.on('data', chunk => {
        size += chunk.length;
        if (size > maxHistory) proc.kill();
        else chunks.push(chunk);
      });
      proc.stdin.on('error', reject);
      proc.on('error', reject);
      proc.on('close', code => {
        if (code !== 0 || size > maxHistory) return reject(new Error('scan'));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('scan')); }
      });
      proc.stdin.end(JSON.stringify(scanner));
    });
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

function holdLock(file) {
  return new Promise(resolve => {
    const child = spawn(command, ['--hold-lock', file], { stdio: ['pipe', 'pipe', 'ignore'],
      env: process.platform === 'win32' ? { SYSTEMROOT: process.env.SYSTEMROOT } : {} });
    const controller = new AbortController();
    let answer = '', reported = false, timer;
    const settle = value => {
      if (reported) return;
      reported = true;
      clearTimeout(timer);
      resolve(value);
    };
    const terminate = () => {
      controller.abort();
      child.kill();
      settle({ error: 'unavailable' });
    };
    timer = setTimeout(terminate, 2000);
    child.stdin.on('error', terminate);
    child.once('error', terminate);
    child.once('close', () => { controller.abort(); settle({ error: 'unavailable' }); });
    child.stdout.on('data', bytes => {
      answer += bytes;
      if (answer === 'locked\n' || answer === 'locked\r\n') {
        settle({ signal: controller.signal, release: () => child.stdin.end() });
      } else if (answer === 'busy\n' || answer === 'busy\r\n') {
        settle({ error: 'busy' });
      } else if (answer.length > 12) terminate();
    });
  });
}

function sessionRows(graph, tracked, now) {
  const ids = new Set(tracked.filter(s => s.replyPolicy === 1 && s.replyNonce)
    .map(s => s.replyLifecycle === 'codex' ? 'codex:' + s.agentSession : s.replyLifecycle === 'claude' ? 'claude:' + s.id : ''));
  const rows = [];
  for (const s of graph.sessions ?? []) {
    if (!graphTools.has(s.client) || typeof s.sessionId !== 'string' || !idPattern.test(s.sessionId) ||
      !count(s.firstSeen) || !count(s.lastSeen) || s.firstSeen > s.lastSeen || s.lastSeen < now - 90 * 86_400_000 ||
      !count(s.messages) || !tokenFields.every(key => count(s.tokens?.[key]))) continue;
    const id = s.client === 'codex' ? s.sessionId.slice(-36) : s.sessionId;
    if (!ids.has(s.client + ':' + id) || !Array.isArray(s.models)) continue;
    rows.push({ client: s.client, sessionId: s.sessionId, firstSeen: s.firstSeen, lastSeen: s.lastSeen, messages: s.messages,
      tokens: Object.fromEntries(tokenFields.map(key => [key, s.tokens[key]])),
      models: s.models.slice(0, 50).map(names) });
  }
  return rows.slice(0, 10000);
}

async function configuration(path, limit) {
  try { return await boundedJson(path, limit); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

function hasSidecar() {
  try { accessSync(new URL('./bin/tokscale' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url), constants.X_OK); return true; }
  catch { return false; }
}

function accountQuota(env, device, config) {
  const childEnv = {};
  for (const name of ['HOME', 'USERPROFILE', 'PATH', 'SYSTEMROOT', 'APPDATA', 'XDG_CONFIG_HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'TOKSCALE_CONFIG_DIR']) {
    if (env[name]) childEnv[name] = env[name];
  }
  return new Promise((resolve, reject) => {
    execFile(command, ['--quota', device], { env: { ...childEnv, TOKSCALE_CONFIG_DIR: config }, timeout: quotaLimit, maxBuffer: maxQuota }, (error, out) => {
      if (error) return reject(error);
      try { resolve(JSON.parse(out)); } catch (cause) { reject(cause); }
    });
  });
}

export async function syncTokscale(origin, { mode = 'preview', paired, env = process.env, home = homedir(), request = fetch, scan = graph,
  now = Date.now, permitted = () => true, lockFile, lock = holdLock, refresh = accountQuota, tracked = [], readSource, saveSource,
  readSharing, saveSharing, terminal = false } = {}) {
  const config = env.TOKSCALE_CONFIG_DIR || (process.platform === 'darwin' ? join(home, '.config', 'tokscale')
    : process.platform === 'win32' ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'tokscale')
    : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'tokscale'));
  const fail = reason => ({ history: reason, quota: reason });
  if (!isAbsolute(config) || !lockFile || !paired || !houseId.test(paired.house) || !permitted()) return fail('disconnected');
  const url = new URL(paired.url);
  if (terminal ? origin !== 'https://pacafe.dnplus.dev' || paired.url !== origin || !paired.secret : url.origin !== origin || !/^\/api\/herdr\/desktop\/device\/[a-f0-9-]{36}$/.test(url.pathname) || url.search || url.hash ||
      url.username || url.password || !/^hdd_[A-Za-z0-9_-]{43}$/.test(paired.secret)) return fail('disconnected');
  if (!['preview', 'upload', 'enable', 'disable', 'auto', 'quota-on', 'quota-off'].includes(mode)) return fail('unavailable');
  if (mode === 'disable' || mode === 'quota-off') {
    const next = { enabled: mode !== 'disable' && readSharing().enabled, quota: false };
    saveSharing(next);
    return { history: 'unchanged', quota: 'off', sharing: next };
  }
  const held = await lock(lockFile);
  if (!held.signal) return fail(held.error);
  try {
    const uploading = mode !== 'preview';
    const automatic = mode === 'auto';
    const prior = readSharing();
    if (automatic && !prior.enabled) return fail('off');
    if (mode === 'quota-on' && !prior.enabled) return fail('off');
    const settings = await configuration(join(config, 'settings.json'), 128 * 1024);
    const legacy = await configuration(join(config, 'device.json'), 8192);
    const original = settings?.scanner;
    const saved = readSource();
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones = [saved?.zone, original?.bucketTimezone, legacy?.pacafeTimezone].filter(value => value != null);
    const zone = zones[0] ?? (!legacy ? local : null);
    const device = stableDevice(saved ?? legacy, env.TOKSCALE_DEVICE_ID);
    if (uploading && ((legacy || saved || env.TOKSCALE_DEVICE_ID) && !device || saved && legacy && saved.id !== legacy.id)) return fail('no-device');
    if (uploading && (!zone || zones.some(value => value !== zone))) return fail('no-timezone');
    if (zone) new Intl.DateTimeFormat('en', { timeZone: zone });
    const source = { id: device?.id ?? (uploading ? randomUUID() : 'preview-only'), zone };
    const headers = { Authorization: 'Bearer ' + paired.secret, 'X-PA-Cafe-House': paired.house };
    const call = (path, options) => request(terminal ? origin + (path === 'check' ? '/api/auth/token?house=' + paired.house : '/api/' + path) : paired.url + '/usage/' + path, {
      ...options, headers: { ...headers, ...options.headers }, redirect: 'error',
      signal: AbortSignal.any([held.signal, AbortSignal.timeout(requestLimit)]) });
    if (uploading) {
      if (!permitted()) return fail('disconnected');
      const response = await call('check', { method: 'GET' });
      const proof = response.ok ? await response.json() : null;
      if (!proof?.houseMatched || (terminal ? proof.ok !== true : proof.version !== 1) || !permitted()) return fail('house-not-verified');
      if (!legacy) {
        await mkdir(config, { recursive: true, mode: 0o700 });
        try {
          await writeFile(join(config, 'device.json'), JSON.stringify({ id: source.id, createdAt: new Date(now()).toISOString(), pacafeTimezone: zone }), { flag: 'wx', mode: 0o600 });
        } catch (error) {
          if (error.code === 'EEXIST') return fail('busy');
          throw error;
        }
      }
      if (!saved) saveSource(source);
      if (mode === 'enable' || mode === 'quota-on') {
        if (prior.revision !== readSharing().revision) return fail('off');
        saveSharing({ enabled: true, quota: mode === 'quota-on' || prior.quota });
      }
    }
    const sharing = readSharing();
    const allowed = quota => permitted() && !held.signal.aborted && (!automatic || readSharing().enabled) &&
      (!quota || readSharing().quota) && readSharing().revision === sharing.revision;
    const send = async (path, data, limit) => {
      const body = JSON.stringify(data);
      if (Buffer.byteLength(body) > limit) return 'too-large';
      if (!allowed(path === 'quota' || !!data.quota)) return 'disconnected';
      try {
        const response = await call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        if (!response.ok) return response.status === 401 ? 'disconnected' : 'rejected';
        const receipt = await response.json();
        if (path === 'submit' && typeof receipt?.submissionId !== 'string') return 'rejected';
        if (path === 'quota' && !(Number.isSafeInteger(receipt?.pools) && receipt.pools > 0)) return 'rejected';
        if (data.quota) result.quota = receipt.quota?.pools > 0 ? 'sent' : 'rejected';
        return receipt.warnings?.length ? 'partial' : 'sent';
      } catch { return 'unavailable'; }
    };
    const result = { history: 'unchanged', quota: 'off' };
    let history, balance, partial;
    if (mode !== 'quota-on') {
      try {
        const snapshot = await scan({ bucketTimezone: zone ?? local, extraScanPaths: original?.extraScanPaths }, env, config);
        const payload = historyEnvelope(snapshot, source);
        if (!uploading) {
          const days = payload?.contributions ?? [];
          const tokens = days.reduce((sum, day) => sum + day.totals.tokens, 0);
          const cost = days.reduce((sum, day) => sum + day.totals.cost, 0);
          return { history: days.length ? zone ? 'preview' : 'provisional' : 'empty', quota: 'off', days: days.length, tokens, cost };
        }
        if (payload) {
          const sessions = sessionRows(snapshot, tracked, now());
          if (sessions.length) payload.sessions = sessions;
          history = payload;
        } else result.history = snapshot?.contributions?.length === 0 ? 'empty' : 'unavailable';
      } catch { result.history = 'unavailable'; }
    }
    if (sharing.quota && allowed(true)) {
      try {
        const fresh = refresh === accountQuota && usageHelperAvailable() && hasSidecar();
        const cache = fresh ? null : await configuration(join(config, 'cache', 'subscription-usage-cache.json'), maxQuota).catch(() => null);
        const cached = observedQuota(cache, now());
        const reading = cached ? null : await refresh(env, source.id, config);
        if (reading?.report?.quota && reading.report.device?.id === source.id) {
          balance = reading.report;
          partial = reading.partial;
        } else {
          const quota = cached ?? observedQuota(reading, now());
          result.quota = quota ? await send('quota', quota, maxQuota) : 'no-observation';
        }
      } catch { result.quota = 'unavailable'; }
    }
    if (history || balance) {
      const status = await send('submit', combineReports(history, balance), maxHistory);
      if (history) result.history = status;
      if (balance && result.quota === 'off') result.quota = status;
      if (partial && result.quota === 'sent') result.quota = 'partial';
    }
    return { ...result, sharing: readSharing() };
  } finally { held.release(); }
}
