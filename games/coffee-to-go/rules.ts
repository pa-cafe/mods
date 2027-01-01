// Coffee To Go: one takeaway window over five short days, without a screen. The page turns real time into `tick`
// moves and the player's hands into the other moves; the same seed and the same moves always give the same game. Who
// comes and what they ask for is drawn from the seed the page passes in, so nothing here reads a clock, a random number
// or storage.
import { dayAt, days, overtime } from './days.ts';
import { drinkIds, drinkOf, liquidIds, syrupIds, tools, type DrinkId, type LiquidId, type Order, type SyrupId, type ToolId } from './drinks.ts';
import { guestIds, guests, type GuestId } from './guests.ts';
import type { Mark, Temp } from './types.ts';
import { canBuy, upgrades, type UpgradeId } from './shop.ts';

export const TOGO_VERSION = 6;

export const togoTuning = {
  /** Steps a second. The clock is kept in whole steps. */
  hz: 10,
  secondBarSteps: 24, twinRushGuests: 2,
  /** A cup holds 100. Pouring past it spills, and only a toss gets out of that. */
  full: 100,
  /** The most a cup can show, so a hand held on the pour does not grow a number without end. */
  spillCap: 150,
  /** Where a drink should stop. */
  line: 85,
  /** Where water through the dripper should stop and rest, one stage after another. The last is the line. */
  stages: [30, 58, 85],
  /** How far either side of a line still counts as filled to it. Less than half the gap between stages, so one fill never meets two. */
  band: 7,
  /** What one shot of espresso adds to the cup, and the most shots and pumps a cup takes. */
  shot: 6, shots: 4, pumps: 4,
  /** A guest takes this many steps to step up to the window, and their patience does not run while they walk. */
  walk: 12,
  /** A guest who has stood at the window this many times their patience walks off without a cup, and the sale is lost. */
  leave: 2,
  /** The most steps one `tick` may carry. */
  tickMax: 600,
  /** The clock runs this many times faster in a lull: nobody in the line, no cup on the bench and no ticket to make. */
  lullRate: 3,
  /** Share of the price tipped, by stars. */
  tip: [0, 0.05, 0.2, 0.5],
  /** What a heart poured into a hot milk drink adds to the tip. */
  artTip: 10,
  /** What each perfect cup in a row before this one adds to a perfect cup's tip, and how many in a row count. */
  streakTip: 3, streakMax: 5,
  /** The day's goal is the price of everything the day's guests will ask for, times this: every cup sold, and tipped a little. */
  goal: 1.1,
  /** After the season each day asks for this much more of the same, up to a goal only a run of perfect cups makes. */
  goalStep: 0.05, goalMax: 1.45,
  /** From this day on a guest may ask for more than one cup, which go out together in a carrier; `multi` of them do. */
  multiFrom: 2, multi: 0.28,
  /** Seconds more before the next guest for every cup past the first, and the share of patience each such cup adds. */
  extra: 8, more: 0.6,
  /** What change is given in. */
  coins: [100, 10, 5],
  /** Seconds between one guest coming up the street and the next: at least this, and up to `spread` more. */
  gap: 11, spread: 6,
  /** This many perfect cups in a row set off a fever: for `feverSteps` steps every tip is multiplied by `feverTip`. */
  feverAt: 4, feverSteps: 100, feverTip: 2,
  /** From this day on a stretch in the middle of the day comes quick: from and to as shares of the day's guests, and what the gaps shrink to. */
  rushFrom: 2, rush: [0.4, 0.7], rushGap: 0.45,
  /** Seconds of nobody coming after the rush: a breath to catch up the line in. */
  calm: 25,
  /** Seconds the window stays open after last call. At closing, everyone still waiting behind the window goes home. */
  grace: 35,
  /** From this day on `pest` of the guests are pests: they want it now, and stand only `pestPatience` of their patience before waiting counts against them. */
  pestFrom: 2, pest: 0.18, pestPatience: 0.5,
  /** What the bench holds when it is full: shots of beans, and hundredths of a cup of milk. Below `beansLow` and `milkLow` the resident who keeps it goes to fetch more. */
  beans: 12, beansLow: 3, milk: 320, milkLow: 90,
  /** Steps a resident takes to fetch more. */
  fetch: 60,
  /** From this day on each resident naps `naps` times a day (one more from `napsMoreFrom`), somewhere between these shares of the day, and wakes by themselves after `napMax` steps. */
  napFrom: 2, naps: 1, napsMoreFrom: 4, napWindow: [0.15, 0.75], napMax: 300,
} as const;
const T = togoTuning;

/** How well a heart was poured: not at all, a blob, a heart. */
export type Art = 0 | 1 | 2;
/**
 * The cup on the bench: which kind it is, and all that has gone into it. `next` and `landed` are for the dripper: which
 * stage the pour is on, and how many of the stages before the last it came to rest in.
 */
