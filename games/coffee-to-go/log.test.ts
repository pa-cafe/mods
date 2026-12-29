import { describe, expect, it } from 'vitest';
import { rescore } from '../kit/play.ts';
import { togoPlay } from './versions.ts';
import { liquidIds, syrupIds } from './drinks.ts';
import { decodeMoves, encodeMoves, replayTogo, tape, TOGO_LOG_MAX } from './log.ts';
import { startTogo, stepTogo, TOGO_VERSION, togoTuning as T, type Move } from './rules.ts';
import { season } from './season.ts';
import { upgradeIds } from './shop.ts';

const every: Move[] = [
  { action: 'open' }, { action: 'cup', temp: 'hot' }, { action: 'cup', temp: 'iced' }, { action: 'dripper' }, { action: 'shot' },
  ...liquidIds.map((liquid): Move => ({ action: 'pour', liquid, amount: 37 })), { action: 'rest' },
  ...syrupIds.map((syrup): Move => ({ action: 'pump', syrup })), { action: 'art', quality: 0 }, { action: 'art', quality: 2 },
  { action: 'lid' }, { action: 'toss' }, { action: 'hand' },
  ...T.coins.map((value): Move => ({ action: 'coin', value })), { action: 'change' }, { action: 'clear' }, { action: 'take' },
  { action: 'tick', steps: 600 }, ...upgradeIds.map((upgrade): Move => ({ action: 'buy', upgrade })), { action: 'next' }, { action: 'brew' }, { action: 'delegate' }, { action: 'bonk' }, { action: 'nudge', who: 0 }, { action: 'nudge', who: 1 },
];

describe('the log of a game', () => {
  it('reads back every move it writes', () => {
    expect(decodeMoves(encodeMoves(every))).toEqual(every);
    expect(decodeMoves('')).toEqual([]);
  });

  it('turns away anything it did not write', () => {
    for (const code of ['q', 'o1', 't', 'w', 'c2', 'p9', 'u7', 'f1', 'j1', 'a3', 'T1', 't12345', 'o ', '0', 'c0-1']) expect(decodeMoves(code), code).toBeNull();
    expect(decodeMoves('n'.repeat(TOGO_LOG_MAX + 1))).toBeNull();
  });

  it('writes ticks in a row as one, no longer than a tick may be', () => {
    const played = tape();
    for (let i = 0; i < T.tickMax + 5; i++) played.push({ action: 'tick', steps: 1 });
    played.push({ action: 'shot' }); played.push({ action: 'tick', steps: 2 });
    expect(played.moves).toEqual([{ action: 'tick', steps: T.tickMax }, { action: 'tick', steps: 5 }, { action: 'shot' }, { action: 'tick', steps: 2 }]);
    played.clear();
    expect(played.code()).toBe('');
  });

  it('writes pours of the same in a row as one, no more than a cup', () => {
    const played = tape();
    for (const amount of [30, 30, 30, 15]) played.push({ action: 'pour', liquid: 'milk', amount });
    played.push({ action: 'pour', liquid: 'water', amount: 2 }); played.push({ action: 'tick', steps: 1 }); played.push({ action: 'pour', liquid: 'water', amount: 2 });
    expect(played.moves).toEqual([{ action: 'pour', liquid: 'milk', amount: 90 }, { action: 'pour', liquid: 'milk', amount: 15 }, { action: 'pour', liquid: 'water', amount: 2 }, { action: 'tick', steps: 1 }, { action: 'pour', liquid: 'water', amount: 2 }]);
  });
});

