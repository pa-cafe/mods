// Coffee To Go: one takeaway window over a few short days, without a screen. The page turns real time into `tick`
// moves and the player's hands into the other moves; the same moves always give the same shift. It only adds,
// compares and sorts, so nothing here reads a clock, a random number or storage.
import { days } from './days.ts';
import { drinks, type DrinkId, type Order } from './drinks.ts';
import { regularOf, regulars, type RegularId } from './regulars/index.ts';
import type { Regular } from './regulars/regular.ts';
import { levels, stickers, type Level, type Localized, type Mark, type Sticker, type Temp } from './types.ts';

export const TOGO_VERSION = 1;

export const togoTuning = {
  /** Steps a second. The clock is kept in whole steps. */
  hz: 10,
  /** A cup holds 100. Pouring past it spills, and only a toss gets out of that. */
  full: 100,
  /** The most a cup can show, so a hand held on the pour does not grow a number without end. */
  spillCap: 150,
  /** The printed lines on the cup, by ice level: none, light, regular. More ice leaves less room for coffee. */
  lines: [88, 72, 56],
  /** How far either side of a line still counts as filled to it. Less than half the gap between lines, so one fill never meets two. */
  band: 7,
  /** A guest takes this many steps to step up to the window, and their patience does not run while they walk. */
  walk: 12,
  /** The most steps one `tick` may carry. */
  tickMax: 600,
  /** Share of the price tipped, by stars. */
  tip: [0, 0.05, 0.2, 0.5],
} as const;
const T = togoTuning;

export type Cup = Order & { fill: number; lid: boolean; sleeve: boolean; sticker: Sticker | null };
export type Stars = 0 | 1 | 2 | 3;
export type Verdict = { misses: readonly Mark[]; stars: Stars; tip: number; hearts: 0 | 1 | 2 };

export const spilled = (cup: Cup) => cup.fill > T.full;
/** Where the liquid should reach in a cup with this much ice. */
export const fillTarget = (ice: Level) => T.lines[ice];
/** Hot drinks have no ice: an order is legal when its drink comes that way. */
export const orderIsLegal = (order: Order) => (drinks[order.drink].temps as readonly Temp[]).includes(order.temp) && (order.temp === 'iced' || order.ice === 0);

const settled = (order: Order): Order => order.temp === 'hot' ? { ...order, ice: 0 } : order;

/**
 * What the regular wants on their `index`th visit. "Same as last time" is the visit before's wanted order, whatever was
 * actually served; "the usual" is `regular.usual`. Either may carry one change.
 */
export function wanted(regular: Regular, index: number): Order {
  const { ask } = regular.visits[index];
  if (ask.kind === 'order') return settled({ ...ask.order });
  const base = ask.kind === 'usual' || index === 0 ? regular.usual : wanted(regular, index - 1);
  return settled({ ...base, ...ask.change });
}

/** How a cup measures up against what was asked. The marks come in the order a barista would check them. */
export function judge(order: Order, cup: Cup, regular: Regular, waited: number): Verdict {
  if (cup.drink !== order.drink) return { misses: ['drink'], stars: 0, tip: 0, hearts: 0 };
  const misses: Mark[] = [];
  if (cup.temp !== order.temp) misses.push('temp');
  if (cup.sweet !== order.sweet) misses.push('sweet');
  // A cup of the wrong temperature already has the wrong ice, and is marked once.
  if (cup.temp === order.temp && cup.ice !== order.ice) misses.push('ice');
  if (Math.abs(cup.fill - fillTarget(cup.ice)) > T.band) misses.push('fill');
  if (!cup.lid) misses.push('lid');
  if (cup.sleeve !== (cup.temp === 'hot')) misses.push('sleeve');
  if (waited > regular.patience) misses.push('wait');
  const stars = Math.max(1, 3 - misses.length) as 1 | 2 | 3;
  const hearts = (stars === 3 ? 1 : 0) + (stars >= 2 && cup.sticker === regular.favourite ? 1 : 0) as 0 | 1 | 2;
  return { misses, stars, tip: Math.round(drinks[order.drink].price * T.tip[stars]), hearts };
}

