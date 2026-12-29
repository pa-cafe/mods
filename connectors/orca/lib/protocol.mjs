import { createHash, createHmac, randomUUID, webcrypto } from 'node:crypto';
import { hostname } from 'node:os';

const subtle = webcrypto.subtle;
const HANDOVER_INFO = new TextEncoder().encode('pa-cafe herdr link v1');
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const WEBHOOK_PATH_RE = /^\/api\/inbound\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;
const DESKTOP_PATH_RE = /^\/api\/(?:herdr|orca)\/desktop\/device\/([a-f0-9-]{36})$/;

export const DEFAULT_CAFE_ORIGIN = 'https://pacafe.dnplus.dev';
export const ORCA_DISCONNECT_BODY = '{"type":"pacafe.orca.disconnect"}';
export const WAKE_PROTOCOL = 'pacafe-herdr-wake-v1';
export const SUPPORTED_DISPATCH_AGENTS = ['claude', 'codex', 'opencode', 'gemini', 'pi'];
export const NOTIFY_SECRET_KEY = 'pacafe.notify.link';
export const DESKTOP_SECRET_KEY = 'pacafe.desktop.link';
export const ALLOWLIST_STORAGE_KEY = 'pacafe.dispatch.allowlist';
export const SESSIONS_STORAGE_KEY = 'pacafe.dispatch.sessions';
export const SENT_EVENTS_STORAGE_KEY = 'pacafe.notify.sent';

const b64url = bytes => Buffer.from(bytes).toString('base64url');
const unb64url = text => new Uint8Array(Buffer.from(text, 'base64url'));

function parseAllowedUrl(input, message) {
  if (typeof input !== 'string') throw new Error(message);
  let parsed;
  try { parsed = new URL(input.trim()); } catch { throw new Error(message); }
  const loopback = LOOPBACK_HOSTS.has(parsed.hostname);
  if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback)) ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(message);
  }
  return parsed;
}

export function validateCafeOrigin(input) {
  const parsed = parseAllowedUrl(input || DEFAULT_CAFE_ORIGIN, 'Invalid PA Cafe URL');
  if (parsed.pathname !== '/') throw new Error('Invalid PA Cafe URL');
  return parsed.origin;
}

export function validateWebhookUrl(input, expectedOrigin) {
  const parsed = parseAllowedUrl(input, 'Invalid webhook URL');
  if (!WEBHOOK_PATH_RE.test(parsed.pathname)) throw new Error('Invalid webhook URL');
  if (expectedOrigin !== undefined && parsed.origin !== validateCafeOrigin(expectedOrigin)) {
    throw new Error('Webhook URL origin mismatch');
  }
  return parsed.href;
}

export function validateDesktopDeviceUrl(input, expectedOrigin) {
  const parsed = parseAllowedUrl(input, 'Invalid desktop device URL');
  const match = DESKTOP_PATH_RE.exec(parsed.pathname);
  if (!match) throw new Error('Invalid desktop device URL');
  if (expectedOrigin !== undefined && parsed.origin !== validateCafeOrigin(expectedOrigin)) {
    throw new Error('Desktop device URL origin mismatch');
  }
  return { url: parsed.href, deviceId: match[1] };
}

export function defaultMachineLabel() {
  try {
    const name = hostname().trim();
    return (name || 'Orca').slice(0, 60);
  } catch {
    return 'Orca';
  }
}

export async function createDeviceKeypair() {
  const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return {
    privateKey: pair.privateKey,
    publicKey: b64url(await subtle.exportKey('raw', pair.publicKey)),
  };
}

export async function unsealHandover(privateKey, sealed) {
  if (!sealed || sealed.v !== 1 || typeof sealed.epk !== 'string' || typeof sealed.iv !== 'string' || typeof sealed.ct !== 'string') {
    throw new Error('Invalid pairing handover format');
  }
  const peer = await subtle.importKey('raw', unb64url(sealed.epk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256);
  const hkdf = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const aesKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: HANDOVER_INFO },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plaintext = await subtle.decrypt(
    { name: 'AES-GCM', iv: unb64url(sealed.iv), additionalData: HANDOVER_INFO },
    aesKey,
    unb64url(sealed.ct),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export function signStandardWebhook(secret, webhookId, timestamp, body) {
  if (typeof secret !== 'string' || !secret) return null;
  const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
  if (!key.length) return null;
  return createHmac('sha256', key).update(`${webhookId}.${timestamp}.${body}`).digest('base64');
}

export function stableWebhookId(parts) {
  const digest = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return `orca-${digest}`;
}

export async function deliverSignedWebhook({
  url,
  secret,
  method = 'POST',
  body,
  webhookId = `msg_${randomUUID()}`,
  fetcher = fetch,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  retryDelaysMs = [1000, 3000],
  timeoutMs = 10_000,
  acceptNotFound = false,
}) {
  const validatedUrl = validateWebhookUrl(url);
  const attempts = retryDelaysMs.length + 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const timestamp = String(Math.floor(now() / 1000));
    const signature = signStandardWebhook(secret, webhookId, timestamp, body);
    if (!signature) return { ok: false, status: 0, webhookId, reason: 'invalid_secret' };
    try {
      const response = await fetcher(validatedUrl, {
        method,
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          'webhook-id': webhookId,
          'webhook-timestamp': timestamp,
          'webhook-signature': `v1,${signature}`,
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok || (acceptNotFound && (response.status === 404 || response.status === 410))) {
        return { ok: true, status: response.status, webhookId };
      }
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
        return { ok: false, status: response.status, webhookId, reason: 'rejected' };
      }
    } catch {
      // retryable network failure
    }
    if (attempt < retryDelaysMs.length) {
      await sleep(retryDelaysMs[attempt]);
    }
  }
  return { ok: false, status: 0, webhookId, reason: 'delivery_failed' };
}

export function deterministicProfileId(projectId, hostId, agent) {
  const bytes = Buffer.from(
    createHash('sha256')
      .update(JSON.stringify(['pa-cafe:orca-profile:v1', projectId, hostId ?? null, agent]))
      .digest()
      .subarray(0, 16),
  );
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function redactCredentials(text, extraSecrets = []) {
  if (typeof text !== 'string') return '';
  let out = text.replace(/(?:hdd_|hd_)[A-Za-z0-9_-]{43}|whsec_[A-Za-z0-9+/=]{16,200}/g, '[redacted]');
  for (const secret of extraSecrets) {
    if (typeof secret === 'string' && secret.length >= 8) {
      out = out.replaceAll(secret, '[redacted]');
    }
  }
  return out;
}

export function parseLinkPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.url !== 'string' || typeof raw.secret !== 'string') return null;
  return raw;
}