export type Cup = {
  temp: Temp; dripper: boolean; shots: number; machine?: 'brewer' | 'twin';
  poured: Readonly<Record<LiquidId, number>>; pumps: Readonly<Record<SyrupId, number>>;
  next: number; landed: number; art: Art | null; lid: boolean;
};
export type Stars = 0 | 1 | 2 | 3;
/** `art` says the tip has a poured heart in it, and `streak` how many coins of it are for perfect cups in a row. */
export type Verdict = { misses: readonly Mark[]; stars: Stars; tip: number; art: boolean; streak: number };

export const fillOf = (cup: Cup) => cup.shots * T.shot + liquidIds.reduce((sum, liquid) => sum + cup.poured[liquid], 0);
export const spilled = (cup: Cup) => fillOf(cup) > T.full;
/** The lines this cup's pour should stop at, in order. */
export const linesOf = (cup: Cup): readonly number[] => cup.dripper ? T.stages : [T.line];
/** Which of the cup's lines the drink is heading for: the lowest it has not gone past. The last, once it is past them all. */
export function heading(cup: Cup) {
  const lines = linesOf(cup), fill = fillOf(cup), at = lines.findIndex(line => fill <= line + T.band);
  return at < 0 ? lines.length - 1 : Math.max(at, Math.min(cup.next, lines.length - 1));
}

/** Whether the kiosk with `count` tools has `tool`. */
export const hasTool = (count: number, tool: ToolId) => tools.findIndex(entry => entry.id === tool) < count;
/** What the kiosk with `count` tools can serve, oldest first. */
export const menuOf = (count: number): readonly DrinkId[] => drinkIds.filter(id => { const { needs } = drinkOf(id); return !needs || hasTool(count, needs); });

/** The one liquid in the cup, or null when there is none or more than one. */
const liquidOf = (cup: Cup) => { const inside = liquidIds.filter(liquid => cup.poured[liquid] > 0); return inside.length === 1 ? inside[0] : null; };
/** Whether what is in the cup is `drink`, whatever the count of shots and pumps: the right liquid alone, through the dripper or not. */
const makes = (cup: Cup, drink: DrinkId) => { const recipe = drinkOf(drink); return liquidOf(cup) === recipe.liquid && cup.dripper === !!recipe.dripper; };
/** What a barista would call the cup on the bench, or null while it is nothing on the menu. */
export function madeAs(cup: Cup): DrinkId | null {
  const flavour = syrupIds.filter(syrup => syrup !== 'sugar' && cup.pumps[syrup] > 0);
  if (flavour.length > 1) return null;
  return drinkIds.find(id => {
    const recipe = drinkOf(id);
    return makes(cup, id) && recipe.syrup === (flavour[0] ?? 'sugar') && (cup.shots > 0) === recipe.shots.some(count => count > 0);
  }) ?? null;
}

/** How a cup measures up against what was asked. The marks come in the order a barista would check them. `streak` is how many perfect cups came just before. */
export function judge(order: Order, cup: Cup, patience: number, waited: number, streak = 0, band: number = T.band): Verdict {
  const recipe = drinkOf(order.drink);
  if (!makes(cup, order.drink)) return { misses: ['drink'], stars: 0, tip: 0, art: false, streak: 0 };
  const misses: Mark[] = [];
  if (cup.temp !== order.temp) misses.push('temp');
  if (cup.shots !== order.shots) misses.push('shots');
  if (cup.pumps[recipe.syrup] !== order.pumps) misses.push('pumps');
  if (syrupIds.some(syrup => syrup !== recipe.syrup && cup.pumps[syrup] > 0)) misses.push('flavour');
  if (Math.abs(fillOf(cup) - T.line) > band) misses.push('fill');
  if (cup.dripper && cup.landed < T.stages.length - 1) misses.push('brew');
  if (!cup.lid) misses.push('lid');
  if (waited > patience) misses.push('wait');
  const stars = Math.max(1, 3 - misses.length) as 1 | 2 | 3;
  const art = !!recipe.art && order.temp === 'hot' && cup.temp === 'hot' && cup.art === 2;
  const run = stars === 3 ? Math.min(streak, T.streakMax) * T.streakTip : 0;
  return { misses, stars, tip: Math.round(recipe.price * T.tip[stars]) + (art ? T.artTip : 0) + run, art, streak: run };
}

/**
 * One guest of a day's plan: who, the cups they ask for, when in steps they come up the street, and the cash they pay
 * with (0 is a card).
 */
export type Arrival = { guest: GuestId; orders: readonly Order[]; at: number; cash: number; rush: boolean;
  /** A pest wants it now and has half the patience. A bonk on the head calms them, and they tip nothing. */
  pest: boolean };
/** How long this guest will stand at the window before waiting counts against their cups: longer for more cups, and under an awning; a pest half as long, until bonked. */
export const patienceOf = (arrival: Arrival, owned: readonly UpgradeId[] = [], bonked = false) =>
  guests[arrival.guest].patience * (1 + T.more * (arrival.orders.length - 1)) * (owned.includes('awning') ? upgrades.awning.patience : 1) * (arrival.pest && !bonked ? T.pestPatience : 1);
