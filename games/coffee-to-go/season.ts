// A barista who plays a whole game the plain way, for tests and tools: makes each order as asked, now and then a cup a
// little over, pours a few at a time as a hand does, counts the change and buys what the till can pay
// for. It never plays a page; it only says which moves to make, in the order a person might.
import { drinkOf, type Order } from './drinks.ts';
import { tape } from './log.ts';
import { continues, machineJob, ordersAtBench, owed, purseOf, startTogo, stepTogo, togoTuning as T, type Move, type Shift } from './rules.ts';
import { canBuy, nextExpansion, upgradeIds } from './shop.ts';

/** A pour the way a hand pours it: a few at a time, with the clock running now and then. */
const poured = (liquid: Move & { action: 'pour' }): Move[] => {
  const pieces: Move[] = [];
  for (let left = liquid.amount, at = 0; left > 0; at++) { const amount = Math.min(left, 1 + at % 3); left -= amount; pieces.push({ ...liquid, amount }); if (at % 3 === 2) pieces.push({ action: 'tick', steps: 1 }); }
  return pieces;
};
/** The moves that make `order`, with `slop` more poured than asked. */
function making(order: Order, slop: number): Move[] {
  return made(order, slop).flatMap(move => move.action === 'pour' ? poured(move) : [move]);
}
function made(order: Order, slop: number): Move[] {
  const recipe = drinkOf(order.drink), cup: Move[] = [{ action: 'cup', temp: order.temp }];
  if (recipe.dripper) return [...cup, { action: 'dripper' }, ...T.stages.flatMap((line, at) => [{ action: 'pour', liquid: 'water', amount: line - (T.stages[at - 1] ?? 0) + (at === 2 ? slop : 0) }, { action: 'rest' }] as Move[]), { action: 'lid' }];
  return [...cup, ...Array<Move>(order.shots).fill({ action: 'shot' }), ...Array<Move>(order.pumps).fill({ action: 'pump', syrup: recipe.syrup }), { action: 'pour', liquid: recipe.liquid, amount: T.line - order.shots * T.shot + slop }, { action: 'rest' }, ...(recipe.art && order.temp === 'hot' ? [{ action: 'art', quality: 2 } as Move] : []), { action: 'lid' }];
}

/**
 * A barista who plays a whole game through `step`, and so through the log: makes each order, now and then a cup a little
 * over, counts the change, buys what the till can pay for, and gives up after `days` days.
 */
export function season(seed: number, days: number, step: (move: Move) => Shift): Shift {
  let shift = startTogo(seed), cups = 0;
  const go = (move: Move) => (shift = step(move));
  for (let guard = 0; guard < 200_000 && shift.stage !== 'done'; guard++) {
    if (shift.stage === 'opening') { go({ action: 'open' }); continue; }
    if (shift.stage === 'closing') {
      const { book } = shift, next = nextExpansion(book.owned);
      const affordable = continues(shift) && (next ? [next] : upgradeIds).find(id => canBuy(book.owned, purseOf(book), id));
      go(affordable ? { action: 'buy', upgrade: affordable } : { action: 'next' });
      continue;
    }
    const live = shift;
    if (live.stage !== 'serving') break;
    if (live.day > days) { go({ action: 'tick', steps: 1 }); continue; }
    if (live.paying) {
      const due = owed(live.paying), coin = T.coins.find(value => value <= due);
      go(coin ? { action: 'coin', value: coin } : live.paying.given ? { action: 'change' } : { action: 'take' });
      continue;
    }
    // A resident who has nodded off is woken first.
    const napping = live.crew.findIndex(hand => hand.doing === 'napping');
    if (napping >= 0) { go({ action: 'nudge', who: napping }); continue; }
    const front = live.line[0];
    if (!front || front.waited < 0) { go({ action: 'tick', steps: 1 }); continue; }
    // A pest gets the hammer straight away, and waits from the start again.
    if (live.plan[front.index].pest && !front.bonked) { go({ action: 'bonk' }); continue; }
    const job = machineJob(live);
    if (job?.action === 'delegate' && !job.blocked) { go({ action: 'delegate' }); continue; }
    const order = ordersAtBench(live)[0];
    // With too little left on the bench for the cup, the barista waits for the resident who fetches it.
    const recipe = drinkOf(order.drink), milk = recipe.liquid === 'milk' ? T.line - order.shots * T.shot + 4 : 0;
    if (live.stock.beans < order.shots || live.stock.milk < milk) { go({ action: 'tick', steps: 1 }); continue; }
    if (live.book.owned.includes('brewer') && !recipe.dripper) {
      go({ action: 'cup', temp: order.temp });
      go({ action: 'brew' });
      for (let pump = 0; pump < order.pumps; pump++) go({ action: 'pump', syrup: recipe.syrup });
      if (recipe.art && order.temp === 'hot') go({ action: 'art', quality: 2 });
      go({ action: 'lid' });
    } else {
      for (const move of making(order, ++cups % 5 === 0 ? 4 : 0)) go(move);
    }
    if (shift.stage === 'serving' && shift.secondBar) go({ action: 'tick', steps: shift.secondBar.left });
    go({ action: 'hand' });
    go({ action: 'tick', steps: 3 });
  }
  return shift;
}

/** A whole season by `season`, as the page would hand it in: where it ended, and its log. */
export function recordedSeason(seed: number, days: number): { shift: Shift; log: string } {
  const kept = tape();
  let live = startTogo(seed);
  const shift = season(seed, days, move => { const next = stepTogo(live, move); if (next !== live) kept.push(move); return (live = next); });
  return { shift, log: kept.code() };
}
