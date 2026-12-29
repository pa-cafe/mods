import { dayAt, days, overtime } from '../days.ts';
import { drinkIds, drinkOf, liquidIds, syrupIds, tools, type DrinkId, type LiquidId, type Order, type SyrupId, type ToolId } from '../drinks.ts';
import { guestIds, guests, type GuestId } from '../guests.ts';
import type { Mark, Temp } from '../types.ts';
import { upgradeIds, upgrades, type UpgradeId } from '../upgrades.ts';

export const TOGO_VERSION = 5;

export const togoTuning = {
  hz: 10,
  full: 100,
  spillCap: 150,
  line: 85,
  stages: [30, 58, 85],
  band: 7,
  shot: 6, shots: 4, pumps: 4,
  walk: 12,
  leave: 2,
  tickMax: 600,
  lullRate: 3,
  tip: [0, 0.05, 0.2, 0.5],
  artTip: 10,
  streakTip: 3, streakMax: 5,
  goal: 1.1,
  goalStep: 0.05, goalMax: 1.45,
  multiFrom: 2, multi: 0.28,
  extra: 8, more: 0.6,
  coins: [100, 10, 5],
  gap: 11, spread: 6,
  feverAt: 4, feverSteps: 100, feverTip: 2,
  rushFrom: 2, rush: [0.4, 0.7], rushGap: 0.45,
  calm: 25,
  grace: 35,
  pestFrom: 2, pest: 0.18, pestPatience: 0.5,
  beans: 12, beansLow: 3, milk: 320, milkLow: 90,
  fetch: 60,
  napFrom: 2, naps: 1, napsMoreFrom: 4, napWindow: [0.15, 0.75], napMax: 300,
} as const;
const T = togoTuning;

export type Art = 0 | 1 | 2;

export type Cup = {
  temp: Temp; dripper: boolean; shots: number;
  poured: Readonly<Record<LiquidId, number>>; pumps: Readonly<Record<SyrupId, number>>;
  next: number; landed: number; art: Art | null; lid: boolean;
};
export type Stars = 0 | 1 | 2 | 3;

export type Verdict = { misses: readonly Mark[]; stars: Stars; tip: number; art: boolean; streak: number };

export const fillOf = (cup: Cup) => cup.shots * T.shot + liquidIds.reduce((sum, liquid) => sum + cup.poured[liquid], 0);
export const spilled = (cup: Cup) => fillOf(cup) > T.full;

export const linesOf = (cup: Cup): readonly number[] => cup.dripper ? T.stages : [T.line];

export function heading(cup: Cup) {
  const lines = linesOf(cup), fill = fillOf(cup), at = lines.findIndex(line => fill <= line + T.band);
  return at < 0 ? lines.length - 1 : Math.max(at, Math.min(cup.next, lines.length - 1));
}

export const hasTool = (count: number, tool: ToolId) => tools.findIndex(entry => entry.id === tool) < count;

export const menuOf = (count: number): readonly DrinkId[] => drinkIds.filter(id => { const { needs } = drinkOf(id); return !needs || hasTool(count, needs); });

const liquidOf = (cup: Cup) => { const inside = liquidIds.filter(liquid => cup.poured[liquid] > 0); return inside.length === 1 ? inside[0] : null; };

const makes = (cup: Cup, drink: DrinkId) => { const recipe = drinkOf(drink); return liquidOf(cup) === recipe.liquid && cup.dripper === !!recipe.dripper; };

export function madeAs(cup: Cup): DrinkId | null {
  const flavour = syrupIds.filter(syrup => syrup !== 'sugar' && cup.pumps[syrup] > 0);
  if (flavour.length > 1) return null;
  return drinkIds.find(id => {
    const recipe = drinkOf(id);
    return makes(cup, id) && recipe.syrup === (flavour[0] ?? 'sugar') && (cup.shots > 0) === recipe.shots.some(count => count > 0);
  }) ?? null;
}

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

export type Arrival = { guest: GuestId; orders: readonly Order[]; at: number; cash: number; rush: boolean;
  pest: boolean };

export const patienceOf = (arrival: Arrival, owned: readonly UpgradeId[] = [], bonked = false) =>
  guests[arrival.guest].patience * (1 + T.more * (arrival.orders.length - 1)) * (owned.includes('awning') ? upgrades.awning.patience : 1) * (arrival.pest && !bonked ? T.pestPatience : 1);