/** How far either side of the line still counts as filled to it, with what the kiosk owns. */
export const bandOf = (owned: readonly UpgradeId[]) => T.band + (owned.includes('guide') ? upgrades.guide.band : 0);
/** How many perfect cups in a row set off a fever. */
export const feverOf = (owned: readonly UpgradeId[]) => T.feverAt - (owned.includes('lights') ? upgrades.lights.fever : 0);
/** The step the window shuts at: some time after the last guest of the day sets out. */
export const closesAt = (plan: readonly Arrival[]) => (plan[plan.length - 1]?.at ?? 0) + T.grace * T.hz;

/** A stream of numbers from 0 up to 1, the same for the same start. */
function rolls(start: number) {
  let state = start;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a resident behind the counter is doing: ready, fetching what they keep for `left` more steps, or napping for at most `left` more. */
export type Hand = { job: 'beans' | 'milk'; doing: 'ready' | 'fetching' | 'napping'; left: number };
/** When, in steps after opening, resident `who` nods off. */
export type Nap = { who: number; at: number };
export type Stock = { beans: number; milk: number };
const crewAtOpening: readonly Hand[] = [{ job: 'beans', doing: 'ready', left: 0 }, { job: 'milk', doing: 'ready', left: 0 }];
const fullStock: Stock = { beans: T.beans, milk: T.milk };
/** When each resident naps on `day`, drawn from the seed, in the order they come. */
export function napsOf(seed: number, day: number, shuts: number): readonly Nap[] {
  if (day < T.napFrom) return [];
  const roll = rolls((seed ^ Math.imul(day, 0xC2B2AE35)) | 0), count = T.naps + (day >= T.napsMoreFrom ? 1 : 0), [from, to] = T.napWindow, naps: Nap[] = [];
  for (let who = 0; who < crewAtOpening.length; who++) for (let at = 0; at < count; at++) naps.push({ who, at: Math.max(1, Math.floor((from + roll() * (to - from)) * shuts)) });
  return naps.sort((a, b) => a.at - b.at || a.who - b.who);
}

/**
 * Who comes on `day` to a kiosk with `tools` tools, for the game of `seed`. The first guest of the first day asks for
 * the plainest cup there is; on later days the first asks for the newest thing on the menu.
 */
export function planDay(seed: number, day: number, toolCount: number, twin = false): readonly Arrival[] {
  const roll = rolls((seed ^ Math.imul(day, 0x9E3779B1)) | 0);
  // Who is a pest comes from a stream of its own, so the rest of the day is drawn as it was before there were pests.
  const temper = rolls((seed ^ Math.imul(day, 0x85EBCA6B)) | 0);
  const pick = <Item>(from: readonly Item[]) => from[Math.floor(roll() * from.length)];
  const { guests: base, hot } = dayAt(day), menu = menuOf(toolCount), plan: Arrival[] = [];
  const extra = twin && day >= T.rushFrom ? T.twinRushGuests : 0, count = base + extra;
  let at = 3, last: GuestId | null = null;
  const rushing = (index: number) => day >= T.rushFrom && index >= Math.floor(base * T.rush[0]) && index < Math.ceil(base * T.rush[1]) + extra;
  for (let index = 0; index < count; index++) {
    const drink = index > 0 ? pick(menu) : day === 1 ? menu[0] : menu[menu.length - 1], recipe = drinkOf(drink);
    const temp = recipe.temps.length === 1 ? recipe.temps[0] : roll() < hot ? 'hot' : 'iced';
    const plain = day === 1 && index === 0;
    const orders: Order[] = [{ drink, temp: plain ? 'hot' : temp, shots: plain ? recipe.shots[0] : pick(recipe.shots), pumps: plain ? 0 : pick(recipe.pumps) }];
    const guest: GuestId = pick(guestIds.filter(id => id !== last));
    const paid = roll();
    // The first guest of a day shows the day's one new thing, and nothing else is new about them.
    const many = index > 0 && day >= T.multiFrom ? roll() : 1, cups = many < (day >= 4 ? 0.1 : 0) ? 3 : many < T.multi ? 2 : 1;
    while (orders.length < cups) {
      const more = pick(menu), row = drinkOf(more);
      orders.push({ drink: more, temp: row.temps.length === 1 ? row.temps[0] : roll() < hot ? 'hot' : 'iced', shots: pick(row.shots), pumps: pick(row.pumps) });
    }
    if (index === 0 && twin) orders.push({ drink: 'latte', temp: hot >= 0.5 ? 'hot' : 'iced', shots: 1, pumps: 0 });
    const price = orders.reduce((sum, order) => sum + drinkOf(order.drink).price, 0), note = Math.ceil((price + 1) / 100) * 100;
    const cash = plain || paid < 0.35 ? 0 : paid < 0.5 ? price : paid < 0.9 ? note : note + 100;
    plan.push({ guest, orders, at: at * T.hz, cash, rush: rushing(index), pest: index > 0 && day >= T.pestFrom && temper() < T.pest });
    last = guest;
    // In the rush the next guest is close behind, and after it the street is quiet for a while.
    const serialCups = orders.length - (twin && sideOrder(orders) ? 2 : 1);
    at += Math.round((T.gap + Math.floor(roll() * T.spread)) * (rushing(index + 1) ? T.rushGap : 1)) + serialCups * T.extra + (rushing(index) && !rushing(index + 1) ? T.calm : 0);
  }
  return plan;
}
/** What the day must take in to count as made. */
const goalOf = (plan: readonly Arrival[], day: number) =>
  Math.round(plan.reduce((sum, arrival) => sum + arrival.orders.reduce((cups, order) => cups + drinkOf(order.drink).price, 0), 0) * Math.min(T.goalMax, T.goal + overtime(day) * T.goalStep) / 5) * 5;

export type Guest = {
  /** Which of the day's arrivals this is. */
  index: number;
  /** Steps at the front of the line. Negative while they step up to the window. */
  waited: number;
  /** Has been bonked on the head: a pest who has calmed down. */
  bonked: boolean;
};
/** One guest who has come and gone. `cup` is null for a guest who gave up waiting and left with nothing. `paid` is what went into the till. */
export type Served = { day: number; guest: GuestId; order: Order; cup: Cup | null; waited: number; verdict: Verdict; paid: number; cashier?: true };
const WALKED: Verdict = { misses: ['wait'], stars: 0, tip: 0, art: false, streak: 0 };
const BONKED: Verdict = { misses: ['bonk'], stars: 0, tip: 0, art: false, streak: 0 };
/**
 * What rides through every stage of the game: the till, how many tools the kiosk has, perfect cups in a row, days that
 * made their goal, and the upgrades bought. `till` is all that was ever taken in; `spent` is what the upgrades cost, so
 * what is left to spend is the one less the other.
 */
export type Book = { seed: number; till: number; tools: number; streak: number; met: number; log: readonly Served[]; owned: readonly UpgradeId[]; spent: number };
/** What is in the till to spend. */
export const purseOf = (book: Book) => book.till - book.spent;
/** A cup that is made and set aside for the order it is for, in the carrier of the guest at the window. */
export type Made = { order: Order; cup: Cup };
/**
 * The guest at the window is paying for the cups they took: what they handed over (0 for a card), and the change
 * counted out so far. `short` is set once change was handed over that came short, and the guest asked for the rest.
 */
export type Paying = { served: readonly Served[]; cash: number; given: number; short: boolean };
/** What the cups come to: nobody pays for one they did not ask for. */
export const billOf = (served: readonly Served[]) => served.reduce((sum, cup) => sum + (cup.verdict.stars > 0 ? drinkOf(cup.order.drink).price : 0), 0);
/** The change still owed. */
export const owed = (paying: Paying) => (paying.cash ? paying.cash - billOf(paying.served) : 0) - paying.given;

export type Shift =
  | { stage: 'opening'; day: number; book: Book; plan: readonly Arrival[]; goal: number }
  | {
    stage: 'serving'; day: number; book: Book; plan: readonly Arrival[]; goal: number;
    /** Whole steps since the window opened. */
    clock: number;
    /** How many of the day's arrivals have come up the street. */
    arrived: number;
    /** Front of the line is at the window. */
    line: readonly Guest[];
    cup: Cup | null;
    /** The cups made and set aside, by which of the day's arrivals they are for. */
    trays: Readonly<Record<number, readonly Made[]>>;
    secondBar: { made: Made; left: number } | null;
    paying: Paying | null;
    /** Steps left of a fever, 0 when there is none. */
    fever: number;
    /** What is left on the bench to make cups with, the residents who keep it, and when they nap today. */
    stock: Stock;
    crew: readonly Hand[];
    naps: readonly Nap[];
  }
  /** `won` is the tool the day's takings have earned, if they made the goal and there is one left to earn. */
  | { stage: 'closing'; day: number; book: Book; goal: number; sales: number; won: ToolId | null }
  /** The window is shut for good. `day` is the last day it was open. */
  | { stage: 'done'; day: number; book: Book };
type Serving = Extract<Shift, { stage: 'serving' }>;

function trayWith(shift: Serving, made: Made): Serving {
  const index = shift.line[0].index;
  return { ...shift, trays: { ...shift.trays, [index]: [...(shift.trays[index] ?? []), made] } };
}

export function ordersAtBench(shift: Serving): Order[] {
  const front = shift.line[0];
  if (!front || front.waited < 0 || shift.paying) return [];
  const left = wanting(shift.plan[front.index], shift.trays[front.index] ?? []);
  const pending = shift.secondBar?.made.order;
  return pending ? left.filter(order => order !== pending) : left;
}

/** The orders of `arrival` that have no cup yet. */
export function wanting(arrival: Arrival, made: readonly Made[]): Order[] {
  const left = [...arrival.orders];
  for (const { order } of made) { const at = left.indexOf(order); if (at >= 0) left.splice(at, 1); }
  return left;
}
/** Which of `orders` the cup is nearest to: the one it would earn the most stars for, and miss the least of. */
export function matchOf(orders: readonly Order[], cup: Cup) {
  let best = 0, score = -1;
  orders.forEach((order, at) => { const { stars, misses } = judge(order, cup, 1, 0); const here = stars * 10 - misses.length; if (here > score) { score = here; best = at; } });
  return best;
}
/** A lull: nobody in the line and no cup on the bench. The page runs the clock faster through one. */
export const lull = (shift: Serving) => !shift.line.length && !shift.cup;

export type Move =
  | { action: 'open' }
  | { action: 'brew' }
  | { action: 'delegate' }
  /** Takes a cup: paper for hot, clear with ice in it for iced. */
  | { action: 'cup'; temp: Temp }
  /** Sets the dripper on the empty cup, or takes it off. */
  | { action: 'dripper' }
  | { action: 'shot' }
  /** Pours `amount` of a hundred more of `liquid` into the cup. */
  | { action: 'pour'; liquid: LiquidId; amount: number }
  /** The hand has come off the pour: the drink rests where it is. */
  | { action: 'rest' }
  | { action: 'pump'; syrup: SyrupId }
  | { action: 'art'; quality: Art }
  | { action: 'lid' }
  | { action: 'toss' }
  /** The cup goes to the guest at the window: into their carrier while they wait for more, and out of the window with the last. */
  | { action: 'hand' }
  /** Counts one coin of change out. Nothing stops a coin too many: the change is checked when it is handed over. */
  | { action: 'coin'; value: number }
  /** Hands the change counted out to the guest. Too little and they ask for the rest; too much is gone from the till. */
  | { action: 'change' }
  /** Takes the change counted so far back. */
  | { action: 'clear' }
  /** Takes a card, or cash that needs no change. */
  | { action: 'take' }
  | { action: 'tick'; steps: number }
  /** While the window is shut for the day: buys an upgrade with what is in the till. */
  | { action: 'buy'; upgrade: UpgradeId }
  | { action: 'next' }
  /** A squeaky hammer on the head of the guest at the window. A pest calms down and waits again from the start, but tips nothing; anyone else walks off. */
  | { action: 'bonk' }
  /** Wakes resident `who` from a nap. */
  | { action: 'nudge'; who: number };

const opening = (day: number, book: Book): Shift => { const plan = planDay(book.seed, day, book.tools, book.owned.includes('twin')); return { stage: 'opening', day, book, plan, goal: goalOf(plan, day) }; };
/** A new game. The page draws `seed`; the same seed gives the same guests asking for the same cups. */
export const startTogo = (seed: number): Shift => opening(1, { seed: seed | 0, till: 0, tools: 0, streak: 0, met: 0, log: [], owned: [], spent: 0 });

export const continues = (shift: Extract<Shift, { stage: 'closing' }>) => shift.day < days.length || shift.sales >= shift.goal;
export const servedOn = (book: Book, day: number) => book.log.filter(served => served.day === day);
const closing = (day: number, book: Book, goal: number): Shift => {
  const sales = servedOn(book, day).reduce((sum, served) => sum + served.paid, 0);
  return { stage: 'closing', day, book, goal, sales, won: sales >= goal && book.tools < tools.length ? tools[book.tools].id : null };
};

const none = <Key extends string>(keys: readonly Key[]) => Object.fromEntries(keys.map(key => [key, 0])) as Record<Key, number>;
const untouched = (cup: Cup) => fillOf(cup) === 0 && syrupIds.every(syrup => cup.pumps[syrup] === 0);

/** Where the drink has come to rest, for a pour in stages: in a stage's band it lands there, and short of one it has still left the ones below behind. */
function rest(cup: Cup): Cup {
  const lines = linesOf(cup), fill = fillOf(cup), at = lines.findIndex(line => fill <= line + T.band);
  if (at < 0 || at < cup.next) return cup;
  if (fill < lines[at] - T.band) return at === cup.next ? cup : { ...cup, next: at };
  return { ...cup, next: at + 1, landed: cup.landed + (at < lines.length - 1 ? 1 : 0) };
}

/** What a move does to the cup on the bench of a kiosk with `count` tools. A move that cannot be made gives back the very cup it was given. */
function bench(cup: Cup | null, move: Move, count: number): Cup | null {
  if (move.action === 'cup') return cup || (move.temp !== 'hot' && move.temp !== 'iced') ? cup : { temp: move.temp, dripper: false, shots: 0, poured: none(liquidIds), pumps: none(syrupIds), next: 0, landed: 0, art: null, lid: false };
  if (!cup) return cup;
  if (move.action === 'toss') return null;
  if (spilled(cup)) return cup;
  switch (move.action) {
    case 'dripper': return untouched(cup) && hasTool(count, 'dripper') ? { ...cup, dripper: !cup.dripper } : cup;
    // The dripper sits where the spouts would go.
    case 'shot': return !cup.lid && !cup.dripper && cup.shots < T.shots ? { ...cup, shots: cup.shots + 1 } : cup;
    case 'pour': {
      const { liquid, amount } = move;
      if (cup.lid || !liquidIds.includes(liquid) || !Number.isInteger(amount) || amount < 1 || amount > T.full) return cup;
      if (liquid === 'brew' && !hasTool(count, 'tap') || cup.dripper && liquid !== 'water') return cup;
      return { ...cup, poured: { ...cup.poured, [liquid]: Math.min(cup.poured[liquid] + amount, T.spillCap) } };
    }
    case 'rest': return rest(cup);
    case 'pump': {
      const { syrup } = move;
      if (cup.lid || !syrupIds.includes(syrup) || cup.pumps[syrup] >= T.pumps || syrup !== 'sugar' && !hasTool(count, syrup)) return cup;
      return { ...cup, pumps: { ...cup.pumps, [syrup]: cup.pumps[syrup] + 1 } };
    }
    case 'art': return !cup.lid && cup.art === null && cup.temp === 'hot' && liquidOf(cup) === 'milk' && [0, 1, 2].includes(move.quality) ? { ...cup, art: move.quality } : cup;
    case 'lid': return fillOf(cup) > 0 ? { ...cup, lid: !cup.lid } : cup;
    default: return cup;
  }
}

/**
 * The front guest is gone, with their cups written down. `over` is change counted out past what was owed, which leaves
 * the till with them, and `slip` says the change was wrong before it was right; either ends the run of perfect cups. The
 * last guest of the day going closes the window.
 */
function leave(shift: Serving, served: readonly Served[], clock = shift.clock, arrived = shift.arrived, over = 0, slip = false): Shift {
  const before = shift.book.streak, streak = over || slip ? 0 : served.reduce((run, cup) => cup.verdict.stars === 3 ? run + 1 : 0, before);
  const written = over ? served.map((cup, at) => at === served.length - 1 ? { ...cup, paid: cup.paid - over } : cup) : served;
  const book: Book = { ...shift.book, till: shift.book.till + written.reduce((sum, cup) => sum + cup.paid, 0), streak, log: [...shift.book.log, ...written] };
  // Every `feverOf` perfect cups in a row set a fever going; a cup that is less ends it.
  const at = feverOf(shift.book.owned), fever = streak === 0 ? 0 : Math.floor(streak / at) > Math.floor(before / at) ? T.feverSteps : shift.fever;
  const line = shift.line.slice(1), gone = shift.line[0].index, trays = Object.fromEntries(Object.entries(shift.trays).filter(([index]) => Number(index) !== gone));
  // The day is over when the last arrival has gone, and not before: a quiet spell is not a closed window.
  if (!line.length && arrived === shift.plan.length) return closing(shift.day, book, shift.goal);
  return { ...shift, book, line, clock, arrived, trays, secondBar: null, paying: null, fever };
}

/** Closing time: everyone in `line` behind the window goes home with nothing, and what was made for them goes with the bin. */
function shut(shift: Serving, line: readonly Guest[]): Serving {
  const sent = line.slice(1).flatMap(guest => {
    const arrival = shift.plan[guest.index];
    return arrival.orders.map((order): Served => ({ day: shift.day, guest: arrival.guest, order, cup: null, waited: Math.max(0, guest.waited) / T.hz, verdict: WALKED, paid: 0 }));
  });
  const front = String(line[0].index);
  return { ...shift, book: { ...shift.book, log: [...shift.book.log, ...sent] }, trays: Object.fromEntries(Object.entries(shift.trays).filter(([index]) => index === front)) };
}

function tick(shift: Serving, steps: number): Shift {
  if (!Number.isInteger(steps) || steps < 1 || steps > T.tickMax) return shift;
  let now: Serving = shift;
  const shuts = closesAt(shift.plan);
  for (let step = 0; step < steps; step++) {
    let { clock, arrived, line } = now;
    clock++;
    if (now.fever) now = { ...now, fever: now.fever - 1 };
    // The residents behind the counter keep their own time, whatever happens at the window this step.
    now = staff({ ...now, clock });
    if (now.secondBar) {
      const { made, left } = now.secondBar;
      now = left > 1 ? { ...now, secondBar: { made, left: left - 1 } }
        : { ...trayWith(now, made), secondBar: null };
    }
    for (; arrived < now.plan.length && now.plan[arrived].at <= clock; arrived++) line = [...line, { index: arrived, waited: -T.walk, bonked: false }];
    // A guest who is paying has their cups, and waits for nothing.
    if (line.length && !now.paying) {
      const front = { ...line[0], waited: line[0].waited + 1 }, arrival = now.plan[front.index];
      line = [front, ...line.slice(1)];
      if (front.waited > patienceOf(arrival, now.book.owned, front.bonked) * T.leave * T.hz) {
        const lost = arrival.orders.map((order): Served => ({ day: now.day, guest: arrival.guest, order, cup: null, waited: front.waited / T.hz, verdict: WALKED, paid: 0 }));
        const gone = leave({ ...now, line }, lost, clock, arrived);
        if (gone.stage !== 'serving') return gone;
        now = gone;
        continue;
      }
    }
    // Closing time: the guest at the window is still served, and everyone behind them goes home with nothing.
    if (clock === shuts && line.length > 1) { now = shut(now, line); line = line.slice(0, 1); }
    now = { ...now, clock, arrived, line };
  }
  return now;
}

/** The residents behind the counter, one step on: one nods off on time, a nap or a fetch runs down, and a ready one fetches what has run low. */
function staff(shift: Serving): Serving {
  let { stock } = shift, changed = false;
  const crew = shift.crew.map((hand, who): Hand => {
    let next = hand;
    if (shift.naps.some(nap => nap.who === who && nap.at === shift.clock)) next = { ...next, doing: 'napping', left: T.napMax };
    else if (next.doing !== 'ready') {
      next = { ...next, left: next.left - 1 };
      if (next.left <= 0) {
        if (next.doing === 'fetching') stock = { ...stock, [next.job]: fullStock[next.job] };
        next = { ...next, doing: 'ready', left: 0 };
      }
    }
    if (next.doing === 'ready' && stock[next.job] < (next.job === 'beans' ? T.beansLow : T.milkLow) && stock[next.job] < fullStock[next.job]) next = { ...next, doing: 'fetching', left: T.fetch };
    if (next !== hand) changed = true;
    return next;
  });
  return changed || stock !== shift.stock ? { ...shift, crew, stock } : shift;
}

/** A bonk on the head of the guest at the window: a pest calms down and starts waiting again, anyone else walks off with nothing. */
function bonk(shift: Serving): Shift {
  const front = shift.line[0];
  if (shift.paying || !front || front.waited < 0) return shift;
  const arrival = shift.plan[front.index];
  if (arrival.pest && !front.bonked) return { ...shift, line: [{ ...front, waited: 0, bonked: true }, ...shift.line.slice(1)] };
  const lost = arrival.orders.map((order): Served => ({ day: shift.day, guest: arrival.guest, order, cup: null, waited: Math.max(0, front.waited) / T.hz, verdict: BONKED, paid: 0 }));
  return leave(shift, lost);
}

/** Resident `who` wakes from a nap, and fetches what has run low on the next step. */
function nudge(shift: Serving, who: number): Shift {
  const hand = shift.crew[who];
  if (!Number.isInteger(who) || !hand || hand.doing !== 'napping') return shift;
  return { ...shift, crew: shift.crew.map((each, at) => at === who ? { ...each, doing: 'ready', left: 0 } : each) };
}

/** The bench's own moves, with what is left on it: a shot takes a shot of beans, and milk pours only while there is milk. */
function make(shift: Serving, move: Move): Serving {
  const { stock } = shift;
  if (move.action === 'shot' && stock.beans < 1) return shift;
  const pour = move.action === 'pour' && move.liquid === 'milk' ? (stock.milk < 1 ? null : { ...move, amount: Math.min(move.amount, stock.milk) }) : move;
  if (!pour) return shift;
  const before = shift.cup, cup = bench(before, pour, shift.book.tools);
  if (cup === before) return shift;
  const used = { beans: cup && before ? cup.shots - before.shots : 0, milk: cup && before ? cup.poured.milk - before.poured.milk : 0 };
  return { ...shift, cup, stock: used.beans || used.milk ? { beans: stock.beans - used.beans, milk: stock.milk - used.milk } : stock };
}

const sideOrder = (orders: readonly Order[]) => orders.slice(1).find(order => !drinkOf(order.drink).dripper);

type Job = { action: 'brew' | 'delegate'; order: Order; blocked: 'busy' | 'beans' | 'milk' | null };

export function machineJob(shift: Serving): Job | null {
  const { book, cup, crew, stock } = shift;
  if (!book.owned.includes('brewer')) return null;
  const left = ordersAtBench(shift);
  let order: Order | undefined;
  if (cup) {
    order = left[0];
    if (!order || order.temp !== cup.temp || cup.dripper || !untouched(cup) || drinkOf(order.drink).dripper) return null;
  } else {
    if (!book.owned.includes('twin') || shift.secondBar || !left.length || shift.trays[shift.line[0].index]?.length) return null;
    order = sideOrder(left);
    if (!order) return null;
  }
  const blocked = !cup && crew[1].doing !== 'ready' ? 'busy'
    : stock.beans < order.shots ? 'beans'
    : drinkOf(order.drink).liquid === 'milk' && stock.milk < T.line - order.shots * T.shot ? 'milk' : null;
  return { action: cup ? 'brew' : 'delegate', order, blocked };
}

function prepare(shift: Serving, action: Job['action']): Serving {
  const job = machineJob(shift);
  if (!job || job.blocked || job.action !== action) return shift;
  const { order } = job, recipe = drinkOf(order.drink);
  let working = shift;
  if (action === 'delegate') working = make(working, { action: 'cup', temp: order.temp });
  for (let i = 0; i < order.shots; i++) working = make(working, { action: 'shot' });
  working = make(working, { action: 'pour', liquid: recipe.liquid, amount: T.line - order.shots * T.shot });
  working = make(working, { action: 'rest' });
  if (action === 'brew') return { ...working, cup: { ...working.cup!, machine: 'brewer' } };
  for (let i = 0; i < order.pumps; i++) working = make(working, { action: 'pump', syrup: recipe.syrup });
  working = make(working, { action: 'lid' });
  const cup: Cup = { ...working.cup!, machine: 'twin' };
  return { ...shift, stock: working.stock, secondBar: { made: { order, cup }, left: T.secondBarSteps } };
}

function settle(shift: Serving): Shift {
  const front = shift.line[0], arrival = shift.plan[front.index], waited = front.waited / T.hz, { owned } = shift.book, patience = patienceOf(arrival, owned, front.bonked);
  // A fever doubles the tip, and the neon sign adds to it. A pest who had to be bonked tips nothing at all.
  const boost = front.bonked ? 0 : (shift.fever ? T.feverTip : 1) * (owned.includes('neon') ? upgrades.neon.tip : 1);
  let streak = shift.book.streak;
  const served = (shift.trays[front.index] ?? []).map(({ order, cup }): Served => {
    const judged = judge(order, cup, patience, waited, streak, bandOf(owned)), verdict = boost === 1 ? judged : { ...judged, tip: Math.round(judged.tip * boost) };
    streak = verdict.stars === 3 ? streak + 1 : 0;
    return { day: shift.day, guest: arrival.guest, order, cup, waited, verdict, paid: verdict.stars > 0 ? drinkOf(order.drink).price + verdict.tip : 0 };
  });
  if (billOf(served) === 0) return leave(shift, served);
  if (owned.includes('cashier') && shift.crew[0].doing === 'ready') {
    served[0].cashier = true;
    return leave(shift, served);
  }
  return { ...shift, paying: { served, cash: arrival.cash, given: 0, short: false } };
}

/** The cup on the bench goes to the guest at the window: into their carrier, and out of the window with the last of their cups. */
function hand(shift: Serving): Shift {
  const { cup, line, paying } = shift, front = line[0];
  if (paying || !cup || fillOf(cup) === 0 || spilled(cup) || !front || front.waited < 0) return shift;
  const left = ordersAtBench(shift);
  if (!left.length || (shift.secondBar && left.length === 1)) return shift;
  const set = trayWith({ ...shift, cup: null }, { order: left[matchOf(left, cup)], cup });
  return left.length === 1 ? settle(set) : set;
}

function pay(shift: Serving, move: Move): Shift {
  const { paying } = shift;
  if (!paying) return shift;
  const due = owed(paying);
  switch (move.action) {
    // No more change can be counted out than the cash that was handed over.
    case 'coin': return (T.coins as readonly number[]).includes(move.value) && paying.cash && paying.given + move.value <= paying.cash ? { ...shift, paying: { ...paying, given: paying.given + move.value } } : shift;
    case 'clear': return paying.given ? { ...shift, paying: { ...paying, given: 0 } } : shift;
    case 'change': {
      if (!paying.cash || !paying.given) return shift;
      if (due === 0) return leave(shift, paying.served, shift.clock, shift.arrived, 0, paying.short);
      if (due < 0) return leave(shift, paying.served, shift.clock, shift.arrived, -due);
      return { ...shift, book: { ...shift.book, streak: 0 }, fever: 0, paying: { ...paying, short: true } };
    }
    // A card, or cash that needs no change.
    case 'take': return paying.cash === 0 || paying.cash === billOf(paying.served) ? leave(shift, paying.served) : shift;
    default: return shift;
  }
}

/** One move of the shift. A move that cannot be made now returns the very shift it was given. */
export function stepTogo(shift: Shift, move: Move): Shift {
  switch (shift.stage) {
    case 'opening': return move.action === 'open' ? {
      stage: 'serving', day: shift.day, book: shift.book, plan: shift.plan, goal: shift.goal, clock: 0, arrived: 0, line: [], cup: null, trays: {}, secondBar: null, paying: null, fever: 0,
      stock: fullStock, crew: crewAtOpening, naps: napsOf(shift.book.seed, shift.day, closesAt(shift.plan)),
    } : shift;
    case 'closing': {
      if (move.action === 'buy') {
        const { upgrade } = move, { book } = shift;
        if (!continues(shift) || !canBuy(book.owned, purseOf(book), upgrade)) return shift;
        return { ...shift, book: { ...book, owned: [...book.owned, upgrade], spent: book.spent + upgrades[upgrade].price } };
      }
      if (move.action !== 'next') return shift;
      const book: Book = { ...shift.book, tools: shift.book.tools + (shift.won ? 1 : 0), met: shift.book.met + (shift.sales >= shift.goal ? 1 : 0) };
      // The season is five days whatever they take. After it the window stays open only while each day makes its goal.
      return continues(shift) ? opening(shift.day + 1, book) : { stage: 'done', day: shift.day, book };
    }
    case 'done': return shift;
    case 'serving':
      if (move.action === 'tick') return tick(shift, move.steps);
      if (move.action === 'hand') return hand(shift);
      if (move.action === 'nudge') return nudge(shift, move.who);
      if (move.action === 'bonk') return bonk(shift);
      if (move.action === 'coin' || move.action === 'clear' || move.action === 'change' || move.action === 'take') return pay(shift, move);
      // The hands are on the till while a guest pays.
      if (shift.paying) return shift;
      if (move.action === 'brew' || move.action === 'delegate') return prepare(shift, move.action);
      return make(shift, move);
  }
}
