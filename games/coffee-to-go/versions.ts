// Every Coffee To Go rules version a game can still be played again under. A new version: copy rules.ts and log.ts to
// v<old>/ with the FROZEN header, add it here, then change the live files and raise TOGO_VERSION.
import { z } from 'zod';
import type { PlaySpec, RulesVersion } from '../kit/play.ts';
import * as live from './log.ts';
import { TOGO_VERSION } from './rules.ts';
import * as v3 from './v3/log.ts';
import { TOGO_VERSION as V3 } from './v3/rules.ts';
import * as v4 from './v4/log.ts';
import { TOGO_VERSION as V4 } from './v4/rules.ts';
import * as v5 from './v5/log.ts';
import { TOGO_VERSION as V5 } from './v5/rules.ts';
import type { UpgradeId } from './shop.ts';

/** A whole game as the page wrote it down: its moves, in the log's letters. */
export type TogoAnswer = { log: string };
/** What the cafe keeps of a game played again besides its score, the takings of the whole season. */
export type TogoDetail = { done: boolean; days: number; cups: number; perfect: number; walked: number; owned: readonly UpgradeId[] };

/** The most a season's takings can count for on a board. */
export const TOGO_SCORE_MAX = 10_000_000;

/** What a version's log module gives: the longest log, a reader for it, and the season it plays out to. */
type LogOf<M> = {
  TOGO_LOG_MAX: number;
  decodeMoves(code: string): M[] | null;
  replayTogo(seed: number, moves: readonly M[]): { shift: { stage: string; day: number; book: { till: number; log: readonly { cup: unknown; verdict: { stars: number } }[]; owned: readonly UpgradeId[] } }; seconds: number };
};

function version<M>(log: LogOf<M>): RulesVersion<TogoAnswer, TogoDetail> {
  return {
    inputs: z.object({ log: z.string().max(log.TOGO_LOG_MAX).refine(code => log.decodeMoves(code) !== null, 'log is not one these rules wrote') }),
    replay(seed, _cast, { log: code }) {
      const { shift, seconds } = log.replayTogo(seed, log.decodeMoves(code) ?? []), { book } = shift, done = shift.stage === 'done';
      return {
        // A game that has not ended has no score yet: the season is only over when a day after the fifth misses its goal.
        score: done ? Math.min(book.till, TOGO_SCORE_MAX) : 0,
        seconds,
        detail: { done, days: shift.day, cups: book.log.length, perfect: book.log.filter(cup => cup.verdict.stars === 3).length, walked: book.log.filter(cup => !cup.cup).length, owned: book.owned },
      };
    },
  };
}

/** The file of each version's rules, under games/. */
const togoRuleFiles = { [V3]: 'coffee-to-go/v3/rules.ts', [V4]: 'coffee-to-go/v4/rules.ts', [V5]: 'coffee-to-go/v5/rules.ts', [TOGO_VERSION]: 'coffee-to-go/rules.ts' } as const;

export const togoVersions: Readonly<Record<number, RulesVersion<TogoAnswer, TogoDetail>>> = { [V3]: version(v3), [V4]: version(v4), [V5]: version(v5), [TOGO_VERSION]: version(live) };

/**
 * How the cafe plays a season handed in again, through `rescore`. It is not the card's `play`: that says a resident can
 * play the game as code, and Coffee To Go has no sample bot or tools for that yet. No looks take part; the street is the seed alone.
 */
export const togoPlay: PlaySpec<TogoAnswer, TogoDetail> = { versions: togoVersions, rules: togoRuleFiles, cast: { max: 0, values: [] } };
