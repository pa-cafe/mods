import { describe, expect, it } from 'vitest';
import { playInput, rescore } from '../kit/play.ts';
import { blastCard } from './card.ts';
import { BLAST_VERSION } from './rules.ts';
import { blastRules, type BlastAnswer } from './versions.ts';

type BotAnswer = BlastAnswer & { why: string };
type BotPlay = (input: ReturnType<typeof playInput>, rules: unknown) => BotAnswer;

async function loadBot(): Promise<BotPlay> {
  const mod = await import(/* @vite-ignore */ new URL('./examples/bot.js', import.meta.url).href) as { play: BotPlay };
  return mod.play;
}

describe('BARISTA BLAST!! sample bot lookahead cache', () => {
  const cast = blastCard.play.cast.values.slice(0, blastCard.play.cast.max);

  it('reduces blastAhead calls to near street transitions across seeds', async () => {
    const play = await loadBot();
    const rules = blastRules[BLAST_VERSION];

    for (const seed of [1, 2, 3, 4]) {
      let aheadCalls = 0;
      let steps = 0;
      let stateChanges = 0;
      let prevNext = -1;
      let prevHits = -1;
      let prevBoost = false;

      const wrapped = {
        ...rules,
        blastAhead(...args: Parameters<typeof rules.blastAhead>) {
          aheadCalls++;
          return rules.blastAhead(...args);
        },
        stepBlast(run: Parameters<typeof rules.stepBlast>[0], tap: boolean) {
          steps++;
          const hasBoost = Boolean(run.boost);
          if (run.next !== prevNext || run.hits.length !== prevHits || hasBoost !== prevBoost) {
            stateChanges++;
            prevNext = run.next;
            prevHits = run.hits.length;
            prevBoost = hasBoost;
          }
          return rules.stepBlast(run, tap);
        },
      };

      const input = playInput(blastCard.id, BLAST_VERSION, seed, cast);
      const answer = play(input, wrapped);
      const scored = rescore(blastCard.play, BLAST_VERSION, seed, cast, answer);

      expect(scored.ok, scored.ok ? '' : scored.message).toBe(true);
      // Uncached bot called blastAhead on ~51.8% of steps; cached stays near ~5% (close to street transitions).
      expect(aheadCalls).toBeGreaterThan(0);
      expect(aheadCalls).toBeLessThan(steps * 0.1);
      expect(aheadCalls).toBeLessThan(stateChanges * 2);
    }
  });

  it('produces deterministic, leak-free plans and scores across rules versions v7 through v11', async () => {
    const play = await loadBot();
    const versions = [7, 8, 9, 10, 11] as const;

    for (const version of versions) {
      const rules = blastRules[version];
      let aheadCalls = 0;
      let steps = 0;
      const wrapped = {
        ...rules,
        blastAhead(...args: Parameters<typeof rules.blastAhead>) {
          aheadCalls++;
          return (rules.blastAhead as (...a: unknown[]) => unknown)(...args);
        },
        stepBlast(...args: Parameters<typeof rules.stepBlast>) {
          steps++;
          return (rules.stepBlast as (...a: unknown[]) => unknown)(...args);
        },
      };

      const input = playInput(blastCard.id, version, 7, cast);
      const first = play(input, wrapped);
      const second = play(input, rules);

      expect(second).toEqual(first);
      expect(aheadCalls).toBeLessThan(steps * 0.1);

      const once = rescore(blastCard.play, version, 7, cast, first);
      const twice = rescore(blastCard.play, version, 7, cast, second);
      expect(once.ok, once.ok ? '' : once.message).toBe(true);
      expect(twice).toEqual(once);
    }
  });
});
