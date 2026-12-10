// What a bridge must send to a cafe source, and what the cafe checks. This is Standard Webhooks v1
// (https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md):
//
//   webhook-id         one id per delivery; a retry keeps it
//   webhook-timestamp  seconds since the epoch, as digits
//   webhook-signature  "v1," followed by base64 HMAC-SHA256 of `{id}.{timestamp}.{body}` under the source's secret
//
// The cafe turns away a delivery whose timestamp is too far from its own clock, or that no key it holds signed.

type Bytes = Uint8Array<ArrayBuffer>;

const utf8 = (value: string | Bytes): Bytes => (typeof value === 'string' ? new TextEncoder().encode(value) : value);
const hmacKey = (key: Bytes, usage: 'sign' | 'verify') => crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
function fromBase64(text: string): Bytes | null {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const MAX_SIGNATURES = 5;
const SIGNATURE_BYTES = 32;
const MAX_SIGNATURE_B64_LEN = 64;

const validId = (id: string) => id.length > 0 && !id.includes('.');
const validTimestamp = (timestamp: string) => /^\d+$/.test(timestamp);

/** Whether `timestamp` is whole seconds within `toleranceS` of `now` (milliseconds). */
export const freshTimestamp = (timestamp: string, now: number, toleranceS: number) => /^\d{1,12}$/.test(timestamp) && Math.abs(now / 1000 - Number(timestamp)) <= toleranceS;

/** The bytes that get signed: `{id}.{timestamp}.{body}`. */
export function signedContent(id: string, timestamp: string, body: string | Bytes): Bytes {
  if (!validId(id)) throw new Error('Standard Webhooks id must be non-empty and must not contain "."');
  if (!validTimestamp(timestamp)) throw new Error('Standard Webhooks timestamp must contain only digits');
  const head = utf8(`${id}.${timestamp}.`), tail = utf8(body);
  const out = new Uint8Array(head.byteLength + tail.byteLength);
  out.set(head);
  out.set(tail, head.byteLength);
  return out;
}

/** The base64 signature for one delivery. Send it as `v1,<signature>`. */
export const signStandardWebhook = async (key: Bytes, id: string, timestamp: string, body: string | Bytes) =>
  base64(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(key, 'sign'), signedContent(id, timestamp, body))));

/** True when any `v1,` entry in the header was made with any of `keys`. Several keys let a secret be rotated. */
export async function verifyStandardWebhook(keys: readonly Bytes[], id: string, timestamp: string, body: string | Bytes, header: string) {
  if (!validId(id) || !validTimestamp(timestamp) || keys.length === 0) return false;
  const given: Bytes[] = [];
  let seen = 0;
  for (const part of header.split(' ')) {
    if (!part.startsWith('v1,')) continue;
    if (++seen > MAX_SIGNATURES) break;
    const encoded = part.slice(3);
    if (encoded.length > MAX_SIGNATURE_B64_LEN) continue;
    const bytes = fromBase64(encoded);
    if (bytes && bytes.byteLength === SIGNATURE_BYTES) given.push(bytes);
  }
  if (given.length === 0) return false;
  const content = signedContent(id, timestamp, body);
  // WebCrypto's verify compares in constant time.
  for (const key of keys) {
    const cryptoKey = await hmacKey(key, 'verify');
    for (const signature of given) if (await crypto.subtle.verify('HMAC', cryptoKey, signature, content)) return true;
  }
  return false;
}
