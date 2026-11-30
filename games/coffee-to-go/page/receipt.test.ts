import { beforeEach, describe, expect, it } from 'vitest';
import { recordedSeason } from '../season.ts';
import { installTogoHost } from './host.ts';
import { togoReceipt } from './receipt.ts';

describe('Coffee To Go season receipt', () => {
  beforeEach(() => installTogoHost({ locale: () => 'en' }));

  it('counts the cups that went out of the window, not the guests who walked away', () => {
    const { shift } = recordedSeason(646, 5), log = shift.book.log;
    const handed = log.filter(served => served.cup), walked = log.length - handed.length;
    expect(walked).toBeGreaterThan(0);
    expect(togoReceipt(shift, shift.book.till, true)).toEqual({
      game: 'coffee-to-go', title: '☕ Coffee To Go', label: 'Season takings', headline: `${shift.book.till.toLocaleString('en')} coins`, badge: 'New best!',
      rows: [
        ['Days that made the goal', `${shift.book.met} of ${shift.day}`],
        ['Cups handed out', String(handed.length)],
        ['Perfect cups', String(handed.filter(served => served.verdict.stars === 3).length)],
        ['Best season', shift.book.till.toLocaleString('en')],
      ],
      faces: ['muse', 'claude'], tint: ['#c98b5a', '#3b2418'],
    });
  });

  it('has no ribbon when the season is not a new best, and speaks the page\'s language', () => {
    installTogoHost({ locale: () => 'zh-TW' });
    const { shift } = recordedSeason(7, 2), receipt = togoReceipt(shift, 99_999, false);
    expect(receipt.badge).toBeUndefined();
    expect([receipt.title, receipt.label, receipt.rows[3]]).toEqual(['☕ 外帶咖啡店', '一季營收', ['最佳一季', '99,999']]);
  });
});