describe('a game played again from its log', () => {
  it('ends exactly where the game did, for whole seasons of different seeds', () => {
    for (const [seed, days] of [[7, 5], [646, 6], [123_456, 3]]) {
      const played = tape();
      let live = startTogo(seed);
      const ended = season(seed, days, move => { const next = stepTogo(live, move); if (next !== live) played.push(move); return (live = next); });
      expect(ended.stage).toBe('done');
      const code = played.code(), moves = decodeMoves(code)!;
      expect(code.length).toBeLessThan(TOGO_LOG_MAX);
      const again = replayTogo(seed, moves);
      expect(again.shift).toEqual(ended);
      expect(again.seconds).toBeGreaterThan(0);
      if (ended.stage === 'done') expect(ended.book.till).toBeGreaterThan(0);
    }
  });

  it('plays a spill again as it was, though pours are written as one', () => {
    const played = tape();
    let live = startTogo(3);
    const moves: Move[] = [{ action: 'open' }, { action: 'cup', temp: 'hot' }, ...Array<Move>(40).fill({ action: 'pour', liquid: 'water', amount: 3 }), { action: 'toss' }, { action: 'cup', temp: 'iced' }, { action: 'pour', liquid: 'water', amount: 7 }];
    for (const move of moves) { const next = stepTogo(live, move); if (next !== live) played.push(move); live = next; }
    expect(played.moves.filter(move => move.action === 'pour').length).toBeLessThan(5);
    expect(replayTogo(3, decodeMoves(played.code())!).shift).toEqual(live);
  });

  it('counts a lull at a third of the time', () => {
    const one = replayTogo(1, [{ action: 'open' }, { action: 'tick', steps: 1 }]);
    expect(one.seconds).toBeCloseTo(1 / T.lullRate / T.hz);
  });

  it('is another game from another seed', () => {
    const played = tape();
    let live = startTogo(9);
    season(9, 2, move => { const next = stepTogo(live, move); if (next !== live) played.push(move); return (live = next); });
    expect(replayTogo(10, played.moves).shift).not.toEqual(live);
  });
});

describe('a game handed in to the cafe', () => {
  const played = (seed: number, days: number) => {
    const kept = tape();
    let live = startTogo(seed);
    season(seed, days, move => { const next = stepTogo(live, move); if (next !== live) kept.push(move); return (live = next); });
    return { kept, live };
  };

  it('scores the takings the cafe works out itself, for a season that is over', () => {
    const { kept, live } = played(646, 5), scored = rescore(togoPlay, TOGO_VERSION, 646, [], { log: kept.code() });
    expect(scored.ok && live.stage === 'done').toBe(true);
    if (!scored.ok) return;
    expect(scored.result.score).toBe(live.book.till);
    expect(scored.result.detail).toMatchObject({ done: true, days: live.day, cups: live.book.log.length });
    // The same moves on another street earn what that street pays for them, not what the page said.
    const elsewhere = rescore(togoPlay, TOGO_VERSION, 647, [], { log: kept.code() });
    expect(elsewhere.ok && elsewhere.result.score).not.toBe(live.book.till);
  });

  it('scores nothing for a season still going', () => {
    const kept = tape();
    let live = startTogo(5);
    for (const move of [{ action: 'open' }, { action: 'tick', steps: 40 }] as Move[]) { live = stepTogo(live, move); kept.push(move); }
    const scored = rescore(togoPlay, TOGO_VERSION, 5, [], { log: kept.code() });
    expect(scored.ok && scored.result).toMatchObject({ score: 0, detail: { done: false } });
  });

  it('turns away a log these rules did not write, a cast, and a version it cannot play', () => {
    expect(rescore(togoPlay, TOGO_VERSION, 1, [], { log: 'o?' })).toMatchObject({ ok: false, reason: 'inputs' });
    expect(rescore(togoPlay, TOGO_VERSION, 1, [], { score: 999999 })).toMatchObject({ ok: false, reason: 'inputs' });
    expect(rescore(togoPlay, TOGO_VERSION, 1, ['gpt'], { log: '' })).toMatchObject({ ok: false, reason: 'cast' });
    expect(rescore(togoPlay, TOGO_VERSION + 1, 1, [], { log: '' })).toMatchObject({ ok: false, reason: 'version' });
  });
});
