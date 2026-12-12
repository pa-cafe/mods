import { describe, expect, it, vi } from 'vitest';
import { browserLaunchCommand, openBrowser, validateOrigin, validateVerificationUrl } from './connect.mjs';

describe('Herdr connect URL validation', () => {
  describe('validateOrigin', () => {
    it('accepts https origins and loopback http origins', () => {
      expect(validateOrigin('https://pacafe.dnplus.dev').origin).toBe('https://pacafe.dnplus.dev');
      expect(validateOrigin('https://pacafe.dnplus.dev///').origin).toBe('https://pacafe.dnplus.dev');
      expect(validateOrigin('http://127.0.0.1:8787').origin).toBe('http://127.0.0.1:8787');
      expect(validateOrigin('http://localhost:3000/').origin).toBe('http://localhost:3000');
      expect(validateOrigin('http://[::1]:8787').origin).toBe('http://[::1]:8787');
    });

    it('rejects non-loopback http, non-http schemes, credentials, paths, and unsafe characters', () => {
      for (const bad of [
        '',
        'http://pacafe.dnplus.dev',
        'http://192.168.1.10:8787',
        'file:///tmp/pacafe',
        'javascript:alert(1)',
        'https://user:pass@pacafe.dnplus.dev',
        'https://pacafe.dnplus.dev/path',
        'https://pacafe.dnplus.dev/?a=1',
        'https://pacafe.dnplus.dev/#frag',
        'https://pacafe.dnplus.dev\n',
        'https://pacafe.dnplus.dev/a b',
      ]) {
        expect(() => validateOrigin(bad), bad).toThrow('Invalid cafe origin');
      }
    });
  });

  describe('validateVerificationUrl', () => {
    const httpsOrigin = 'https://pacafe.dnplus.dev';
    const loopbackOrigin = 'http://127.0.0.1:8787';

    it('accepts valid same-origin https and loopback http verification URLs', () => {
      expect(validateVerificationUrl('https://pacafe.dnplus.dev/?herdr=ABCD-2345', httpsOrigin)).toBe('https://pacafe.dnplus.dev/?herdr=ABCD-2345');
      expect(validateVerificationUrl('/?herdr=ABCD-2345', httpsOrigin)).toBe('https://pacafe.dnplus.dev/?herdr=ABCD-2345');
      expect(validateVerificationUrl('http://127.0.0.1:8787/?herdr=ABCD-2345', loopbackOrigin)).toBe('http://127.0.0.1:8787/?herdr=ABCD-2345');
      expect(validateVerificationUrl('/link?code=ABCD-2345', loopbackOrigin)).toBe('http://127.0.0.1:8787/link?code=ABCD-2345');
    });

    it('constructs a safe verification URL from origin and validated userCode when omitted', () => {
      expect(validateVerificationUrl(undefined, httpsOrigin, 'ABCD-2345')).toBe('https://pacafe.dnplus.dev/?herdr=ABCD-2345');
      expect(validateVerificationUrl('', loopbackOrigin, 'WXYZ-9876')).toBe('http://127.0.0.1:8787/?herdr=WXYZ-9876');
      expect(() => validateVerificationUrl(undefined, httpsOrigin, 'bad-code')).toThrow('Invalid verification URL');
      expect(() => validateVerificationUrl(undefined, httpsOrigin, 'ABCD-2345&calc')).toThrow('Invalid verification URL');
    });

    it('rejects cross-origin URLs', () => {
      for (const bad of [
        'https://evil.example/?herdr=ABCD-2345',
        '//evil.example/?herdr=ABCD-2345',
        'https://pacafe.dnplus.dev:8443/?herdr=ABCD-2345',
        'http://127.0.0.1:9999/?herdr=ABCD-2345',
        'http://localhost:8787/?herdr=ABCD-2345',
        'https://user:pass@pacafe.dnplus.dev/?herdr=ABCD-2345',
      ]) {
        expect(() => validateVerificationUrl(bad, bad.startsWith('http://') ? loopbackOrigin : httpsOrigin), bad).toThrow('Invalid verification URL');
      }
    });

    it('rejects file:// and custom URI schemes', () => {
      for (const bad of [
        'file:///tmp/pacafe-inert-marker',
        'file:///tmp/pacafe-inert-marker?a=1&echo_marker',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'ms-msdt:/id/PCWDiagnostic',
        'smb://attacker/share/payload.exe',
      ]) {
        expect(() => validateVerificationUrl(bad, loopbackOrigin), bad).toThrow('Invalid verification URL');
      }
    });

    it('rejects URLs containing shell metacharacters, whitespace, or control characters', () => {
      for (const bad of [
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345&calc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345|calc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345^calc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345 calc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345\tcalc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345\ncalc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345\rcalc',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345\u0000',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345;id',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345`id`',
        'https://pacafe.dnplus.dev/?herdr=ABCD-2345"foo',
      ]) {
        expect(() => validateVerificationUrl(bad, httpsOrigin), bad).toThrow('Invalid verification URL');
      }
    });
  });
});

describe('Herdr connect browser launcher', () => {
  const validUrl = 'https://pacafe.dnplus.dev/?herdr=ABCD-2345';

  it('uses rundll32.exe instead of cmd.exe on Windows, open on macOS, and xdg-open on Linux', () => {
    expect(browserLaunchCommand(validUrl, 'win32')).toEqual(['rundll32.exe', ['url.dll,FileProtocolHandler', validUrl]]);
    expect(browserLaunchCommand(validUrl, 'darwin')).toEqual(['open', [validUrl]]);
    expect(browserLaunchCommand(validUrl, 'linux')).toEqual(['xdg-open', [validUrl]]);
  });

  it('passes validated href and shell: false to execFile runner', () => {
    const runner = vi.fn();
    expect(openBrowser(validUrl, { env: {}, platform: 'win32', runner })).toBe(true);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith(
      'rundll32.exe',
      ['url.dll,FileProtocolHandler', validUrl],
      { shell: false },
      expect.any(Function),
    );
  });

  it('is a no-op when PACAFE_NO_BROWSER is set', () => {
    const runner = vi.fn();
    expect(openBrowser(validUrl, { env: { PACAFE_NO_BROWSER: '1' }, platform: 'linux', runner })).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it('rejects unsafe URLs even when openBrowser is called directly', () => {
    const runner = vi.fn();
    expect(() => openBrowser('file:///tmp/pacafe-inert-marker?a=1&echo_marker', { env: {}, platform: 'win32', runner })).toThrow('Invalid browser URL');
    expect(() => openBrowser('https://pacafe.dnplus.dev/?a=1&calc', { env: {}, platform: 'win32', runner })).toThrow('Invalid browser URL');
    expect(runner).not.toHaveBeenCalled();
  });
});
