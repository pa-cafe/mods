import { describe, expect, it } from 'vitest';
import { days } from './days.ts';
import { drinkOf, tools, type Order } from './drinks.ts';
import { guests } from './guests.ts';
import { bandOf, closesAt, feverOf, fillOf, heading, judge, madeAs, matchOf, menuOf, napsOf, owed, patienceOf, planDay, purseOf, spilled, startTogo, stepTogo, togoTuning as T, wanting, type Arrival, type Cup, type Move, type Shift } from './rules.ts';
import { upgradeIds, upgrades } from './shop.ts';

const run = (shift: Shift, ...moves: Move[]) => moves.reduce(stepTogo, shift);
const serving = (shift: Shift) => { if (shift.stage !== 'serving') throw new Error(`The shift is ${shift.stage}`); return shift; };
const times = (count: number, move: Move): Move[] => Array.from({ length: count }, () => move);

/** The moves that make `order` exactly as asked. */
function making(order: Order): Move[] {
  const recipe = drinkOf(order.drink);
  const pour: Move[] = recipe.dripper
    ? T.stages.flatMap((line, index) => [{ action: 'pour', liquid: 'water', amount: line - (T.stages[index - 1] ?? 0) }, { action: 'rest' }] as Move[])
    : [{ action: 'pour', liquid: recipe.liquid, amount: T.line - order.shots * T.shot }, { action: 'rest' }];
  return [{ action: 'cup', temp: order.temp }, ...(recipe.dripper ? [{ action: 'dripper' } as Move] : []), ...times(order.shots, { action: 'shot' }), ...times(order.pumps, { action: 'pump', syrup: recipe.syrup }), ...pour, { action: 'lid' }];
}
/** Counts the change out, biggest coin first, or takes the card. */
function settle(shift: Shift): Shift {
  let now = shift;
  for (let guard = 0; guard < 40 && now.stage === 'serving' && now.paying; guard++) {
    const due = owed(now.paying), coin = T.coins.find(value => value <= due);
    now = stepTogo(now, coin ? { action: 'coin', value: coin } : now.paying.given ? { action: 'change' } : { action: 'take' });
  }
  return now;
}
/** Waits for the next guest to stand at the window. */
function await_(shift: Shift): Shift {
  let now = shift;
  for (let guard = 0; guard < 4000 && now.stage === 'serving' && !(now.line[0]?.waited >= 0); guard++) now = stepTogo(now, { action: 'tick', steps: 1 });
  return now;
}
/** Plays the day through with a perfect cup for everyone. */
function perfectDay(opening: Shift): Shift {
  let now = stepTogo(opening, { action: 'open' });
  for (let guard = 0; guard < 40 && now.stage === 'serving'; guard++) {
    now = await_(now);
    if (now.stage !== 'serving') break;
    for (const order of now.plan[now.line[0].index].orders) now = run(now, ...making(order), { action: 'hand' });
    now = settle(now);
  }
  return now;
}
const open = (seed = 7) => serving(stepTogo(startTogo(seed), { action: 'open' }));
const cupOf = (shift: Shift) => serving(shift).cup!;
const bench = (tools_: number, ...moves: Move[]): Cup => {
  const start = startTogo(1);
  return cupOf(run({ stage: 'serving', day: 1, book: { ...start.book, tools: tools_ }, plan: [], goal: 0, clock: 0, arrived: 0, line: [], cup: null, trays: {}, secondBar: null, paying: null, fever: 0, stock: { beans: T.beans, milk: T.milk }, crew: [], naps: [] }, ...moves));
};

describe('who comes to the window', () => {
  it('is the same for the same seed, and not for another', () => {
    expect(planDay(42, 3, 2)).toEqual(planDay(42, 3, 2));
    expect(planDay(42, 3, 2)).not.toEqual(planDay(43, 3, 2));
    expect(planDay(42, 3, 2)).not.toEqual(planDay(42, 4, 2));
  });

  it('asks only for what the kiosk can make, in ways the menu allows', () => {
    for (let seed = 1; seed <= 60; seed++) for (const [index, day] of days.entries()) for (let count = 0; count <= tools.length; count++) {
      const plan = planDay(seed, index + 1, count);
      expect(plan).toHaveLength(day.guests);
      plan.forEach((arrival, at) => {
        for (const order of arrival.orders) {
          const recipe = drinkOf(order.drink);
          expect(menuOf(count)).toContain(order.drink);
          expect(recipe.temps).toContain(order.temp);
          expect(recipe.shots).toContain(order.shots);
          expect(recipe.pumps).toContain(order.pumps);
        }
        const price = arrival.orders.reduce((sum, order) => sum + drinkOf(order.drink).price, 0), note = Math.ceil((price + 1) / 100) * 100;
        expect(arrival.orders.length).toBeGreaterThanOrEqual(1);
        expect(arrival.orders.length).toBeLessThanOrEqual(index + 1 >= 4 ? 3 : index + 1 >= T.multiFrom ? 2 : 1);
        expect([0, price, note, note + 100]).toContain(arrival.cash);
        if (at) { expect(arrival.at).toBeGreaterThanOrEqual(plan[at - 1].at + Math.round(T.gap * (arrival.rush ? T.rushGap : 1)) * T.hz); expect(arrival.guest).not.toBe(plan[at - 1].guest); }
        // The guest after the rush comes only after a quiet spell.
        if (at && plan[at - 1].rush && !arrival.rush) expect(arrival.at).toBeGreaterThanOrEqual(plan[at - 1].at + (Math.round(T.gap * T.rushGap) + T.calm) * T.hz);
        expect(arrival.rush).toBe(index + 1 >= T.rushFrom && at >= Math.floor(day.guests * T.rush[0]) && at < Math.ceil(day.guests * T.rush[1]));
      });
    }
  });

  it('starts the first day with the plainest cup, and later days with the newest thing on the menu', () => {
    expect(planDay(5, 1, 0)[0]).toMatchObject({ orders: [{ drink: 'americano', temp: 'hot', shots: 1, pumps: 0 }], cash: 0 });
    expect(planDay(5, 2, 1)[0].orders[0].drink).toBe('cold-brew');
    expect(planDay(5, 5, 4)[0].orders[0].drink).toBe('mocha');
    expect(planDay(5, 3, 0)[0].orders[0].drink).toBe('latte');
  });
});

