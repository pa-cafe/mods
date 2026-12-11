import { afterEach, describe, expect, it, vi } from 'vitest';
import { signDelivery } from './herdr/link.mjs';
import { freshTimestamp, signStandardWebhook, signedContent, verifyStandardWebhook } from './standard-webhooks.ts';

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

afterEach(() => vi.restoreAllMocks());

describe('Standard Webhooks deliveries', () => {
  it('signs the way the published Standard Webhooks example does', async () => {
    const key = bytes('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
    expect(await signStandardWebhook(key, 'msg_p5jXN8AQM9LWM0D4loKWxJek', '1614265330', '{"test": 2432232314}')).toBe('g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });

  it('signs id, timestamp and body joined by dots, as bytes', () => {
    expect(new TextDecoder().decode(signedContent('msg_1', '100', new TextEncoder().encode('{"a":1}')))).toBe('msg_1.100.{"a":1}');
  });

  it('accepts any matching v1 entry under any key, so a secret can be rotated', async () => {
    const key = new Uint8Array(32).fill(7), old = new Uint8Array(32).fill(9);
    const signature = await signStandardWebhook(key, 'msg_1', '100', 'body');
    expect(await verifyStandardWebhook([old, key], 'msg_1', '100', 'body', `v1,bad v1,${signature}`)).toBe(true);
    expect(await verifyStandardWebhook([old], 'msg_1', '100', 'body', `v1,${signature}`)).toBe(false);
  });

  it('turns away a delivery whose id, timestamp or body was changed after signing', async () => {
    const key = new Uint8Array(32).fill(7);
    const signature = `v1,${await signStandardWebhook(key, 'msg_1', '100', 'body')}`;
    expect(await verifyStandardWebhook([key], 'msg_1', '100', 'body', signature)).toBe(true);
    expect(await verifyStandardWebhook([key], 'msg_2', '100', 'body', signature)).toBe(false);
    expect(await verifyStandardWebhook([key], 'msg_1', '101', 'body', signature)).toBe(false);
    expect(await verifyStandardWebhook([key], 'msg_1', '100', 'body!', signature)).toBe(false);
  });

  it('ignores signature entries that are not v1 or not base64', async () => {
    const key = new Uint8Array(32).fill(7);
    const signature = await signStandardWebhook(key, 'msg_1', '100', 'body');
    for (const header of ['', signature, `v2,${signature}`, 'v1,***']) expect(await verifyStandardWebhook([key], 'msg_1', '100', 'body', header)).toBe(false);
  });

  it('bounds timestamps by the tolerance and takes only whole seconds', () => {
    expect(freshTimestamp('1000', 1_300_000, 300)).toBe(true);
    expect(freshTimestamp('1600', 1_300_000, 300)).toBe(true);
    for (const [timestamp, now] of [['1000', 1_301_000], ['1601', 1_300_000], ['10.5', 10_500], ['', 0], ['-5', 0]] as const) expect(freshTimestamp(timestamp, now, 300)).toBe(false);
  });

  it('accepts what the Herdr bridge signs', async () => {
    const secret = `whsec_${btoa(String.fromCharCode(...new Uint8Array(32).fill(3)))}`;
    const signature = signDelivery(secret, 'delivery-1', '1700000000', '{"type":"pane.agent_status_changed"}');
    expect(await verifyStandardWebhook([new Uint8Array(32).fill(3)], 'delivery-1', '1700000000', '{"type":"pane.agent_status_changed"}', `v1,${signature}`)).toBe(true);
  });

  it('rejects dot-shifted or empty ids and non-digit timestamps', async () => {
    const key1 = new Uint8Array(32).fill(7);
    const sig = await signStandardWebhook(key1, 'msg_1', '1000000000', '1799999999.hello');
    const importSpy = vi.spyOn(crypto.subtle, 'importKey');
    const verifySpy = vi.spyOn(crypto.subtle, 'verify');

    expect(await verifyStandardWebhook([key1], 'msg_1.1000000000', '1799999999', 'hello', `v1,${sig}`)).toBe(false);
    expect(await verifyStandardWebhook([key1], '', '1700000000', 'hello', `v1,${sig}`)).toBe(false);
    for (const badTimestamp of ['', '10.5', '-5', 'abc', '100.200']) {
      expect(await verifyStandardWebhook([key1], 'msg_1', badTimestamp, 'hello', `v1,${sig}`)).toBe(false);
    }
    expect(importSpy).not.toHaveBeenCalled();
    expect(verifySpy).not.toHaveBeenCalled();

    expect(() => signedContent('msg_1.2', '100', 'body')).toThrow();
    expect(() => signedContent('', '100', 'body')).toThrow();
    expect(() => signedContent('msg_1', '10.5', 'body')).toThrow();
    await expect(signStandardWebhook(key1, 'msg_1.2', '100', 'body')).rejects.toThrow();
  });

  it('ignores non-32-byte v1 signatures without importing keys', async () => {
    const key1 = new Uint8Array(32).fill(7), key2 = new Uint8Array(32).fill(9);
    const importSpy = vi.spyOn(crypto.subtle, 'importKey');
    const verifySpy = vi.spyOn(crypto.subtle, 'verify');

    const short = `v1,${btoa(String.fromCharCode(...new Uint8Array(16).fill(1)))}`;
    const long = `v1,${btoa(String.fromCharCode(...new Uint8Array(33).fill(1)))}`;
    const flooded = Array(200).fill('v1,AA==').join(' ');

    expect(await verifyStandardWebhook([key1, key2], 'msg_1', '1700000000', 'hello', `${short} ${long}`)).toBe(false);
    expect(await verifyStandardWebhook([key1, key2], 'msg_1', '1700000000', 'hello', flooded)).toBe(false);
    expect(importSpy).not.toHaveBeenCalled();
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('bounds candidate v1 signatures and imports each key at most once', async () => {
    const key1 = new Uint8Array(32).fill(7), key2 = new Uint8Array(32).fill(9);
    const valid = await signStandardWebhook(key2, 'msg_1', '1700000000', 'hello');
    const wrong = btoa(String.fromCharCode(...new Uint8Array(32).fill(1)));

    const importSpy = vi.spyOn(crypto.subtle, 'importKey');
    const verifySpy = vi.spyOn(crypto.subtle, 'verify');

    const flooded32 = Array(200).fill(`v1,${wrong}`).join(' ');
    expect(await verifyStandardWebhook([key1, key2], 'msg_1', '1700000000', 'hello', flooded32)).toBe(false);
    expect(importSpy).toHaveBeenCalledTimes(2);
    expect(verifySpy).toHaveBeenCalledTimes(5 * 2);

    // A valid signature past the 5-entry cap is ignored, while one within the cap succeeds.
    const beyondCap = [...Array(5).fill(`v1,${wrong}`), `v1,${valid}`].join(' ');
    const withinCap = [...Array(4).fill(`v1,${wrong}`), `v1,${valid}`].join(' ');
    expect(await verifyStandardWebhook([key1, key2], 'msg_1', '1700000000', 'hello', beyondCap)).toBe(false);
    expect(await verifyStandardWebhook([key1, key2], 'msg_1', '1700000000', 'hello', withinCap)).toBe(true);
  });

  it('ignores non-v1 tokens before applying the candidate cap and skips key import when none match', async () => {
    const key = new Uint8Array(32).fill(7);
    const valid = await signStandardWebhook(key, 'msg_1', '1700000000', 'hello');
    const mixed = [...Array(10).fill('v2,ignored'), `v1,${valid}`].join(' ');
    expect(await verifyStandardWebhook([key], 'msg_1', '1700000000', 'hello', mixed)).toBe(true);

    const importSpy = vi.spyOn(crypto.subtle, 'importKey');
    expect(await verifyStandardWebhook([key], 'msg_1', '1700000000', 'hello', 'v2,ignored v3,also-ignored')).toBe(false);
    expect(importSpy).not.toHaveBeenCalled();
  });
});