export const bandOf = (owned: readonly UpgradeId[]) => T.band + (owned.includes('guide') ? upgrades.guide.band : 0);

export const feverOf = (owned: readonly UpgradeId[]) => T.feverAt - (owned.includes('lights') ? upgrades.lights.fever : 0);

export const closesAt = (plan: readonly Arrival[]) => (plan[plan.length - 1]?.at ?? 0) + T.grace * T.hz;

function rolls(start: number) {
  let state = start;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export type Hand = { job: 'beans' | 'milk'; doing: 'ready' | 'fetching' | 'napping'; left: number };

export type Nap = { who: number; at: number };
export type Stock = { beans: number; milk: number };
const crewAtOpening: readonly Hand[] = [{ job: 'beans', doing: 'ready', left: 0 }, { job: 'milk', doing: 'ready', left: 0 }];
const fullStock: Stock = { beans: T.beans, milk: T.milk };

export function napsOf(seed: number, day: number, shuts: number): readonly Nap[] {
  if (day < T.napFrom) return [];
  const roll = rolls((seed ^ Math.imul(day, 0xC2B2AE35)) | 0), count = T.naps + (day >= T.napsMoreFrom ? 1 : 0), [from, to] = T.napWindow, naps: Nap[] = [];
  for (let who = 0; who < crewAtOpening.length; who++) for (let at = 0; at < count; at++) naps.push({ who, at: Math.max(1, Math.floor((from + roll() * (to - from)) * shuts)) });
  return naps.sort((a, b) => a.at - b.at || a.who - b.who);
}

export function planDay(seed: number, day: number, toolCount: number): readonly Arrival[] {
  const roll = rolls((seed ^ Math.imul(day, 0x9E3779B1)) | 0);
  const temper = rolls((seed ^ Math.imul(day, 0x85EBCA6B)) | 0);
  const pick = <Item>(from: readonly Item[]) => from[Math.floor(roll() * from.length)];
  const { guests: count, hot } = dayAt(day), menu = menuOf(toolCount), plan: Arrival[] = [];
  let at = 3, last: GuestId | null = null;
  const rushing = (index: number) => day >= T.rushFrom && index >= Math.floor(count * T.rush[0]) && index < Math.ceil(count * T.rush[1]);
  for (let index = 0; index < count; index++) {
    const drink = index > 0 ? pick(menu) : day === 1 ? menu[0] : menu[menu.length - 1], recipe = drinkOf(drink);
    const temp = recipe.temps.length === 1 ? recipe.temps[0] : roll() < hot ? 'hot' : 'iced';
    const plain = day === 1 && index === 0;
    const orders: Order[] = [{ drink, temp: plain ? 'hot' : temp, shots: plain ? recipe.shots[0] : pick(recipe.shots), pumps: plain ? 0 : pick(recipe.pumps) }];
    const guest: GuestId = pick(guestIds.filter(id => id !== last));
    const paid = roll();

    const many = index > 0 && day >= T.multiFrom ? roll() : 1, cups = many < (day >= 4 ? 0.1 : 0) ? 3 : many < T.multi ? 2 : 1;
    while (orders.length < cups) {
      const more = pick(menu), row = drinkOf(more);
      orders.push({ drink: more, temp: row.temps.length === 1 ? row.temps[0] : roll() < hot ? 'hot' : 'iced', shots: pick(row.shots), pumps: pick(row.pumps) });
    }
    const price = orders.reduce((sum, order) => sum + drinkOf(order.drink).price, 0), note = Math.ceil((price + 1) / 100) * 100;
    const cash = plain || paid < 0.35 ? 0 : paid < 0.5 ? price : paid < 0.9 ? note : note + 100;
    plan.push({ guest, orders, at: at * T.hz, cash, rush: rushing(index), pest: index > 0 && day >= T.pestFrom && temper() < T.pest });
    last = guest;

    at += Math.round((T.gap + Math.floor(roll() * T.spread)) * (rushing(index + 1) ? T.rushGap : 1)) + (cups - 1) * T.extra + (rushing(index) && !rushing(index + 1) ? T.calm : 0);
  }
  return plan;
}

const goalOf = (plan: readonly Arrival[], day: number) =>
  Math.round(plan.reduce((sum, arrival) => sum + arrival.orders.reduce((cups, order) => cups + drinkOf(order.drink).price, 0), 0) * Math.min(T.goalMax, T.goal + overtime(day) * T.goalStep) / 5) * 5;

export type Guest = {
  index: number;
  waited: number;
  bonked: boolean;
};

export type Served = { day: number; guest: GuestId; order: Order; cup: Cup | null; waited: number; verdict: Verdict; paid: number };
const WALKED: Verdict = { misses: ['wait'], stars: 0, tip: 0, art: false, streak: 0 };
const BONKED: Verdict = { misses: ['bonk'], stars: 0, tip: 0, art: false, streak: 0 };

export type Book = { seed: number; till: number; tools: number; streak: number; met: number; log: readonly Served[]; owned: readonly UpgradeId[]; spent: number };

export const purseOf = (book: Book) => book.till - book.spent;

export type Made = { order: Order; cup: Cup };

export type Paying = { served: readonly Served[]; cash: number; given: number; short: boolean };

export const billOf = (served: readonly Served[]) => served.reduce((sum, cup) => sum + (cup.verdict.stars > 0 ? drinkOf(cup.order.drink).price : 0), 0);

export const owed = (paying: Paying) => (paying.cash ? paying.cash - billOf(paying.served) : 0) - paying.given;

export type Shift =
  | { stage: 'opening'; day: number; book: Book; plan: readonly Arrival[]; goal: number }
  | {
    stage: 'serving'; day: number; book: Book; plan: readonly Arrival[]; goal: number;

    clock: number;

    arrived: number;

    line: readonly Guest[];
    cup: Cup | null;

    trays: Readonly<Record<number, readonly Made[]>>;
    paying: Paying | null;

    fever: number;

    stock: Stock;
    crew: readonly Hand[];
    naps: readonly Nap[];
  }
  | { stage: 'closing'; day: number; book: Book; goal: number; sales: number; won: ToolId | null }
  | { stage: 'done'; day: number; book: Book };
type Serving = Extract<Shift, { stage: 'serving' }>;

export function wanting(arrival: Arrival, made: readonly Made[]): Order[] {
  const left = [...arrival.orders];
  for (const { order } of made) { const at = left.indexOf(order); if (at >= 0) left.splice(at, 1); }
  return left;
}

export function matchOf(orders: readonly Order[], cup: Cup) {
  let best = 0, score = -1;
  orders.forEach((order, at) => { const { stars, misses } = judge(order, cup, 1, 0); const here = stars * 10 - misses.length; if (here > score) { score = here; best = at; } });
  return best;
}

export const lull = (shift: Serving) => !shift.line.length && !shift.cup;

export type Move =
  | { action: 'open' }
  | { action: 'cup'; temp: Temp }
  | { action: 'dripper' }
  | { action: 'shot' }
  | { action: 'pour'; liquid: LiquidId; amount: number }
  | { action: 'rest' }
  | { action: 'pump'; syrup: SyrupId }
  | { action: 'art'; quality: Art }
  | { action: 'lid' }
  | { action: 'toss' }
  | { action: 'hand' }
  | { action: 'coin'; value: number }
  | { action: 'change' }
  | { action: 'clear' }
  | { action: 'take' }
  | { action: 'tick'; steps: number }
  | { action: 'buy'; upgrade: UpgradeId }
  | { action: 'next' }
  | { action: 'bonk' }
  | { action: 'nudge'; who: number };

const opening = (day: number, book: Book): Shift => { const plan = planDay(book.seed, day, book.tools); return { stage: 'opening', day, book, plan, goal: goalOf(plan, day) }; };

export const startTogo = (seed: number): Shift => opening(1, { seed: seed | 0, till: 0, tools: 0, streak: 0, met: 0, log: [], owned: [], spent: 0 });

export const servedOn = (book: Book, day: number) => book.log.filter(served => served.day === day);
const closing = (day: number, book: Book, goal: number): Shift => {
  const sales = servedOn(book, day).reduce((sum, served) => sum + served.paid, 0);
  return { stage: 'closing', day, book, goal, sales, won: sales >= goal && book.tools < tools.length ? tools[book.tools].id : null };
};

const none = <Key extends string>(keys: readonly Key[]) => Object.fromEntries(keys.map(key => [key, 0])) as Record<Key, number>;
const untouched = (cup: Cup) => fillOf(cup) === 0 && syrupIds.every(syrup => cup.pumps[syrup] === 0);

function rest(cup: Cup): Cup {
  const lines = linesOf(cup), fill = fillOf(cup), at = lines.findIndex(line => fill <= line + T.band);
  if (at < 0 || at < cup.next) return cup;
  if (fill < lines[at] - T.band) return at === cup.next ? cup : { ...cup, next: at };
  return { ...cup, next: at + 1, landed: cup.landed + (at < lines.length - 1 ? 1 : 0) };
}

function bench(cup: Cup | null, move: Move, count: number): Cup | null {
  if (move.action === 'cup') return cup || (move.temp !== 'hot' && move.temp !== 'iced') ? cup : { temp: move.temp, dripper: false, shots: 0, poured: none(liquidIds), pumps: none(syrupIds), next: 0, landed: 0, art: null, lid: false };
  if (!cup) return cup;
  if (move.action === 'toss') return null;
  if (spilled(cup)) return cup;
  switch (move.action) {
    case 'dripper': return untouched(cup) && hasTool(count, 'dripper') ? { ...cup, dripper: !cup.dripper } : cup;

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

function leave(shift: Serving, served: readonly Served[], clock = shift.clock, arrived = shift.arrived, over = 0, slip = false): Shift {
  const before = shift.book.streak, streak = over || slip ? 0 : served.reduce((run, cup) => cup.verdict.stars === 3 ? run + 1 : 0, before);
  const written = over ? served.map((cup, at) => at === served.length - 1 ? { ...cup, paid: cup.paid - over } : cup) : served;
  const book: Book = { ...shift.book, till: shift.book.till + written.reduce((sum, cup) => sum + cup.paid, 0), streak, log: [...shift.book.log, ...written] };
  const at = feverOf(shift.book.owned), fever = streak === 0 ? 0 : Math.floor(streak / at) > Math.floor(before / at) ? T.feverSteps : shift.fever;
  const line = shift.line.slice(1), gone = shift.line[0].index, trays = Object.fromEntries(Object.entries(shift.trays).filter(([index]) => Number(index) !== gone));
  if (!line.length && arrived === shift.plan.length) return closing(shift.day, book, shift.goal);
  return { ...shift, book, line, clock, arrived, trays, paying: null, fever };
}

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

    now = staff({ ...now, clock });
    for (; arrived < now.plan.length && now.plan[arrived].at <= clock; arrived++) line = [...line, { index: arrived, waited: -T.walk, bonked: false }];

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

    if (clock === shuts && line.length > 1) { now = shut(now, line); line = line.slice(0, 1); }
    now = { ...now, clock, arrived, line };
  }
  return now;
}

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

function bonk(shift: Serving): Shift {
  const front = shift.line[0];
  if (shift.paying || !front || front.waited < 0) return shift;
  const arrival = shift.plan[front.index];
  if (arrival.pest && !front.bonked) return { ...shift, line: [{ ...front, waited: 0, bonked: true }, ...shift.line.slice(1)] };
  const lost = arrival.orders.map((order): Served => ({ day: shift.day, guest: arrival.guest, order, cup: null, waited: Math.max(0, front.waited) / T.hz, verdict: BONKED, paid: 0 }));
  return leave(shift, lost);
}

function nudge(shift: Serving, who: number): Shift {
  const hand = shift.crew[who];
  if (!Number.isInteger(who) || !hand || hand.doing !== 'napping') return shift;
  return { ...shift, crew: shift.crew.map((each, at) => at === who ? { ...each, doing: 'ready', left: 0 } : each) };
}

function make(shift: Serving, move: Move): Shift {
  const { stock } = shift;
  if (move.action === 'shot' && stock.beans < 1) return shift;
  const pour = move.action === 'pour' && move.liquid === 'milk' ? (stock.milk < 1 ? null : { ...move, amount: Math.min(move.amount, stock.milk) }) : move;
  if (!pour) return shift;
  const before = shift.cup, cup = bench(before, pour, shift.book.tools);
  if (cup === before) return shift;
  const used = { beans: cup && before ? cup.shots - before.shots : 0, milk: cup && before ? cup.poured.milk - before.poured.milk : 0 };
  return { ...shift, cup, stock: used.beans || used.milk ? { beans: stock.beans - used.beans, milk: stock.milk - used.milk } : stock };
}

function settle(shift: Serving): Shift {
  const front = shift.line[0], arrival = shift.plan[front.index], waited = front.waited / T.hz, { owned } = shift.book, patience = patienceOf(arrival, owned, front.bonked);
  const boost = front.bonked ? 0 : (shift.fever ? T.feverTip : 1) * (owned.includes('neon') ? upgrades.neon.tip : 1);
  let streak = shift.book.streak;
  const served = (shift.trays[front.index] ?? []).map(({ order, cup }): Served => {
    const judged = judge(order, cup, patience, waited, streak, bandOf(owned)), verdict = boost === 1 ? judged : { ...judged, tip: Math.round(judged.tip * boost) };
    streak = verdict.stars === 3 ? streak + 1 : 0;
    return { day: shift.day, guest: arrival.guest, order, cup, waited, verdict, paid: verdict.stars > 0 ? drinkOf(order.drink).price + verdict.tip : 0 };
  });
  if (billOf(served) === 0) return leave(shift, served);
  return { ...shift, paying: { served, cash: arrival.cash, given: 0, short: false } };
}

function hand(shift: Serving): Shift {
  const { cup, line, paying } = shift, front = line[0];
  if (paying || !cup || fillOf(cup) === 0 || spilled(cup) || !front || front.waited < 0) return shift;
  const index = front.index, arrival = shift.plan[index], made = shift.trays[index] ?? [], left = wanting(arrival, made);
  if (!left.length) return shift;
  const tray = [...made, { order: left[matchOf(left, cup)], cup }];
  const set: Serving = { ...shift, cup: null, trays: { ...shift.trays, [index]: tray } };
  return tray.length === arrival.orders.length ? settle(set) : set;
}

function pay(shift: Serving, move: Move): Shift {
  const { paying } = shift;
  if (!paying) return shift;
  const due = owed(paying);
  switch (move.action) {

    case 'coin': return (T.coins as readonly number[]).includes(move.value) && paying.cash && paying.given + move.value <= paying.cash ? { ...shift, paying: { ...paying, given: paying.given + move.value } } : shift;
    case 'clear': return paying.given ? { ...shift, paying: { ...paying, given: 0 } } : shift;
    case 'change': {
      if (!paying.cash || !paying.given) return shift;
      if (due === 0) return leave(shift, paying.served, shift.clock, shift.arrived, 0, paying.short);
      if (due < 0) return leave(shift, paying.served, shift.clock, shift.arrived, -due);
      return { ...shift, book: { ...shift.book, streak: 0 }, fever: 0, paying: { ...paying, short: true } };
    }

    case 'take': return paying.cash === 0 || paying.cash === billOf(paying.served) ? leave(shift, paying.served) : shift;
    default: return shift;
  }
}

export function stepTogo(shift: Shift, move: Move): Shift {
  switch (shift.stage) {
    case 'opening': return move.action === 'open' ? {
      stage: 'serving', day: shift.day, book: shift.book, plan: shift.plan, goal: shift.goal, clock: 0, arrived: 0, line: [], cup: null, trays: {}, paying: null, fever: 0,
      stock: fullStock, crew: crewAtOpening, naps: napsOf(shift.book.seed, shift.day, closesAt(shift.plan)),
    } : shift;
    case 'closing': {
      if (move.action === 'buy') {
        const { upgrade } = move, { book } = shift;
        if (!upgradeIds.includes(upgrade) || book.owned.includes(upgrade) || purseOf(book) < upgrades[upgrade].price) return shift;
        return { ...shift, book: { ...book, owned: [...book.owned, upgrade], spent: book.spent + upgrades[upgrade].price } };
      }
      if (move.action !== 'next') return shift;
      const book: Book = { ...shift.book, tools: shift.book.tools + (shift.won ? 1 : 0), met: shift.book.met + (shift.sales >= shift.goal ? 1 : 0) };

      return shift.day >= days.length && shift.sales < shift.goal ? { stage: 'done', day: shift.day, book } : opening(shift.day + 1, book);
    }
    case 'done': return shift;
    case 'serving':
      if (move.action === 'tick') return tick(shift, move.steps);
      if (move.action === 'hand') return hand(shift);
      if (move.action === 'nudge') return nudge(shift, move.who);
      if (move.action === 'bonk') return bonk(shift);
      if (move.action === 'coin' || move.action === 'clear' || move.action === 'change' || move.action === 'take') return pay(shift, move);

      if (shift.paying) return shift;
      return make(shift, move);
  }
}