describe('the bench', () => {
  it('takes one cup at a time, and nothing goes on the bench without one', () => {
    const shift = open();
    expect(run(shift, { action: 'shot' })).toBe(shift);
    expect(run(shift, { action: 'pour', liquid: 'milk', amount: 10 })).toBe(shift);
    const one = run(shift, { action: 'cup', temp: 'iced' });
    expect(cupOf(one)).toMatchObject({ temp: 'iced', shots: 0, lid: false });
    expect(run(one, { action: 'cup', temp: 'hot' })).toBe(one);
    expect(serving(run(one, { action: 'toss' })).cup).toBeNull();
  });

  it('adds a shot, a pump and a pour, each up to its limit', () => {
    expect(fillOf(bench(0, { action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'shot' }))).toBe(2 * T.shot);
    expect(bench(0, { action: 'cup', temp: 'hot' }, ...times(9, { action: 'shot' })).shots).toBe(T.shots);
    expect(bench(0, { action: 'cup', temp: 'hot' }, ...times(9, { action: 'pump', syrup: 'sugar' })).pumps.sugar).toBe(T.pumps);
    expect(fillOf(bench(0, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 40 }, { action: 'pour', liquid: 'water', amount: 5 }))).toBe(45);
    expect(fillOf(bench(0, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 0 }, { action: 'pour', liquid: 'water', amount: 1.5 }))).toBe(0);
  });

  it('has only the tools it has earned', () => {
    const cup: Move = { action: 'cup', temp: 'iced' };
    expect(fillOf(bench(0, cup, { action: 'pour', liquid: 'brew', amount: 20 }))).toBe(0);
    expect(fillOf(bench(1, cup, { action: 'pour', liquid: 'brew', amount: 20 }))).toBe(20);
    expect(bench(1, cup, { action: 'pump', syrup: 'caramel' }).pumps.caramel).toBe(0);
    expect(bench(2, cup, { action: 'pump', syrup: 'caramel' }).pumps.caramel).toBe(1);
    expect(bench(2, cup, { action: 'dripper' }).dripper).toBe(false);
    expect(bench(3, cup, { action: 'dripper' }).dripper).toBe(true);
    expect(bench(3, cup, { action: 'pump', syrup: 'chocolate' }).pumps.chocolate).toBe(0);
    expect(bench(4, cup, { action: 'pump', syrup: 'chocolate' }).pumps.chocolate).toBe(1);
  });

  it('sets the dripper only on an empty cup, and then takes water alone and no shots', () => {
    const cup: Move = { action: 'cup', temp: 'hot' };
    expect(bench(4, cup, { action: 'shot' }, { action: 'dripper' }).dripper).toBe(false);
    expect(bench(4, cup, { action: 'dripper' }, { action: 'dripper' }).dripper).toBe(false);
    const dripping = bench(4, cup, { action: 'dripper' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 10 }, { action: 'pour', liquid: 'water', amount: 10 });
    expect(dripping).toMatchObject({ shots: 0, poured: { milk: 0, water: 10 } });
  });

  it('closes with a lid, and a spilled cup can only be tossed', () => {
    const lidded = bench(0, { action: 'cup', temp: 'hot' }, { action: 'lid' }, { action: 'shot' }, { action: 'lid' }, { action: 'shot' }, { action: 'pump', syrup: 'sugar' }, { action: 'pour', liquid: 'water', amount: 5 });
    expect(lidded).toMatchObject({ lid: true, shots: 1, pumps: { sugar: 0 } });
    const over = bench(0, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 100 }, { action: 'pour', liquid: 'water', amount: 100 }, { action: 'lid' }, { action: 'shot' });
    expect(spilled(over)).toBe(true);
    expect(fillOf(over)).toBe(T.spillCap);
    expect(over).toMatchObject({ lid: false, shots: 0 });
  });

  it('pours a heart only on hot milk, and once', () => {
    expect(bench(0, { action: 'cup', temp: 'iced' }, { action: 'pour', liquid: 'milk', amount: 50 }, { action: 'art', quality: 2 }).art).toBeNull();
    expect(bench(0, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 50 }, { action: 'art', quality: 2 }).art).toBeNull();
    expect(bench(0, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'milk', amount: 50 }, { action: 'art', quality: 1 }, { action: 'art', quality: 2 }).art).toBe(1);
  });

  it('knows a drink by what went into the cup', () => {
    const made = (...moves: Move[]) => madeAs(bench(4, ...moves));
    expect(made({ action: 'cup', temp: 'hot' })).toBeNull();
    expect(made(...making({ drink: 'americano', temp: 'iced', shots: 2, pumps: 1 }))).toBe('americano');
    expect(made(...making({ drink: 'latte', temp: 'hot', shots: 1, pumps: 0 }))).toBe('latte');
    expect(made(...making({ drink: 'cold-brew', temp: 'iced', shots: 0, pumps: 0 }))).toBe('cold-brew');
    expect(made(...making({ drink: 'caramel-latte', temp: 'hot', shots: 1, pumps: 2 }))).toBe('caramel-latte');
    expect(made(...making({ drink: 'pour-over', temp: 'hot', shots: 0, pumps: 0 }))).toBe('pour-over');
    expect(made(...making({ drink: 'mocha', temp: 'iced', shots: 2, pumps: 1 }))).toBe('mocha');
    expect(made({ action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 80 })).toBeNull();
    expect(made({ action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pour', liquid: 'water', amount: 40 }, { action: 'pour', liquid: 'milk', amount: 40 })).toBeNull();
  });
});

describe('a pour through the dripper', () => {
  const start: Move[] = [{ action: 'cup', temp: 'hot' }, { action: 'dripper' }];
  const pour = (amount: number): Move[] => [{ action: 'pour', liquid: 'water', amount }, { action: 'rest' }];

  it('heads for one band after another as the water rests in each', () => {
    expect(heading(bench(4, ...start))).toBe(0);
    const one = bench(4, ...start, ...pour(T.stages[0]));
    expect(one).toMatchObject({ next: 1, landed: 1 });
    expect(heading(one)).toBe(1);
    const all = bench(4, ...start, ...pour(30), ...pour(28), ...pour(27));
    expect(all).toMatchObject({ next: 3, landed: 2 });
    expect(heading(all)).toBe(2);
  });

  it('does not count a band twice, nor one the water ran past', () => {
    expect(bench(4, ...start, ...pour(26), ...pour(4))).toMatchObject({ next: 1, landed: 1 });
    expect(bench(4, ...start, ...pour(10))).toMatchObject({ next: 0, landed: 0 });
    // Straight to the second band: the first is behind it, and was never rested in.
    expect(bench(4, ...start, ...pour(58))).toMatchObject({ next: 2, landed: 1 });
    expect(bench(4, ...start, ...pour(45))).toMatchObject({ next: 1, landed: 0 });
    expect(bench(4, ...start, ...pour(85))).toMatchObject({ next: 3, landed: 0 });
  });
});

describe('the verdict', () => {
  const order: Order = { drink: 'latte', temp: 'hot', shots: 2, pumps: 1 };
  const cup = (...extra: Move[]) => bench(4, ...making(order).slice(0, -1), ...extra, { action: 'lid' });
  const marks = (made: Cup, asked = order, waited = 0) => judge(asked, made, 20, waited);

  it('gives three stars and half the price for a cup made as asked', () => {
    expect(marks(cup())).toEqual({ misses: [], stars: 3, tip: Math.round(65 * 0.5), art: false, streak: 0 });
  });

  it('takes a star for each thing missed, and never the last', () => {
    expect(marks(cup(), { ...order, temp: 'iced' }).misses).toEqual(['temp']);
    expect(marks(cup(), { ...order, shots: 1 }).misses).toEqual(['shots']);
    expect(marks(cup(), { ...order, pumps: 2 }).misses).toEqual(['pumps']);
    expect(marks(cup({ action: 'pump', syrup: 'caramel' })).misses).toEqual(['flavour']);
    expect(marks(cup({ action: 'pour', liquid: 'milk', amount: 9 })).misses).toEqual(['fill']);
    expect(marks(bench(4, ...making(order).slice(0, -1))).misses).toEqual(['lid']);
    expect(marks(cup(), order, 21).misses).toEqual(['wait']);
    const poor = marks(cup({ action: 'pump', syrup: 'caramel' }, { action: 'pour', liquid: 'milk', amount: 9 }), { ...order, temp: 'iced' }, 30);
    expect(poor).toMatchObject({ misses: ['temp', 'flavour', 'fill', 'wait'], stars: 1, tip: Math.round(65 * 0.05) });
  });

  it('gives nothing for another drink', () => {
    expect(marks(cup(), { ...order, drink: 'americano' })).toEqual({ misses: ['drink'], stars: 0, tip: 0, art: false, streak: 0 });
    expect(marks(bench(4, { action: 'cup', temp: 'hot' }, { action: 'dripper' }, { action: 'pour', liquid: 'water', amount: 85 }, { action: 'lid' }), { ...order, drink: 'americano' }).stars).toBe(0);
  });

  it('marks a pour-over that did not rest in every band', () => {
    const asked: Order = { drink: 'pour-over', temp: 'hot', shots: 0, pumps: 0 };
    expect(marks(bench(4, ...making(asked)), asked).misses).toEqual([]);
    expect(marks(bench(4, { action: 'cup', temp: 'hot' }, { action: 'dripper' }, { action: 'pour', liquid: 'water', amount: 85 }, { action: 'rest' }, { action: 'lid' }), asked).misses).toEqual(['brew']);
  });

  it('tips more for a heart on a hot cup, and for perfect cups in a row', () => {
    expect(marks(cup({ action: 'art', quality: 2 }))).toMatchObject({ art: true, tip: Math.round(65 * 0.5) + T.artTip });
    expect(marks(cup({ action: 'art', quality: 1 }))).toMatchObject({ art: false, tip: Math.round(65 * 0.5) });
    expect(judge(order, cup(), 20, 0, 3)).toMatchObject({ streak: 3 * T.streakTip, tip: Math.round(65 * 0.5) + 3 * T.streakTip });
    expect(judge(order, cup(), 20, 0, 99).streak).toBe(T.streakMax * T.streakTip);
    expect(judge(order, cup(), 20, 30, 3).streak).toBe(0);
  });
});

describe('a shift', () => {
  it('opens on a plan and a goal a little over the price of everything on it', () => {
    const start = startTogo(11);
    if (start.stage !== 'opening') throw new Error('not opening');
    const prices = start.plan.reduce((sum, arrival) => sum + arrival.orders.reduce((cups, order) => cups + drinkOf(order.drink).price, 0), 0);
    expect(start.plan).toEqual(planDay(11, 1, 0));
    expect(start.goal).toBeGreaterThan(prices);
    expect(start.goal).toBeLessThanOrEqual(prices * 1.2);
    expect(start.goal % 5).toBe(0);
  });

  it('brings the first guest up the street, and hands them nothing before they are at the window', () => {
    const made = run(open(), ...making({ drink: 'americano', temp: 'hot', shots: 1, pumps: 0 }));
    expect(run(made, { action: 'hand' })).toBe(made);
    const walking = serving(run(made, { action: 'tick', steps: 3 * T.hz }));
    expect(walking.line).toEqual([{ index: 0, waited: -T.walk + 1, bonked: false }]);
    expect(run(walking, { action: 'hand' })).toBe(walking);
    const there = serving(run(walking, { action: 'tick', steps: T.walk }));
    expect(serving(run(there, { action: 'hand' })).paying).toMatchObject({ cash: 0, given: 0, served: [{ verdict: { stars: 3 }, paid: 55 + 28 }] });
  });

  it('takes a card with one press, and the guest goes', () => {
    const paying = run(await_(open()), ...making({ drink: 'americano', temp: 'hot', shots: 1, pumps: 0 }), { action: 'hand' });
    expect(serving(paying).cup).toBeNull();
    expect(run(paying, { action: 'cup', temp: 'hot' })).toBe(paying);
    expect(run(paying, { action: 'coin', value: 5 })).toBe(paying);
    const done = serving(run(paying, { action: 'take' }));
    expect(done).toMatchObject({ paying: null, line: [], book: { till: 83, streak: 1 } });
    expect(done.book.log).toHaveLength(1);
  });

  it('counts change out in coins, and checks it only when it is handed over', () => {
    const start = open(), arrival = { ...start.plan[0], cash: 100 };
    const paying = serving(run(await_({ ...start, plan: [arrival, ...start.plan.slice(1)] }), ...making(arrival.orders[0]), { action: 'hand' }));
    expect(owed(paying.paying!)).toBe(45);
    expect(run(paying, { action: 'take' })).toBe(paying);
    expect(run(paying, { action: 'change' })).toBe(paying);
    expect(run(paying, { action: 'coin', value: 7 })).toBe(paying);
    // No more than the cash they handed over can be counted out.
    expect(run(paying, { action: 'coin', value: 100 }, { action: 'coin', value: 5 })).toEqual(run(paying, { action: 'coin', value: 100 }));
    const some = serving(run(paying, ...times(4, { action: 'coin', value: 10 })));
    expect(owed(some.paying!)).toBe(5);
    expect(owed(serving(run(some, { action: 'clear' })).paying!)).toBe(45);
    expect(serving(run(some, { action: 'coin', value: 5 }, { action: 'change' }))).toMatchObject({ paying: null, book: { till: 83, streak: 1 } });
  });

  it('hears about change that comes short, and loses change counted out past what was owed', () => {
    const start = open(), arrival = { ...start.plan[0], cash: 100 };
    const paying = serving(run(await_({ ...start, plan: [arrival, ...start.plan.slice(1)] }), ...making(arrival.orders[0]), { action: 'hand' }));
    const short = serving(run(paying, ...times(4, { action: 'coin', value: 10 }), { action: 'change' }));
    expect(short.paying).toMatchObject({ given: 40, short: true });
    expect(short.book.streak).toBe(0);
    expect(serving(run(short, { action: 'coin', value: 5 }, { action: 'change' }))).toMatchObject({ paying: null, book: { till: 83, streak: 0 } });
    const over = serving(run(paying, ...times(5, { action: 'coin', value: 10 }), { action: 'change' }));
    expect(over).toMatchObject({ paying: null, book: { till: 78, streak: 0 } });
    expect(over.book.log[0].paid).toBe(78);
  });

  it('takes no money for a cup nobody asked for, and breaks the run of perfect cups', () => {
    const start = await_(open());
    const wrong = serving(run({ ...start, book: { ...start.book, streak: 4 } }, { action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'milk', amount: 85 }, { action: 'lid' }, { action: 'hand' }));
    expect(wrong).toMatchObject({ paying: null, cup: null, line: [], book: { till: 0, streak: 0 } });
    expect(wrong.book.log[0]).toMatchObject({ paid: 0, verdict: { stars: 0, misses: ['drink'] } });
  });

  it('holds the guest who is paying, while the street goes on', () => {
    const paying = serving(run(await_(open()), ...making({ drink: 'americano', temp: 'hot', shots: 1, pumps: 0 }), { action: 'hand' }));
    const later = serving(run(paying, { action: 'tick', steps: 300 }));
    expect(later.paying).not.toBeNull();
    expect(later.line[0]).toEqual(paying.line[0]);
    expect(later.line.length).toBeGreaterThan(1);
    expect(later.book.log).toHaveLength(0);
  });

  it('loses a guest who waits twice their patience', () => {
    const there = await_(open()), patience = guests[there.stage === 'serving' ? there.plan[0].guest : 'claude'].patience;
    const nearly = serving(run(there, ...times(patience * T.leave, { action: 'tick', steps: T.hz })));
    expect(nearly.book.log).toHaveLength(0);
    const gone = serving(run(nearly, { action: 'tick', steps: 1 }));
    expect(gone.book.log[0]).toMatchObject({ cup: null, paid: 0, verdict: { stars: 0, misses: ['wait'] } });
    expect(gone.line.every(guest => guest.index !== 0)).toBe(true);
  });

  it('closes when the last guest has gone, and a day that makes its goal earns a tool', () => {
    const closing = perfectDay(startTogo(3));
    if (closing.stage !== 'closing') throw new Error(`The shift is ${closing.stage}`);
    expect(closing.sales).toBeGreaterThanOrEqual(closing.goal);
    expect(closing.won).toBe('tap');
    const next = stepTogo(closing, { action: 'next' });
    expect(next).toMatchObject({ stage: 'opening', day: 2, book: { tools: 1, met: 1 } });
    if (next.stage === 'opening') expect(next.plan[0].orders[0].drink).toBe('cold-brew');
  });

  it('earns nothing on a day that falls short', () => {
    let now: Shift = stepTogo(startTogo(3), { action: 'open' });
    for (let guard = 0; guard < 400 && now.stage === 'serving'; guard++) now = stepTogo(now, { action: 'tick', steps: 600 });
    expect(now).toMatchObject({ stage: 'closing', sales: 0, won: null });
    expect(stepTogo(now, { action: 'next' })).toMatchObject({ stage: 'opening', day: 2, book: { tools: 0, met: 0 } });
  });

  it('plays five perfect days to the end, with every tool earned on the way', () => {
    for (const seed of [1, 2, 3, 99, 2026]) {
      let now = startTogo(seed);
      for (let day = 1; day <= days.length; day++) {
        expect(now).toMatchObject({ stage: 'opening', day, book: { tools: Math.min(day - 1, tools.length) } });
        const closing = perfectDay(now);
        expect(closing).toMatchObject({ stage: 'closing', day });
        if (closing.stage === 'closing') expect(closing.sales).toBeGreaterThanOrEqual(closing.goal);
        now = stepTogo(closing, { action: 'next' });
      }
      // A kiosk that made the last goal of the season stays open, and each day after asks a little more.
      for (let day = days.length + 1; day <= days.length + 3; day++) {
        expect(now).toMatchObject({ stage: 'opening', day, book: { tools: tools.length, met: day - 1 } });
        const closing = perfectDay(now);
        if (closing.stage === 'closing') expect(closing.sales).toBeGreaterThanOrEqual(closing.goal);
        now = stepTogo(closing, { action: 'next' });
      }
      // The first day after the season that misses its goal is the last.
      let idle = stepTogo(now, { action: 'open' });
      for (let guard = 0; guard < 200 && idle.stage === 'serving'; guard++) idle = stepTogo(idle, { action: 'tick', steps: T.tickMax });
      expect(idle).toMatchObject({ stage: 'closing', sales: 0 });
      const shut = stepTogo(idle, { action: 'next' });
      expect(shut).toMatchObject({ stage: 'done', day: days.length + 4, book: { tools: tools.length, met: days.length + 3 } });
      expect(stepTogo(shut, { action: 'open' })).toBe(shut);
    }
  });

  it('shuts after the season when the last day misses its goal, and never before', () => {
    let now = startTogo(7);
    for (let day = 1; day <= days.length; day++) {
      expect(now).toMatchObject({ stage: 'opening', day });
      let idle = stepTogo(now, { action: 'open' });
      for (let guard = 0; guard < 200 && idle.stage === 'serving'; guard++) idle = stepTogo(idle, { action: 'tick', steps: T.tickMax });
      now = stepTogo(idle, { action: 'next' });
    }
    expect(now).toMatchObject({ stage: 'done', day: days.length, book: { tools: 0, met: 0 } });
  });

  it('falls short of the goal when every cup is poor', () => {
    let now = stepTogo(startTogo(8), { action: 'open' });
    for (let guard = 0; guard < 40 && now.stage === 'serving'; guard++) {
      now = await_(now);
      if (now.stage !== 'serving') break;
      for (const order of now.plan[now.line[0].index].orders) now = run(now, { action: 'cup', temp: order.temp === 'hot' ? 'iced' : 'hot' }, { action: 'pour', liquid: drinkOf(order.drink).liquid, amount: 40 }, { action: 'hand' });
      now = settle(now);
    }
    if (now.stage !== 'closing') throw new Error(`The shift is ${now.stage}`);
    expect(now.sales).toBeGreaterThan(0);
    expect(now.sales).toBeLessThan(now.goal);
    expect(now.won).toBeNull();
  });
});

describe('more than one cup', () => {
  const plain: Order = { drink: 'americano', temp: 'hot', shots: 1, pumps: 0 }, sweet: Order = { drink: 'latte', temp: 'iced', shots: 1, pumps: 1 };
  const walkUp = (orders: readonly Order[], at: number, cash = 0): Arrival => ({ guest: 'claude', orders, at, cash, rush: false, pest: false });
  const shiftOf = (...plan: Arrival[]) => serving({ ...open(), plan });

  it('keeps a guest’s first cup in the carrier until the last is made, then takes payment for them all', () => {
    const two = walkUp([plain, sweet], 30, 200), there = serving(await_(shiftOf(two)));
    expect(patienceOf(two)).toBeCloseTo(guests.claude.patience * (1 + T.more));
    // Made in the other order: a cup goes to the order it is nearest to.
    const one = serving(run(there, ...making(sweet), { action: 'hand' }));
    expect(one).toMatchObject({ cup: null, paying: null, trays: { 0: [{ order: sweet }] } });
    expect(one.line).toHaveLength(1);
    expect(wanting(two, one.trays[0])).toEqual([plain]);
    const paying = serving(run(one, ...making(plain), { action: 'hand' }));
    expect(paying.paying).toMatchObject({ cash: 200, served: [{ order: sweet, verdict: { stars: 3 } }, { order: plain, verdict: { stars: 3 } }] });
    expect(owed(paying.paying!)).toBe(200 - 65 - 55);
    const closed = settle(paying);
    expect(closed).toMatchObject({ stage: 'closing', book: { streak: 2 } });
    expect(closed.book.log).toHaveLength(2);
    expect(closed.book.till).toBeGreaterThan(120);
  });

  it('does not charge for the cup of a carrier that nobody asked for', () => {
    const there = serving(await_(shiftOf(walkUp([plain, sweet], 30, 200))));
    const paying = serving(run(there, ...making(plain), { action: 'hand' }, { action: 'cup', temp: 'iced' }, { action: 'pour', liquid: 'water', amount: 85 }, { action: 'hand' }));
    expect(paying.paying!.served.map(cup => cup.verdict.stars)).toEqual([3, 0]);
    expect(owed(paying.paying!)).toBe(200 - 55);
  });

  it('finds the order a cup is nearest to', () => {
    const cup = cupOf(run(open(), ...making(sweet)));
    expect(matchOf([plain, sweet], cup)).toBe(1);
    expect(matchOf([sweet, plain], cup)).toBe(0);
  });

  it('loses every cup of a guest who walks off', () => {
    let now: Shift = shiftOf(walkUp([plain, sweet], 30, 200));
    for (let guard = 0; guard < 50 && now.stage === 'serving'; guard++) now = stepTogo(now, { action: 'tick', steps: T.tickMax });
    expect(now).toMatchObject({ stage: 'closing', sales: 0 });
    expect(now.book.log.map(cup => cup.cup)).toEqual([null, null]);
  });
});


describe('fevers, the rush and closing time', () => {
  const plain: Order = { drink: 'americano', temp: 'hot', shots: 1, pumps: 0 };
  const walkUp = (at: number): Arrival => ({ guest: 'claude', orders: [plain], at, cash: 0, rush: false, pest: false });
  const shiftOf = (count: number, gap = 300) => serving({ ...open(), plan: Array.from({ length: count }, (_, at) => walkUp(30 + at * gap)) });
  /** Serves the guest at the window a perfect americano, paid by card. */
  const serve = (shift: Shift) => run(await_(shift), ...making(plain), { action: 'hand' }, { action: 'take' });

  it('sets a fever going on every fourth perfect cup in a row, which doubles the tip until it runs out', () => {
    let now: Shift = shiftOf(6);
    for (let cup = 1; cup < T.feverAt; cup++) { now = serve(now); expect(serving(now).fever).toBe(0); }
    now = serve(now);
    expect(serving(now)).toMatchObject({ fever: T.feverSteps, book: { streak: T.feverAt } });
    const plainTip = serving(now).book.log[0].verdict.tip;
    // The next guest is close behind, so their cup is made while the fever burns.
    now = serving({ ...serving(now), plan: [...serving(now).plan.slice(0, T.feverAt), walkUp(serving(now).clock + 1), walkUp(serving(now).clock + 3000)] });
    now = serve(now);
    const last = serving(now).book.log.at(-1)!;
    expect(last.verdict.tip).toBe(Math.round(judge(plain, last.cup!, 99, 0, T.feverAt).tip * T.feverTip));
    expect(last.verdict.tip).toBeGreaterThan(plainTip);
    expect(serving(run(now, ...times(T.feverSteps, { action: 'tick', steps: 1 }))).fever).toBe(0);
  });

  it('ends a fever with a cup that is less than perfect', () => {
    let now: Shift = shiftOf(6, 100);
    for (let cup = 0; cup < T.feverAt; cup++) now = serve(now);
    expect(serving(now).fever).toBeGreaterThan(0);
    now = run(await_(now), { action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'pour', liquid: 'water', amount: T.line - T.shot }, { action: 'lid' }, { action: 'hand' }, { action: 'take' });
    expect(serving(now)).toMatchObject({ fever: 0, book: { streak: 0 } });
  });

  it('brings the middle of the day in quick from the second day on', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(planDay(seed, 1, 0).some(arrival => arrival.rush)).toBe(false);
      const plan = planDay(seed, 5, 4), rush = plan.filter(arrival => arrival.rush);
      expect(rush.length).toBeGreaterThanOrEqual(2);
      const gaps = plan.slice(1).map((arrival, at) => ({ rush: arrival.rush, gap: arrival.at - plan[at].at - (plan[at].orders.length - 1) * T.extra * T.hz }));
      expect(Math.max(...gaps.filter(gap => gap.rush).map(gap => gap.gap))).toBeLessThan(T.gap * T.hz);
    }
  });

  it('sends everyone behind the window home at closing time, and serves the one at the window', () => {
    const start = shiftOf(3, 20), shuts = closesAt(start.plan);
    const there = serving(await_(start)), late = serving(run(there, { action: 'tick', steps: shuts - 40 - there.clock }));
    expect(late.line.length).toBe(3);
    const shut = serving(run(late, { action: 'tick', steps: shuts - late.clock }));
    expect(shut.line.map(guest => guest.index)).toEqual([late.line[0].index]);
    expect(shut.book.log.filter(served => !served.cup)).toHaveLength(2);
    expect(shut.book.streak).toBe(late.book.streak);
    expect(run(shut, ...making(plain), { action: 'hand' }, { action: 'take' })).toMatchObject({ stage: 'closing' });
  });

  it('sells each upgrade once, from the till, after the window shuts', () => {
    const closing = { stage: 'closing', day: 1, goal: 0, sales: 0, won: null, book: { ...startTogo(1).book, till: 600 } } as const;
    expect(run(closing, { action: 'buy', upgrade: 'lights' }, { action: 'buy', upgrade: 'neon' })).toMatchObject({ book: { owned: ['lights'], spent: 450, till: 600 } });
    const bought = run(closing, { action: 'buy', upgrade: 'awning' }, { action: 'buy', upgrade: 'awning' }, { action: 'buy', upgrade: 'guide' });
    expect(bought).toMatchObject({ book: { owned: ['awning', 'guide'], spent: 550 } });
    expect(purseOf(bought.book)).toBe(50);
    expect(run(bought, { action: 'buy', upgrade: 'nothing' as never })).toBe(bought);
    expect(run(open(), { action: 'buy', upgrade: 'awning' }).book.owned).toEqual([]);
    expect(stepTogo(bought, { action: 'next' })).toMatchObject({ stage: 'opening', book: { owned: ['awning', 'guide'], spent: 550, till: 600 } });
    expect(upgradeIds.every(id => upgrades[id].price % 5 === 0)).toBe(true);
  });

  it('gives each upgrade what it says: patience, a wider band, bigger tips and a sooner fever', () => {
    const arrival = walkUp(0);
    expect(patienceOf(arrival, ['awning'])).toBeCloseTo(patienceOf(arrival) * upgrades.awning.patience);
    expect(bandOf(['guide'])).toBe(T.band + upgrades.guide.band);
    expect(feverOf(['lights'])).toBe(T.feverAt - 1);
    const off = T.line + T.band + 2;
    const cup = bench(0, { action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pour', liquid: 'water', amount: off - T.shot }, { action: 'lid' });
    expect(judge(plain, cup, 99, 0).misses).toEqual(['fill']);
    expect(judge(plain, cup, 99, 0, 0, bandOf(['guide'])).misses).toEqual([]);
    const shift = shiftOf(2), sign = serving({ ...shift, book: { ...shift.book, owned: ['neon'] } });
    const tipped = (from: Shift) => serving(serve(from)).book.log[0].verdict.tip;
    expect(tipped(sign)).toBe(Math.round(tipped(shift) * upgrades.neon.tip));
  });
});

describe('pests and the squeaky hammer', () => {
  const plain: Order = { drink: 'americano', temp: 'hot', shots: 1, pumps: 0 };
  const walkUp = (pest: boolean, at = 30): Arrival => ({ guest: 'claude', orders: [plain], at, cash: 0, rush: false, pest });
  const shiftOf = (...plan: Arrival[]) => serving({ ...open(), plan });

  it('draws pests only from their day on, never first in line, and leaves the rest of the day as it was', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      expect(planDay(seed, 1, 0).some(arrival => arrival.pest)).toBe(false);
      for (let day = T.pestFrom; day <= 6; day++) expect(planDay(seed, day, 4)[0].pest).toBe(false);
    }
    const days_ = Array.from({ length: 40 }, (_, seed) => planDay(seed, 3, 2)).flat();
    const share = days_.filter(arrival => arrival.pest).length / days_.length;
    expect(share).toBeGreaterThan(0.08); expect(share).toBeLessThan(0.3);
  });

  it('gives a pest half the patience, until the hammer calms them', () => {
    expect(patienceOf(walkUp(true))).toBeCloseTo(guests.claude.patience * T.pestPatience);
    expect(patienceOf(walkUp(true), [], true)).toBeCloseTo(guests.claude.patience);
    expect(patienceOf(walkUp(false))).toBeCloseTo(guests.claude.patience);
  });

  it('calms a pest who then waits from the start again, and tips nothing for a perfect cup', () => {
    let now = serving(await_(shiftOf(walkUp(true))));
    now = serving(run(now, { action: 'tick', steps: 50 }));
    const bonked = serving(stepTogo(now, { action: 'bonk' }));
    expect(bonked.line[0]).toMatchObject({ waited: 0, bonked: true });
    // A second bonk on a calmed pest sends them off.
    expect(stepTogo(bonked, { action: 'bonk' })).toMatchObject({ stage: 'closing', sales: 0 });
    const done = run(bonked, ...making(plain), { action: 'hand' }, { action: 'take' });
    const served = done.book.log[0];
    expect(served.verdict.stars).toBe(3);
    expect(served.verdict.tip).toBe(0);
    expect(served.paid).toBe(drinkOf('americano').price);
  });

  it('sends a guest who did nothing off with nothing, and ends the run of perfect cups', () => {
    const now = serving(await_(shiftOf(walkUp(false), walkUp(false, 3000))));
    const gone = serving(stepTogo({ ...now, book: { ...now.book, streak: 3 } }, { action: 'bonk' }));
    expect(gone.line).toHaveLength(0);
    expect(gone.book.streak).toBe(0);
    expect(gone.book.log[0]).toMatchObject({ cup: null, paid: 0, verdict: { misses: ['bonk'] } });
  });

  it('does nothing while the guest is still walking up or paying', () => {
    const walking = serving(run(shiftOf(walkUp(true)), { action: 'tick', steps: 31 }));
    expect(walking.line[0].waited).toBeLessThan(0);
    expect(stepTogo(walking, { action: 'bonk' })).toBe(walking);
    const paying = serving(run(await_(shiftOf(walkUp(false))), ...making(plain), { action: 'hand' }));
    expect(paying.paying).not.toBeNull();
    expect(stepTogo(paying, { action: 'bonk' })).toBe(paying);
  });
});

