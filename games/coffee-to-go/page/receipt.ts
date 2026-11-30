import type { Receipt } from '../../kit/receipt.ts';
import { togoCard } from '../card.ts';
import type { Shift } from '../rules.ts';
import { togoHost } from './host.ts';
import { t } from './i18n.ts';

/** Who stands on the season's receipt, and its wash: the game corner's cover. */
const FACES = ['muse', 'claude'], TINT = ['#c98b5a', '#3b2418'] as const;

/** A season as the receipt every game shares: what the closing card counts, in the player's language. */
export function togoReceipt(shift: Shift, best: number, record: boolean): Receipt {
  const { book } = shift, locale = togoHost().locale();
  // A guest who walked away is in the log too, with no cup.
  const handed = book.log.filter(served => served.cup);
  return {
    game: togoCard.id, title: `☕ ${togoCard.title[locale]}`, label: togoCard.score.label[locale], headline: t('{coins} coins', { coins: book.till.toLocaleString(locale) }),
    ...(record ? { badge: t('New best!') } : {}),
    rows: [
      [t('Days that made the goal'), t('{made} of {days}', { made: book.met, days: shift.day })],
      [t('Cups handed out'), String(handed.length)],
      [t('Perfect cups'), String(handed.filter(served => served.verdict.stars === 3).length)],
      [t('Best season'), best.toLocaleString(locale)],
    ],
    faces: FACES, tint: TINT,
  };
}