export type Guest = {
  regular: RegularId;
  /** Which of the regular's visits this is. */
  visit: number;
  /** Steps at the front of the line. Negative while they step up to the window. */
  waited: number;
};
export type Served = { day: number; regular: RegularId; visit: number; wanted: Order; cup: Cup; waited: number; verdict: Verdict };
/** The notebook: it rides through every stage of the shift. */
export type Book = { hearts: Readonly<Record<RegularId, number>>; till: number; log: readonly Served[] };

export type Shift =
  | { stage: 'opening'; day: number; book: Book }
  | {
    stage: 'serving'; day: number; book: Book;
    /** Whole steps since the window opened. */
    clock: number;
    /** How many of the day's arrivals have come up the street. */
    arrived: number;
    /** Front of the line is at the window. */
    line: readonly Guest[];
    cup: Cup | null;
  }
  | { stage: 'closing'; day: number; book: Book }
  | { stage: 'done'; book: Book };
type Serving = Extract<Shift, { stage: 'serving' }>;

export type Move =
  | { action: 'open' }
  | { action: 'pick'; drink: DrinkId }
  | { action: 'temp'; temp: Temp }
  | { action: 'sweet'; level: Level }
  | { action: 'ice'; level: Level }
  /** Pours `amount` of a hundred more into the cup. */
  | { action: 'pour'; amount: number }
  | { action: 'lid' }
  | { action: 'sleeve' }
  | { action: 'sticker'; sticker: Sticker | null }
  | { action: 'toss' }
  | { action: 'hand' }
  | { action: 'tick'; steps: number }
  | { action: 'next' };

export const startTogo = (): Shift => ({
  stage: 'opening', day: 1,
  book: { hearts: Object.fromEntries(regulars.map(regular => [regular.id, 0])) as Record<RegularId, number>, till: 0, log: [] },
});

type Arrival = { regular: RegularId; visit: number; at: number };
/** Who comes on each day, and when in steps, in the order they come. */
const arrivals: readonly (readonly Arrival[])[] = days.map((_, index) => regulars
  .flatMap(regular => regular.visits.flatMap((visit, at) => visit.day === index + 1 ? [{ regular: regular.id, visit: at, at: visit.at * T.hz }] : []))
  .sort((a, b) => a.at - b.at));
export const arrivalsOn = (day: number) => arrivals[day - 1];

export const servedOn = (book: Book, day: number) => book.log.filter(served => served.day === day);
/** The story lines a regular has told, one for each of their visits that got three stars. */
export const stories = (book: Book): { regular: RegularId; visit: number; story: Localized }[] => book.log.flatMap(served => {
  const { story } = regularOf(served.regular).visits[served.visit];
  return served.verdict.stars === 3 && story ? [{ regular: served.regular, visit: served.visit, story }] : [];
});

function pick(cup: Cup | null, drink: DrinkId): Cup | null {
  if (!Object.hasOwn(drinks, drink)) return cup;
  const temps: readonly Temp[] = drinks[drink].temps;
  if (!cup) return { drink, temp: temps[0], sweet: 0, ice: temps[0] === 'iced' ? 2 : 0, fill: 0, lid: false, sleeve: false, sticker: null };
  if (cup.fill > 0 || cup.drink === drink) return cup;
  const temp = temps.includes(cup.temp) ? cup.temp : temps[0];
  return { ...cup, drink, temp, ice: temp === 'hot' ? 0 : cup.temp === 'iced' ? cup.ice : 2 };
}

