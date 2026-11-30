import { beforeEach, describe, expect, it } from 'vitest';
import { installHopHost } from './host.ts';
import { hopReceipt } from './receipt.ts';

describe('BARISTA HOP!! climb receipt', () => {
  beforeEach(() => installHopHost({ locale: () => 'en' }));

  it('puts the metres climbed on top and what the climb counted underneath', () => {
    expect(hopReceipt({ meters: 1234, hops: 80, rockets: 2, cups: 5 }, 1234, true)).toEqual({
      game: 'barista-hop', title: 'BARISTA HOP!!', label: 'Metres climbed', headline: '1,234 m', badge: 'New record!',
      rows: [['Hops', '80'], ['Rockets', '2'], ['Cups drunk', '5'], ['Best', '1,234 m']],
      faces: ['dots', 'grok-bot'], tint: ['#82a583', '#242037'],
    });
  });

  it('has no ribbon when the climb is not a new best, and speaks the page\'s language', () => {
    installHopHost({ locale: () => 'zh-TW' });
    const receipt = hopReceipt({ meters: 40, hops: 3, rockets: 0, cups: 0 }, 300, false);
    expect(receipt.badge).toBeUndefined();
    expect([receipt.label, receipt.headline, receipt.rows[3]]).toEqual(['爬升高度（公尺）', '40 公尺', ['最高紀錄', '300 公尺']]);
  });
});
