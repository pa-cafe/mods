import type { Receipt } from '../../kit/receipt.ts';
import { hopCard } from '../card.ts';
import { hopHost } from './host.ts';
import { t } from './i18n.ts';

/** What a finished climb counted, as the run's card shows it. */
export type HopTally = { meters: number; hops: number; rockets: number; cups: number };

/** A climb as the receipt every game shares: the run's card, in the player's language. */
export function hopReceipt(tally: HopTally, best: number, record: boolean): Receipt {
  const locale = hopHost().locale();
  return {
    game: hopCard.id, title: hopCard.title[locale], label: hopCard.score.label[locale], headline: t('{meters} m', { meters: tally.meters.toLocaleString(locale) }),
    ...(record ? { badge: t('New record!') } : {}),
    rows: [
      [t('Hops'), String(tally.hops)],
      [t('Rockets'), String(tally.rockets)],
      [t('Cups drunk'), String(tally.cups)],
      [t('Best'), t('{meters} m', { meters: best.toLocaleString(locale) })],
    ],
    // Who stands on the receipt, and its wash: the game corner's cover.
    faces: hopCard.shelf.cover, tint: hopCard.shelf.tint,
  };
}
