import { describe, expect, it } from 'vitest';
import { days } from './days.ts';
import { drinks, type Order } from './drinks.ts';
import { regularOf, regulars } from './regulars/index.ts';
import type { Regular } from './regulars/regular.ts';
import { arrivalsOn, fillTarget, judge, servedOn, startTogo, stepTogo, stories, togoTuning as T, wanted, type Cup, type Move, type Shift } from './rules.ts';

type Serving = Extract<Shift, { stage: 'serving' }>;
const claude = regularOf('claude'), muse = regularOf('muse'), grok = regularOf('grok');
const order = (more: Partial<Order> = {}): Order => ({ drink: 'latte', temp: 'iced', sweet: 1, ice: 2, ...more });
/** A cup made exactly to an order: filled to its line, lidded, and sleeved when hot. */
const exact = (of: Order, more: Partial<Cup> = {}): Cup => ({ ...of, fill: fillTarget(of.ice), lid: true, sleeve: of.temp === 'hot', sticker: null, ...more });
/** A regular whose visits all say what the test needs, whatever the cafe's own regulars say. */
const withAsks = (...asks: unknown[]) => ({ ...muse, visits: asks.map(ask => ({ ...muse.visits[0], ask })) }) as unknown as Regular;

describe('what a regular wants', () => {
  it('is the whole order when they say it, and never asks for ice in a hot cup', () => {
    expect(wanted(claude, 0)).toEqual({ drink: 'pour-over', temp: 'hot', sweet: 0, ice: 0 });
    expect(wanted(withAsks({ kind: 'order', order: order({ temp: 'hot' }) }), 0).ice).toBe(0);
  });

  it('is last time\'s order for "same", and the usual plus the change for "usual"', () => {
    expect(wanted(claude, 1)).toEqual(wanted(claude, 0));
    expect(wanted(claude, 2)).toEqual({ drink: 'pour-over', temp: 'hot', sweet: 1, ice: 0 });
    expect(wanted(grok, 1)).toEqual(grok.usual);
    expect(wanted(grok, 2)).toEqual({ ...grok.usual, ice: 1 });
  });

  it('keeps "same" and "usual" apart: Muse\'s usual is the iced latte, not the hot cup she had last time', () => {
    expect(wanted(muse, 1)).toEqual({ drink: 'americano', temp: 'iced', sweet: 0, ice: 1 });
    expect(wanted(muse, 2)).toEqual({ drink: 'americano', temp: 'hot', sweet: 0, ice: 0 });
    expect(wanted(muse, 3)).toEqual(muse.usual);
    expect(wanted(muse, 3)).not.toEqual(wanted(muse, 2));
  });

  it('folds a chain of "same" through every change on the way, and a "same" with nothing before it is the usual', () => {
    const chain = withAsks({ kind: 'order', order: order() }, { kind: 'same', change: { sweet: 2 } }, { kind: 'same', change: { temp: 'hot' } }, { kind: 'same' });
    expect(wanted(chain, 1)).toEqual(order({ sweet: 2 }));
    expect(wanted(chain, 3)).toEqual(order({ sweet: 2, temp: 'hot', ice: 0 }));
    expect(wanted(withAsks({ kind: 'same' }), 0)).toEqual(muse.usual);
  });
});