describe('the residents behind the counter', () => {
  const steps = (shift: Shift, count: number) => { let now = shift; for (let at = 0; at < count; at++) now = stepTogo(now, { action: 'tick', steps: 1 }); return serving(now); };

  it('opens with a full bench, and a shot takes a shot of beans and milk only what there is', () => {
    const now = open();
    expect(now.stock).toEqual({ beans: T.beans, milk: T.milk });
    const shot = serving(run(now, { action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 40 }));
    expect(shot.stock).toEqual({ beans: T.beans - 2, milk: T.milk - 40 });
    const dry = serving({ ...shot, stock: { beans: 0, milk: 10 } });
    expect(stepTogo(dry, { action: 'shot' })).toBe(dry);
    const last = serving(stepTogo(dry, { action: 'pour', liquid: 'milk', amount: 30 }));
    expect(last.cup!.poured.milk).toBe(50);
    expect(last.stock.milk).toBe(0);
    expect(stepTogo(last, { action: 'pour', liquid: 'milk', amount: 5 })).toBe(last);
  });

  it('fetches more once the bench runs low, and fills it up when back', () => {
    const low = serving({ ...open(), plan: [], stock: { beans: T.beansLow - 1, milk: T.milk } });
    const going = steps(low, 1);
    expect(going.crew[0]).toMatchObject({ doing: 'fetching', left: T.fetch });
    const back = steps(going, T.fetch);
    expect(back.stock.beans).toBe(T.beans);
    expect(back.crew[0].doing).toBe('ready');
  });

  it('naps on time from its day on, fetches nothing while napping, and wakes on a nudge or by itself', () => {
    expect(napsOf(7, 1, 2000)).toEqual([]);
    const naps = napsOf(7, T.napFrom, 2000);
    expect(naps).toHaveLength(2 * T.naps);
    expect(napsOf(7, T.napFrom, 2000)).toEqual(naps);
    expect(napsOf(7, T.napsMoreFrom, 2000)).toHaveLength(2 * (T.naps + 1));
    for (const nap of naps) { expect(nap.at).toBeGreaterThanOrEqual(T.napWindow[0] * 2000 - 1); expect(nap.at).toBeLessThanOrEqual(T.napWindow[1] * 2000); }
    const start = serving({ ...open(), plan: [], naps: [{ who: 1, at: 5 }], stock: { beans: T.beans, milk: 0 } });
    // Milk ran out before the nap: the resident goes for it at once, and the nap at step 5 stops the fetch.
    const asleep = steps(start, 5);
    expect(asleep.crew[1]).toMatchObject({ doing: 'napping', left: T.napMax });
    expect(steps(asleep, T.fetch).stock.milk).toBe(0);
    const woken = serving(stepTogo(asleep, { action: 'nudge', who: 1 }));
    expect(woken.crew[1].doing).toBe('ready');
    expect(stepTogo(woken, { action: 'nudge', who: 1 })).toBe(woken);
    expect(stepTogo(woken, { action: 'nudge', who: 7 })).toBe(woken);
    expect(steps(woken, T.fetch + 1).stock.milk).toBe(T.milk);
    const slept = steps(asleep, T.napMax);
    expect(slept.crew[1].doing).not.toBe('napping');
  });
});
