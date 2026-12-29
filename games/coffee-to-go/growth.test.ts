import { describe, expect, it } from 'vitest';
import { locales } from '../../locales.ts';
import { rescore } from '../kit/play.ts';
import type { Order } from './drinks.ts';
import { decodeMoves, replayTogo } from './log.ts';
import { fillOf, machineJob, ordersAtBench, planDay, purseOf, startTogo, stepTogo, togoTuning as T, TOGO_VERSION, type Move, type Shift } from './rules.ts';
import { recordedSeason } from './season.ts';
import { expansionIds, nextExpansion, stageOf, upgrades, type UpgradeId } from './shop.ts';
import { togoPlay } from './versions.ts';

const run = (start: Shift, ...moves: Move[]) => moves.reduce(stepTogo, start);
const serving = (shift: Shift) => {
  if (shift.stage !== 'serving') throw new Error(shift.stage);
  return shift;
};
const coffee: Order = { drink: 'americano', temp: 'hot', shots: 2, pumps: 0 };
const latte: Order = { drink: 'caramel-latte', temp: 'iced', shots: 1, pumps: 2 };
const drip: Order = { drink: 'pour-over', temp: 'hot', shots: 0, pumps: 0 };
const hot = { action: 'cup', temp: 'hot' } as const;
const iced = { action: 'cup', temp: 'iced' } as const;
const brew = { action: 'brew' } as const;
const help = { action: 'delegate' } as const;
const lid = { action: 'lid' } as const;
const hand = { action: 'hand' } as const;
const tick = (steps: number): Move => ({ action: 'tick', steps });
const watch = (start: Shift, ...inputs: Move[]) => serving(run(start, ...inputs));

function windowFor(orders: Order[], owned: readonly UpgradeId[] = expansionIds, cash = 200) {
  const live = watch(startTogo(7), { action: 'open' }, tick(45));
  return { ...live, book: { ...live.book, owned, tools: 4 }, plan: [{ ...live.plan[0], orders, cash }, ...live.plan.slice(1)] };
}