describe('judging a cup', () => {
  const asked = wanted(claude, 0);
  const judged = (more: Partial<Cup>, waited = 5) => judge(asked, { ...exact(asked), ...more }, claude, waited);

  it('gives three stars and a tip to the cup that was asked for, handed over in good time', () => {
    expect(judged({})).toEqual({ misses: [], stars: 3, tip: Math.round(drinks['pour-over'].price * T.tip[3]), hearts: 1 });
  });

  it.each([
    ['temp', { temp: 'iced', ice: 2, sleeve: false, fill: fillTarget(2) }],
    ['sweet', { sweet: 2 }],
    ['fill', { fill: fillTarget(0) - T.band - 1 }],
    ['lid', { lid: false }],
    ['sleeve', { sleeve: false }],
  ] as const)('marks the %s that is wrong, and nothing else', (mark, more) => {
    expect(judged(more)).toMatchObject({ misses: [mark], stars: 2 });
  });

  it('marks ice on an iced cup whose ice is wrong, and a wrong temperature only once', () => {
    const iced = order({ drink: 'americano' });
    expect(judge(iced, exact(iced, { ice: 1, fill: fillTarget(1) }), muse, 1).misses).toEqual(['ice']);
    expect(judge(iced, exact({ ...iced, temp: 'hot', ice: 0 }), muse, 1).misses).toEqual(['temp']);
  });

  it('marks a sleeve on an iced cup, and waiting past patience', () => {
    expect(judge(order(), exact(order(), { sleeve: true }), muse, 1).misses).toEqual(['sleeve']);
    expect(judged({}, claude.patience).misses).toEqual([]);
    expect(judged({}, claude.patience + 0.1).misses).toEqual(['wait']);
  });

  it('reads the fill off the cup\'s own ice, with a band either side of each line', () => {
    expect(fillTarget(0) - fillTarget(1)).toBeGreaterThan(2 * T.band);
    expect(fillTarget(1) - fillTarget(2)).toBeGreaterThan(2 * T.band);
    const iced = order();
    expect(judge(iced, exact(iced, { fill: fillTarget(2) + T.band }), muse, 1).misses).toEqual([]);
    expect(judge(iced, exact(iced, { fill: fillTarget(2) - T.band - 1 }), muse, 1).misses).toEqual(['fill']);
    // A cup filled to the light-ice line, with light ice in it, has its fill right and its ice wrong.
    expect(judge(iced, exact(iced, { ice: 1, fill: fillTarget(1) }), muse, 1).misses).toEqual(['ice']);
  });

  it('takes a star off for every miss, never below one, and gives nothing for the wrong drink', () => {
    expect(judged({ lid: false, sleeve: false })).toMatchObject({ misses: ['lid', 'sleeve'], stars: 1 });
    const everything = judged({ lid: false, sleeve: false, sweet: 2, fill: 10 }, 99);
    expect(everything.misses).toEqual(['sweet', 'fill', 'lid', 'sleeve', 'wait']);
    expect(everything.stars).toBe(1);
    expect(judged({ drink: 'americano' })).toEqual({ misses: ['drink'], stars: 0, tip: 0, hearts: 0 });
  });

  it('wins a heart for three stars, and another for the favourite sticker on two stars or more', () => {
    expect(judged({}).hearts).toBe(1);
    expect(judged({ sticker: claude.favourite }).hearts).toBe(2);
    expect(judged({ sticker: 'smile' }).hearts).toBe(1);
    expect(judged({ lid: false, sticker: claude.favourite })).toMatchObject({ stars: 2, hearts: 1 });
    expect(judged({ lid: false, sleeve: false, sticker: claude.favourite })).toMatchObject({ stars: 1, hearts: 0 });
  });

  it('tips more for more stars, in proportion to the price', () => {
    const tips = [{}, { lid: false }, { lid: false, sleeve: false }].map(more => judged(more).tip);
    expect(tips).toEqual([40, 16, 4]);
    const cheap = order({ drink: 'tea-latte' });
    expect(judge(cheap, exact(cheap), muse, 1).tip).toBe(Math.round(drinks['tea-latte'].price * T.tip[3]));
  });
});

