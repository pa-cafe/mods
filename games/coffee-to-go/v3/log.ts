// FROZEN: the log of rules v3 exactly as it was written (pa-cafe/mods main, commit c069e78). Never edited; only the live log is in ../log.ts.
// A whole game as the moves that changed it, written short enough to hand in. The rules are deterministic from the seed,
// so the seed and this log are the game: the cafe plays them again through the rules and keeps what comes out, and never
// reads a score the page worked out. Each move is one letter and at most one number; ticks in a row are one tick.
import { syrupIds, type LiquidId } from '../drinks.ts';
import { lull, startTogo, stepTogo, togoTuning as T, type Move, type Shift } from './rules.ts';
import { upgradeIds } from '../upgrades.ts';

const temps = ['hot', 'iced'] as const;
/** Each liquid has a letter of its own, as a pour carries the amount as its number. */
const pours: Readonly<Record<LiquidId, string>> = { water: 'w', milk: 'm', brew: 'b' };
const bare = { open: 'o', dripper: 'd', shot: 's', rest: 'r', lid: 'l', toss: 'x', hand: 'h', change: 'e', clear: 'z', take: 'y', next: 'n' } as const;
const counted = { art: 'a', bag: 'g', give: 'v', coin: 'k', tick: 't' } as const;

/** The longest log the cafe takes, in characters: inside what a hand-in may weigh. A day of good play writes about a thousand. */
export const TOGO_LOG_MAX = 32_000;

function letter(move: Move): string {
  switch (move.action) {
    case 'cup': return `c${temps.indexOf(move.temp)}`;
    case 'pour': return `${pours[move.liquid]}${move.amount}`;
    case 'pump': return `p${syrupIds.indexOf(move.syrup)}`;
    case 'buy': return `u${upgradeIds.indexOf(move.upgrade)}`;
    case 'art': return `a${move.quality}`;
    case 'bag': case 'give': return `${counted[move.action]}${move.index}`;
    case 'coin': return `k${move.value}`;
    case 'tick': return `t${move.steps}`;
    default: return bare[move.action];
  }
}

export const encodeMoves = (moves: readonly Move[]) => moves.map(letter).join('');

const letters = Object.fromEntries([...Object.entries(bare), ...Object.entries(counted)].map(([action, key]) => [key, action]));
const liquidOf = Object.fromEntries(Object.entries(pours).map(([liquid, key]) => [key, liquid])) as Record<string, LiquidId>;

/** The moves a log holds, or null for anything that is not a log this version wrote. */
export function decodeMoves(code: string): Move[] | null {
  if (code.length > TOGO_LOG_MAX) return null;
  const moves: Move[] = [], token = /([a-z])(\d{0,4})/y;
  for (let at = 0; at < code.length; at = token.lastIndex) {
    token.lastIndex = at;
    const found = token.exec(code);
    if (!found) return null;
    const [, key, digits] = found, number = digits ? Number(digits) : null;
    const move = moveOf(key, number);
    if (!move) return null;
    moves.push(move);
  }
  return moves;
}

function moveOf(key: string, number: number | null): Move | null {
  if (key in liquidOf) return number === null ? null : { action: 'pour', liquid: liquidOf[key], amount: number };
  const nth = <Item>(list: readonly Item[]) => number !== null && number < list.length ? list[number] : null;
  switch (key) {
    case 'c': { const temp = nth(temps); return temp && { action: 'cup', temp }; }
    case 'p': { const syrup = nth(syrupIds); return syrup && { action: 'pump', syrup }; }
    case 'u': { const upgrade = nth(upgradeIds); return upgrade && { action: 'buy', upgrade }; }
  }
  const action = letters[key];
  if (!action) return null;
  if (action in bare) return number === null ? { action } as Move : null;
  if (number === null) return null;
  switch (action) {
    case 'art': return number <= 2 ? { action, quality: number as 0 | 1 | 2 } : null;
    case 'bag': case 'give': return { action, index: number };
    case 'coin': return { action, value: number };
    case 'tick': return { action, steps: number };
  }
  return null;
}

/**
 * Writes down a game as it is played: each move that changed it, in order. Two of the same in a row are written as one
 * where that plays the same. A tick is steps one after another, and a closed window takes no more. A pour that changed
 * the cup after another pour of the same means the first left it unspilled, so the two are one pour of both amounts.
 */
export function tape() {
  const moves: Move[] = [];
  return {
    moves: moves as readonly Move[],
    push(move: Move) {
      const last = moves[moves.length - 1];
      if (move.action === 'tick' && last?.action === 'tick' && last.steps + move.steps <= T.tickMax) moves[moves.length - 1] = { action: 'tick', steps: last.steps + move.steps };
      else if (move.action === 'pour' && last?.action === 'pour' && last.liquid === move.liquid && last.amount + move.amount <= T.full) moves[moves.length - 1] = { ...last, amount: last.amount + move.amount };
      else moves.push(move);
    },
    clear() { moves.length = 0; },
    code: () => encodeMoves(moves),
  };
}
export type Tape = ReturnType<typeof tape>;

/**
 * A game played again from its seed and moves. `seconds` is the least time it can have taken at the page's pace: each
 * step of the clock a tenth of a second, a third of that in a lull. Time spent on cards and between moves comes on top.
 */
export function replayTogo(seed: number, moves: readonly Move[]): { shift: Shift; seconds: number } {
  let shift = startTogo(seed), steps = 0;
  for (const move of moves) {
    if (move.action !== 'tick' || shift.stage !== 'serving') { shift = stepTogo(shift, move); continue; }
    // Step by step, so that a lull is counted where it falls.
    if (!Number.isInteger(move.steps) || move.steps < 1 || move.steps > T.tickMax) continue;
    for (let step = 0; step < move.steps && shift.stage === 'serving'; step++) {
      steps += lull(shift) ? 1 / T.lullRate : 1;
      shift = stepTogo(shift, { action: 'tick', steps: 1 });
    }
  }
  return { shift, seconds: steps / T.hz };
}
