import type { Receipt } from '../../kit/receipt.ts';
import { togoCard } from '../card.ts';
import type { Shift } from '../rules.ts';
import { togoHost } from './host.ts';
import { t } from './i18n.ts';
import type { Card } from './ui.ts';

function daysOnTarget(shift: Shift): [string, string] {
  return [t('Days on target'), t('{made} of {days}', { made: shift.book.met, days: shift.day })];
}

export function togoClosingCard(shift: Shift, best: number, record: boolean): Card {
  const { book } = shift;
  const rows: [string, string][] = [
    [t('Days open'), String(shift.day)],
    daysOnTarget(shift),
    [t('Total'), t('{coins} coins', { coins: book.till })],
  ];
  if (book.spent) rows.push([t('Shop costs'), t('{coins} coins', { coins: book.spent })]);
  return {
    title: t('The window is shut'), glyph: '☕', rows,
    ...(record ? { flash: t('New best!') } : {}),
    notes: best > book.till ? [t('Best total {coins}', { coins: best })] : [],
    action: t('Play again'),
  };
}

/** A season as the receipt every game shares: what the closing card counts, in the player's language. */
export function togoReceipt(shift: Shift, best: number, record: boolean): Receipt {
  const { book } = shift, locale = togoHost().locale();
  // A guest who walked away is in the log too, with no cup.
  const handed = book.log.filter(served => served.cup);
  return {
    game: togoCard.id, title: `☕ ${togoCard.title[locale]}`, label: togoCard.score.label[locale], headline: t('{coins} coins', { coins: book.till.toLocaleString(locale) }),
    ...(record ? { badge: t('New best!') } : {}),
    rows: [
      daysOnTarget(shift),
      [t('Cups handed out'), String(handed.length)],
      [t('Perfect cups'), String(handed.filter(served => served.verdict.stars === 3).length)],
      [t('Best season'), best.toLocaleString(locale)],
    ],
    // Who stands on the receipt, and its wash: the game corner's cover.
    faces: togoCard.shelf.cover, tint: togoCard.shelf.tint,
  };
}