const run = (moves: readonly Move[], from: Shift = startTogo()) => moves.reduce(stepTogo, from);
const open = () => run([{ action: 'open' }]);
const cupOf = (shift: Shift) => (shift as Serving).cup;
const lineOf = (shift: Shift) => (shift as Serving).line;
const pickLatte = (): Shift => run([{ action: 'open' }, { action: 'pick', drink: 'latte' }]);
/** The moves that make a cup exactly to an order, with a sticker if one is given. */
const makeCup = (of: Order, sticker: Cup['sticker'] = null): Move[] => [
  { action: 'pick', drink: of.drink },
  { action: 'temp', temp: of.temp },
  { action: 'sweet', level: of.sweet },
  ...(of.temp === 'iced' ? [{ action: 'ice', level: of.ice } as const] : []),
  { action: 'pour', amount: fillTarget(of.ice) },
  { action: 'lid' },
  ...(of.temp === 'hot' ? [{ action: 'sleeve' } as const] : []),
  ...(sticker ? [{ action: 'sticker', sticker } as const] : []),
];
/** A player who serves everyone as asked, or leaves every lid off when `sloppy`, and the moves that took them there. */
function playThrough(sloppy = false) {
  const moves: Move[] = [];
  let shift = startTogo();
  const go = (...made: Move[]) => { for (const move of made) { moves.push(move); shift = stepTogo(shift, move); } };
  while (shift.stage !== 'done') {
    if (shift.stage === 'opening') go({ action: 'open' });
    else if (shift.stage === 'closing') go({ action: 'next' });
    else if (shift.stage === 'serving') {
      if (!shift.line.length || shift.line[0].waited < 0) { go({ action: 'tick', steps: 1 }); continue; }
      const guest = shift.line[0], regular = regularOf(guest.regular);
      go(...makeCup(wanted(regular, guest.visit), regular.favourite).filter(move => !(sloppy && move.action === 'lid')), { action: 'hand' });
    }
  }
  return { shift, moves };
}

