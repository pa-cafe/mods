import { describe, expect, it } from 'vitest';
import { locales } from '../../../locales.ts';
import { installTogoHost } from './host.ts';
import { t, translate } from './i18n.ts';
import { togoMessages } from './messages.ts';

describe('Coffee To Go lines', () => {
  it('says every line in all five languages, with the same placeholders in each', () => {
    const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    for (const row of togoMessages) {
      expect(row.length).toBe(5);
      for (const text of row) { expect(text.trim().length).toBeGreaterThan(0); expect(marks(text)).toBe(marks(row[0])); }
    }
    expect(new Set(togoMessages.map(row => row[0])).size).toBe(togoMessages.length);
  });

  it('speaks the language of the page that carries it, and fills in the numbers', () => {
    expect(locales.map(locale => translate(locale, '{coins} coins', { coins: 120 }))).toEqual(['120 元', '120 元', '120コイン', '120원', '120 coins']);
    expect(t('Hand it over')).toBe('Hand it over');
    installTogoHost({ locale: () => 'zh-TW' });
    expect(t('Hand it over')).toBe('遞出去');
    installTogoHost({ locale: () => 'en' });
  });
});
