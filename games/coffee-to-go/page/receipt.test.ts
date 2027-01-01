import { beforeEach, describe, expect, it } from 'vitest';
import { recordedSeason } from '../season.ts';
import { installTogoHost } from './host.ts';
import { togoClosingCard, togoReceipt } from './receipt.ts';

describe('Coffee To Go season receipt', () => {
  beforeEach(() => installTogoHost({ locale: () => 'en' }));

  it('shows the total once for a record or a tie and compares a lower total with the previous best', () => {
    const { shift } = recordedSeason(646, 5);
    const { till, spent } = shift.book;
    const card = togoClosingCard(shift, till, true);
    expect(card.flash).toBe('New best!');
    expect(card.notes).toEqual([]);
    expect(card.rows).toContainEqual(['Total', till + ' coins']);
    expect(card.rows).toContainEqual(['Shop costs', spent + ' coins']);
    const tied = togoClosingCard(shift, till, false);
    expect(tied.flash).toBeUndefined();
    expect(tied.notes).toEqual([]);
    expect(togoClosingCard(shift, till + 1, false).notes).toEqual(['Best total ' + (till + 1)]);
  });

  it('keeps the original label for a hand-made season and counts only finished work by station', () => {
    const manual = recordedSeason(7, 0).shift;
    expect(togoReceipt(manual, 0, false).label).toBe('Season takings');
    const { shift } = recordedSeason(7, 5);
    const served = shift.book.log;
    const card = togoClosingCard(shift, 0, false);
    expect(card.growth).toEqual({
      level: 3,
      name: 'Twin-bar café',
      detail: [
        `Auto brewed ×${served.filter(row => row.cup?.machine === 'brewer').length}`,
        `Staff checkout ×${served.filter(row => row.cashier).length}`,
        `Second bar ×${served.filter(row => row.cup?.machine === 'twin').length}`,
      ].join(' · '),
    });
  });

  it('counts the cups that went out of the window, not the guests who walked away', () => {
    const { shift } = recordedSeason(646, 5), log = shift.book.log;
    const handed = log.filter(served => served.cup), walked = log.length - handed.length;
    expect(walked).toBeGreaterThan(0);
    expect(togoReceipt(shift, shift.book.till, true)).toEqual({
      game: 'coffee-to-go', title: '☕ Coffee To Go', label: 'Twin-bar café · Season takings', headline: `${shift.book.till.toLocaleString('en')} coins`, badge: 'New best!',
      rows: [
        ['Days on target', `${shift.book.met} of ${shift.day}`],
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
    expect([receipt.title, receipt.label, receipt.rows[3]]).toEqual(['☕ 外帶咖啡店', '夥伴小店 · 一季營收', ['最佳一季', '99,999']]);
  });
});