/** What a move does to the cup on the bench. A move that cannot be made gives back the very cup it was given. */
function bench(cup: Cup | null, move: Move): Cup | null {
  if (move.action === 'pick') return pick(cup, move.drink);
  if (!cup) return cup;
  if (move.action === 'toss') return null;
  if (spilled(cup)) return cup;
  // What goes in before the pour is chosen before it: once there is coffee in the cup only the finishing touches are left.
  const empty = cup.fill === 0;
  switch (move.action) {
    case 'temp':
      if (!empty || move.temp === cup.temp || !(drinks[cup.drink].temps as readonly Temp[]).includes(move.temp)) return cup;
      return { ...cup, temp: move.temp, ice: move.temp === 'hot' ? 0 : 2 };
    case 'sweet': return empty && move.level !== cup.sweet && levels.includes(move.level) ? { ...cup, sweet: move.level } : cup;
    case 'ice': return empty && cup.temp === 'iced' && move.level !== cup.ice && levels.includes(move.level) ? { ...cup, ice: move.level } : cup;
    case 'pour': return !cup.lid && Number.isInteger(move.amount) && move.amount > 0 && move.amount <= T.full ? { ...cup, fill: Math.min(cup.fill + move.amount, T.spillCap) } : cup;
    case 'lid': return cup.fill > 0 ? { ...cup, lid: !cup.lid } : cup;
    case 'sleeve': return { ...cup, sleeve: !cup.sleeve };
    case 'sticker': return move.sticker !== cup.sticker && (move.sticker === null || stickers.includes(move.sticker)) ? { ...cup, sticker: move.sticker } : cup;
    default: return cup;
  }
}

function tick(shift: Serving, steps: number): Shift {
  if (!Number.isInteger(steps) || steps < 1 || steps > T.tickMax) return shift;
  const due = arrivalsOn(shift.day);
  let { clock, arrived, line } = shift;
  for (let step = 0; step < steps; step++) {
    clock++;
    if (line.length) line = [{ ...line[0], waited: line[0].waited + 1 }, ...line.slice(1)];
    for (; arrived < due.length && due[arrived].at <= clock; arrived++) line = [...line, { regular: due[arrived].regular, visit: due[arrived].visit, waited: -T.walk }];
  }
  return { ...shift, clock, arrived, line };
}

function hand(shift: Serving): Shift {
  const { cup, line, book, day } = shift, guest = line[0];
  if (!cup || !guest || guest.waited < 0 || cup.fill === 0 || spilled(cup)) return shift;
  const regular = regularOf(guest.regular), order = wanted(regular, guest.visit), waited = guest.waited / T.hz;
  const verdict = judge(order, cup, regular, waited);
  const served: Served = { day, regular: guest.regular, visit: guest.visit, wanted: order, cup, waited, verdict };
  const next: Book = {
    hearts: { ...book.hearts, [guest.regular]: book.hearts[guest.regular] + verdict.hearts },
    till: book.till + (verdict.stars > 0 ? drinks[order.drink].price + verdict.tip : 0),
    log: [...book.log, served],
  };
  const rest = line.slice(1);
  // The day is over when the last arrival has been served, and not before: a quiet spell is not a closed window.
  if (!rest.length && shift.arrived === arrivalsOn(day).length) return { stage: 'closing', day, book: next };
  return { ...shift, book: next, line: rest, cup: null };
}

/** One move of the shift. A move that cannot be made now returns the very shift it was given. */
export function stepTogo(shift: Shift, move: Move): Shift {
  switch (shift.stage) {
    case 'opening': return move.action === 'open' ? { stage: 'serving', day: shift.day, book: shift.book, clock: 0, arrived: 0, line: [], cup: null } : shift;
    case 'closing':
      if (move.action !== 'next') return shift;
      return shift.day >= days.length ? { stage: 'done', book: shift.book } : { stage: 'opening', day: shift.day + 1, book: shift.book };
    case 'done': return shift;
    case 'serving':
      if (move.action === 'tick') return tick(shift, move.steps);
      if (move.action === 'hand') return hand(shift);
      { const cup = bench(shift.cup, move); return cup === shift.cup ? shift : { ...shift, cup }; }
  }
}