describe('growing the takeaway window', () => {
  it('opens with hand service and charges once per investment in order, leaving takings intact', () => {
    const opening = windowFor([coffee], []);
    expect(run(opening, help)).toBe(opening);
    const cup = watch(opening, hot);
    expect(run(cup, brew)).toBe(cup);
    const close = { stage: 'closing', day: 1, book: { ...opening.book, till: 620 }, goal: 200, sales: 620, won: null } as const;
    expect(run(close, { action: 'buy', upgrade: 'cashier' })).toBe(close);
    const bar = run(close, { action: 'buy', upgrade: 'brewer' });
    expect(run(bar, { action: 'buy', upgrade: 'brewer' })).toBe(bar);
    expect(nextExpansion(bar.book.owned)).toBe('cashier');
    const paid = run(bar, { action: 'buy', upgrade: 'cashier' });
    expect(purseOf(paid.book)).toBe(0);
    expect(paid.book.till).toBe(620);
    expect(stageOf(paid.book.owned)).toBe('cashier');
    expect(run(paid, { action: 'buy', upgrade: 'twin' })).toBe(paid);
    const last = { ...close, day: 5, sales: 10 };
    expect(run(last, { action: 'buy', upgrade: 'brewer' })).toBe(last);
    expect(stageOf(startTogo(7).book.owned)).toBeUndefined();
  });

  it('keeps the same price, stars and tip for a hand-made or metered cash order', () => {
    const manual = watch(windowFor([coffee], [], 100), hot, { action: 'shot' }, { action: 'shot' },
      { action: 'pour', liquid: 'water', amount: 73 }, { action: 'rest' }, lid, hand,
      ...[10, 10, 10, 10, 5].map((value): Move => ({ action: 'coin', value })), { action: 'change' });
    const staffed = watch(windowFor([coffee], expansionIds, 100), hot, brew, lid, hand);
    expect(staffed.book.till).toBe(83);
    expect(staffed.book.till).toBe(manual.book.till);
    expect(staffed.book.log[0].verdict).toEqual(manual.book.log[0].verdict);
    expect(staffed.book.log[0].cashier).toBe(true);
    expect(staffed.stock).toEqual(manual.stock);
    expect(staffed.paying).toBeNull();
    expect(run(staffed, hand, { action: 'take' })).toBe(staffed);
  });

  it('takes only the base ingredients and leaves syrup, art and lids to the player', () => {
    const live = watch(windowFor([{ ...latte, temp: 'hot' }]), hot, brew);
    expect(fillOf(live.cup!)).toBe(T.line);
    expect(live.stock).toEqual({ beans: T.beans - 1, milk: T.milk - 79 });
    expect(live.cup).toMatchObject({ machine: 'brewer', pumps: { caramel: 0 }, lid: false, art: null });
    expect(run(live, brew)).toBe(live);
    const rushed = watch(live, hand);
    expect(rushed.book.log[0].verdict.misses).toEqual(['pumps', 'lid']);
    const sweet = watch(live, { action: 'pump', syrup: 'caramel' }, { action: 'pump', syrup: 'caramel' }, { action: 'art', quality: 2 }, lid, hand);
    expect(sweet.book.log[0].verdict).toMatchObject({ stars: 3, art: true });
  });

  it('leaves wrong cups, hand-pours, modified cups and depleted stock alone', () => {
    for (const live of [watch(windowFor([coffee]), iced), watch(windowFor([drip]), hot), watch(windowFor([coffee]), hot, { action: 'shot' }), watch(windowFor([coffee]), hot, { action: 'pump', syrup: 'sugar' })]) {
      expect(run(live, brew)).toBe(live);
    }
    const ready = watch(windowFor([latte]), iced);
    const low = { ...ready, stock: { beans: 1, milk: 78 } };
    expect(machineJob(low)?.blocked).toBe('milk');
    expect(run(low, brew)).toBe(low);
    const empty = { ...ready, stock: { beans: 0, milk: 80 } };
    expect(machineJob(empty)?.blocked).toBe('beans');
    expect(run(empty, brew)).toBe(empty);
    expect(watch(low, tick(T.fetch + 1), brew).cup?.machine).toBe('brewer');
  });

  it.each([0, 55, 100])('takes cards, exact cash and change when free and leaves a busy till manual (%i)', cash => {
    const live = windowFor([coffee], expansionIds, cash);
    const paid = watch(live, hot, brew, lid, hand);
    expect(paid.book.till).toBe(83);
    for (const doing of ['fetching', 'napping'] as const) {
      const busy = { ...live, crew: [{ ...live.crew[0], doing, left: 30 }, live.crew[1]] };
      const till = watch(busy, hot, brew, lid, hand);
      expect(till.book.till).toBe(0);
      expect(till.paying?.cash).toBe(cash);
      expect(watch(till, tick(35)).paying).toBe(till.paying);
    }
    const unpaid = watch(live, hot, { action: 'pour', liquid: 'milk', amount: 85 }, lid, hand);
    expect(unpaid.book.till).toBe(0);
    expect(unpaid.book.log[0].cashier).toBeUndefined();
  });

  it('runs two bars in parallel, reserving stock once and releasing a complete tray only once', () => {
    const live = windowFor([coffee, latte]);
    expect(machineJob(live)?.action).toBe('delegate');
    const pending = watch(live, help);
    expect(pending.stock).toEqual({ beans: T.beans - 1, milk: T.milk - 79 });
    expect(ordersAtBench(pending)).toEqual([coffee]);
    expect(run(pending, help)).toBe(pending);
    const front = watch(pending, hot, brew, lid, tick(T.secondBarSteps - 1));
    expect(run(front, hand)).toBe(front);
    const both = watch(front, tick(1));
    expect(both.secondBar).toBeNull();
    expect(both.trays[0][0]).toMatchObject({ order: latte, cup: { lid: true, pumps: { caramel: 2 }, machine: 'twin' } });
    const served = watch(both, hand);
    expect(served.stock).toEqual({ beans: T.beans - 3, milk: T.milk - 79 });
    expect(served.book.log.map(row => row.verdict.stars)).toEqual([3, 3]);
    expect(served.book.log.filter(row => row.cashier)).toHaveLength(1);
    expect(served.book.till).toBe(199);
    expect(run(served, hand, help)).toBe(served);
  });

  it('keeps a third cup on the main bar and never delegates a pour-over', () => {
    const live = windowFor([coffee, drip, latte]);
    const pending = watch(live, help, hot, brew, lid, hand);
    expect(ordersAtBench(pending)).toEqual([drip]);
    const ready = watch(pending, tick(T.secondBarSteps));
    expect(ready.trays[0]).toHaveLength(2);
    expect(ordersAtBench(ready)).toEqual([drip]);
    expect(machineJob(windowFor([coffee, drip]))).toBeNull();
    expect(machineJob(ready)).toBeNull();
    const same = watch(windowFor([coffee, { ...coffee }]), help, tick(T.secondBarSteps), hot, brew, lid, hand);
    expect(same.book.log.filter(row => row.paid > 0)).toHaveLength(2);
  });

  it('drops a departing guest’s job, keeps the next order clean, and leaves the ingredients spent', () => {
    const pending = watch(windowFor([coffee, latte]), help);
    const lost = watch(pending, { action: 'bonk' });
    expect(lost.secondBar).toBeNull();
    expect(lost.stock).toEqual(pending.stock);
    expect(lost.book.till).toBe(0);
    expect(watch(lost, tick(150)).trays).toEqual({});
    const late = watch({ ...pending, line: [{ ...pending.line[0], waited: 5000 }] }, tick(1));
    expect(late.secondBar).toBeNull();
    expect(late.book.log.every(row => !row.cup && !row.paid)).toBe(true);
  });

  it('can be declined or unavailable, and starts on a twin order after expansion', () => {
    expect(planDay(42, 4, 3, true)[0].orders).toHaveLength(2);
    expect(planDay(42, 4, 3)[0].orders).toHaveLength(1);
    const live = windowFor([coffee, latte]);
    const asleep = { ...live, crew: [live.crew[0], { ...live.crew[1], doing: 'napping' as const, left: 30 }] };
    expect(machineJob(asleep)?.blocked).toBe('busy');
    expect(run(asleep, help)).toBe(asleep);
    expect(watch(asleep, { action: 'nudge', who: 1 }, help).secondBar).toBeTruthy();
    const manual = watch(live, hot, brew, lid, hand);
    expect(manual.secondBar).toBeNull();
    expect(ordersAtBench(manual)).toEqual([latte]);
    const low = { ...live, stock: { ...live.stock, milk: 50 } };
    expect(run(low, help)).toBe(low);
    const noTwin = windowFor([coffee, latte], ['brewer', 'cashier']);
    expect(run(noTwin, help)).toBe(noTwin);
  });

  it('adds two rush guests without extending the first wait for the parallel latte', () => {
    for (const day of [4, 5, 6]) {
      const original = planDay(42, day, 3), twin = planDay(42, day, 3, true);
      expect(twin).toHaveLength(original.length + 2);
      expect(twin.filter(guest => guest.rush)).toHaveLength(original.filter(guest => guest.rush).length + 2);
      expect(twin[0].orders[0]).toEqual(original[0].orders[0]);
      expect(twin[0].orders[1].drink).toBe('latte');
      expect(twin[1].at).toBe(original[1].at);
      expect(twin.map(guest => guest.at)).toEqual([...new Set(twin.map(guest => guest.at))].sort((a, b) => a - b));
    }
  });

  it('names the equipment and shop stages in each language', () => {
    for (const id of expansionIds) for (const language of locales) {
      for (const text of [upgrades[id].stage, upgrades[id].name, upgrades[id].does]) expect(text[language].trim()).not.toBe('');
    }
  });

  it('replays the same orders, upgrades, stock and payments through a full season', () => {
    const { shift, log } = recordedSeason(7, 5);
    expect(shift.stage).toBe('done');
    expect(shift.book.owned.slice(0, 3)).toEqual(expansionIds);
    expect(shift.book.log.some(row => row.cup?.machine === 'twin')).toBe(true);
    expect(shift.book.log.some(row => row.cashier)).toBe(true);
    expect(replayTogo(7, decodeMoves(log)!).shift).toEqual(shift);
    expect(rescore(togoPlay, TOGO_VERSION, 7, [], { log })).toMatchObject({ ok: true, result: { score: shift.book.till, detail: { done: true, days: 6 } } });
    for (const version of [3, 4, 5]) {
      for (const code of ['u4', 'u5', 'u6', 'j', 'f']) expect(rescore(togoPlay, version, 7, [], { log: code })).toMatchObject({ ok: false, reason: 'inputs' });
    }
  });

  it('still scores a v5 receipt recorded before expansion', () => {
    const log = 'ot41c0sw6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w1rlht3yt94c0sp0p0w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w6t1w1rlht3k10k10k10k10k5et124c0sp0p0p0m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m1ra2lht3k100k10k10k10k5et114c0ssp0m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m6t1m1ra2lht3k10k10k10k5eu0not600t600t405not600t600t255not600t600t600t255not600t600t600t323n';
    expect(rescore(togoPlay, 5, 7, [], { log })).toMatchObject({ ok: true, result: { score: 400, detail: { done: true, days: 5, perfect: 4, owned: ['awning'] } } });
  });
});