describe('the shift', () => {
  it('opens a day on a card and starts serving on `open`', () => {
    const start = startTogo();
    expect(start).toMatchObject({ stage: 'opening', day: 1, book: { hearts: { claude: 0, muse: 0, grok: 0 }, till: 0, log: [] } });
    expect(open()).toMatchObject({ stage: 'serving', day: 1, clock: 0, arrived: 0, line: [], cup: null });
  });

  it('changes nothing for a move that cannot be made', () => {
    const start = startTogo(), serving = open(), cup = pickLatte(), poured = stepTogo(cup, { action: 'pour', amount: 30 });
    const same = (shift: Shift, move: Move) => expect(stepTogo(shift, move), JSON.stringify(move)).toBe(shift);
    for (const move of [{ action: 'pick', drink: 'latte' }, { action: 'tick', steps: 1 }, { action: 'hand' }, { action: 'next' }, { action: 'toss' }] as const) same(start, move);
    for (const move of [{ action: 'temp', temp: 'hot' }, { action: 'sweet', level: 1 }, { action: 'ice', level: 1 }, { action: 'pour', amount: 10 }, { action: 'lid' }, { action: 'sleeve' }, { action: 'sticker', sticker: 'star' }, { action: 'toss' }, { action: 'hand' }, { action: 'open' }, { action: 'next' }] as const) same(serving, move);
    same(serving, { action: 'pick', drink: 'nonsense' as 'latte' });
    // No coffee yet: nothing to lid. The same drink, temperature and sweetness are no change, ice has no place in a hot cup, and a pour is a whole number from 1 to 100.
    for (const move of [{ action: 'lid' }, { action: 'pick', drink: 'latte' }, { action: 'temp', temp: 'hot' }, { action: 'sweet', level: 0 }, { action: 'ice', level: 1 }, { action: 'pour', amount: 0 }, { action: 'pour', amount: 1.5 }, { action: 'pour', amount: 101 }, { action: 'sweet', level: 3 as 2 }, { action: 'sticker', sticker: 'moon' as 'star' }, { action: 'hand' }] as const) same(cup, move);
    // With coffee in the cup, what goes in before the pour is fixed, and a lid stops the pour.
    for (const move of [{ action: 'pick', drink: 'americano' }, { action: 'temp', temp: 'iced' }, { action: 'sweet', level: 2 }] as const) same(poured, move);
    const lidded = stepTogo(poured, { action: 'lid' });
    expect(cupOf(lidded)?.lid).toBe(true);
    same(lidded, { action: 'pour', amount: 5 });
    expect(cupOf(stepTogo(lidded, { action: 'lid' }))?.lid).toBe(false);
  });

  it('keeps to the temperatures a drink comes in', () => {
    const brew = run([{ action: 'pick', drink: 'cold-brew' }], open());
    expect(cupOf(brew)).toMatchObject({ temp: 'iced', ice: 2 });
    expect(stepTogo(brew, { action: 'temp', temp: 'hot' })).toBe(brew);
    expect(cupOf(run([{ action: 'pick', drink: 'pour-over' }], pickLatte()))).toMatchObject({ drink: 'pour-over', temp: 'hot', ice: 0 });
    const back = run([{ action: 'pick', drink: 'americano' }, { action: 'temp', temp: 'iced' }, { action: 'ice', level: 1 }, { action: 'pick', drink: 'latte' }], open());
    expect(cupOf(back)).toMatchObject({ drink: 'latte', temp: 'iced', ice: 1 });
    expect(cupOf(run([{ action: 'temp', temp: 'hot' }, { action: 'temp', temp: 'iced' }], pickLatte()))).toMatchObject({ temp: 'iced', ice: 2 });
  });

  it('spills past the top, and only a toss gets out of it', () => {
    const spilt = run([{ action: 'pour', amount: 60 }, { action: 'pour', amount: 60 }], pickLatte());
    expect(cupOf(spilt)!.fill).toBeGreaterThan(T.full);
    for (const move of [{ action: 'pour', amount: 1 }, { action: 'lid' }, { action: 'sleeve' }, { action: 'sticker', sticker: 'heart' }, { action: 'sweet', level: 2 }, { action: 'pick', drink: 'americano' }, { action: 'hand' }] as const) expect(stepTogo(spilt, move)).toBe(spilt);
    expect(cupOf(stepTogo(spilt, { action: 'toss' }))).toBeNull();
    expect(cupOf(run(Array(10).fill({ action: 'pour', amount: 100 }), pickLatte()))!.fill).toBe(T.spillCap);
  });

  it('brings guests up the street by the clock, and starts their patience only when they reach the window', () => {
    const [first, second] = arrivalsOn(1);
    expect(lineOf(run([{ action: 'tick', steps: first.at - 1 }], open()))).toEqual([]);
    const arrived = run([{ action: 'tick', steps: first.at }], open());
    expect(lineOf(arrived)).toEqual([{ regular: first.regular, visit: first.visit, waited: -T.walk }]);
    const walked = run([{ action: 'tick', steps: T.walk + 5 }], arrived);
    expect(lineOf(walked)[0].waited).toBe(5);
    const crowd = run([{ action: 'tick', steps: second.at - first.at - T.walk - 5 }], walked);
    expect(lineOf(crowd).map(guest => guest.regular)).toEqual([first.regular, second.regular]);
    expect(lineOf(crowd)[1].waited).toBe(-T.walk);
    for (const steps of [0, 1.5, T.tickMax + 1]) expect(stepTogo(crowd, { action: 'tick', steps })).toBe(crowd);
  });

  it('will not hand out a cup before the guest is at the window, nor an empty one', () => {
    const [first] = arrivalsOn(1);
    const early = run([{ action: 'tick', steps: first.at }, { action: 'pick', drink: 'pour-over' }, { action: 'pour', amount: 50 }], open());
    expect(stepTogo(early, { action: 'hand' })).toBe(early);
    const there = run([{ action: 'tick', steps: T.walk }], early);
    expect(stepTogo(there, { action: 'hand' })).not.toBe(there);
    const empty = run([{ action: 'toss' }, { action: 'pick', drink: 'pour-over' }], there);
    expect(stepTogo(empty, { action: 'hand' })).toBe(empty);
  });

  it('logs what was wanted next to what was served, pays for it and warms the regular', () => {
    const first = arrivalsOn(1)[0], regular = regularOf(first.regular), asked = wanted(regular, first.visit);
    const brewed = run(makeCup(asked, regular.favourite), run([{ action: 'tick', steps: first.at + T.walk + 20 }], open()));
    const done = stepTogo(brewed, { action: 'hand' }) as Serving;
    expect(done.stage).toBe('serving');
    expect(done.book.log).toEqual([{ day: 1, regular: first.regular, visit: first.visit, wanted: asked, cup: cupOf(brewed), waited: 2, verdict: judge(asked, cupOf(brewed)!, regular, 2) }]);
    expect(done.book.log[0].verdict).toMatchObject({ stars: 3, hearts: 2 });
    expect(done.book.till).toBe(drinks[asked.drink].price + done.book.log[0].verdict.tip);
    expect(done.book.hearts[first.regular]).toBe(2);
    expect(done.cup).toBeNull();
    expect(done.line).toEqual([]);
  });

  it('takes no money for the wrong drink, and the guest still leaves', () => {
    const first = arrivalsOn(1)[0], asked = wanted(regularOf(first.regular), first.visit);
    const wrong = asked.drink === 'americano' ? 'latte' : 'americano';
    const brewed = run([{ action: 'pick', drink: wrong }, { action: 'pour', amount: 50 }], run([{ action: 'tick', steps: first.at + T.walk }], open()));
    const done = stepTogo(brewed, { action: 'hand' }) as Serving;
    expect(done.book.till).toBe(0);
    expect(done.book.log[0].verdict.misses).toEqual(['drink']);
    expect(done.line).toEqual([]);
  });

  it('closes the day when the last guest has been served, and not in a quiet spell before that', () => {
    const day = arrivalsOn(1);
    let shift = open();
    for (const [index, arrival] of day.entries()) {
      shift = run([{ action: 'tick', steps: Math.max(1, arrival.at - (shift as Serving).clock) }, { action: 'tick', steps: T.walk }], shift);
      shift = run([...makeCup(wanted(regularOf(arrival.regular), arrival.visit)), { action: 'hand' }], shift);
      expect(shift.stage).toBe(index === day.length - 1 ? 'closing' : 'serving');
    }
    expect(servedOn(shift.book, 1)).toHaveLength(day.length);
    expect(stepTogo(shift, { action: 'tick', steps: 1 })).toBe(shift);
    expect(stepTogo(shift, { action: 'next' })).toMatchObject({ stage: 'opening', day: 2 });
  });

  it('plays all three days to `done`, with every guest served and every story told', () => {
    const { shift } = playThrough();
    expect(shift.stage).toBe('done');
    const visits = days.flatMap((_, day) => arrivalsOn(day + 1));
    expect(shift.book.log).toHaveLength(visits.length);
    expect(shift.book.log.every(served => served.verdict.stars === 3)).toBe(true);
    expect(shift.book.till).toBe(shift.book.log.reduce((sum, served) => sum + drinks[served.wanted.drink].price + served.verdict.tip, 0));
    expect(stories(shift.book)).toHaveLength(regulars.flatMap(regular => regular.visits).filter(visit => visit.story).length);
    expect(stepTogo(shift, { action: 'next' })).toBe(shift);
  });

  it('plays out the same from the same moves', () => {
    const { shift, moves } = playThrough();
    expect(run(moves)).toEqual(shift);
    expect(run(moves)).toEqual(run(moves));
    const sloppy = playThrough(true);
    expect(sloppy.shift.stage === 'done' && sloppy.shift.book.till).toBeLessThan(shift.stage === 'done' ? shift.book.till : 0);
    expect(run(sloppy.moves)).toEqual(sloppy.shift);
  });
});
