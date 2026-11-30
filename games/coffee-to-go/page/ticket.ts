// The order ticket: what the guest at the window asked for, as the steps a barista takes, each ticked off as the cup on
// the bench comes to have it. Plain data, so it can be tested without a screen; `ui.ts` draws it.
import { drinkOf, liquidIds, syrupIds, type LiquidId, type Order, type SyrupId } from '../drinks.ts';
import { fillOf, togoTuning as T, type Cup } from '../rules.ts';

/** `todo` is still to do, `done` is as asked, `wrong` cannot be put right without a new cup, and `bonus` is something extra the barista may do. */
export type StepState = 'todo' | 'done' | 'wrong' | 'bonus';
export type Step =
  | { kind: 'cup'; temp: 'hot' | 'iced'; state: StepState }
  | { kind: 'dripper'; state: StepState }
  /** `want` pips, of which `have` are filled. More than were asked for is wrong. */
  | { kind: 'shots'; want: number; have: number; state: StepState }
  /** A pour through the dripper has three pips, one for each band the water rested in. */
  | { kind: 'pour'; liquid: LiquidId; want: number; have: number; state: StepState }
  | { kind: 'pumps'; syrup: SyrupId; want: number; have: number; state: StepState }
  | { kind: 'art'; state: StepState }
  | { kind: 'lid'; state: StepState }
  /** Something in the cup that the order does not have. */
  | { kind: 'extra'; what: LiquidId | SyrupId | 'shots' | 'dripper'; state: 'wrong' };

const counted = (want: number, have: number): StepState => have > want ? 'wrong' : have === want ? 'done' : 'todo';

/** The steps of `order`, marked against `cup`, with `band` either side of the line counting as filled to it. */
export function ticketOf(order: Order, cup: Cup | null, band: number = T.band): Step[] {
  const recipe = drinkOf(order.drink), fill = cup ? fillOf(cup) : 0, steps: Step[] = [];
  steps.push({ kind: 'cup', temp: order.temp, state: !cup ? 'todo' : cup.temp === order.temp ? 'done' : 'wrong' });
  if (recipe.dripper) steps.push({ kind: 'dripper', state: !cup ? 'todo' : cup.dripper ? 'done' : fill > 0 ? 'wrong' : 'todo' });
  if (order.shots > 0) steps.push({ kind: 'shots', want: order.shots, have: cup?.shots ?? 0, state: counted(order.shots, cup?.shots ?? 0) });
  const poured = cup?.poured[recipe.liquid] ?? 0, stages = recipe.dripper ? T.stages.length : 1;
  steps.push({
    kind: 'pour', liquid: recipe.liquid, want: stages, have: recipe.dripper ? Math.min(stages, cup?.next ?? 0) : 0,
    state: fill > T.line + band || (recipe.dripper && cup !== null && cup.next > cup.landed + (cup.next === stages ? 1 : 0)) ? 'wrong' : poured > 0 && fill >= T.line - band ? 'done' : 'todo',
  });
  if (order.pumps > 0) steps.push({ kind: 'pumps', syrup: recipe.syrup, want: order.pumps, have: cup?.pumps[recipe.syrup] ?? 0, state: counted(order.pumps, cup?.pumps[recipe.syrup] ?? 0) });
  if (recipe.art && order.temp === 'hot') steps.push({ kind: 'art', state: cup?.art === 2 ? 'done' : cup?.art != null ? 'wrong' : 'bonus' });
  steps.push({ kind: 'lid', state: cup?.lid ? 'done' : 'todo' });
  if (cup) {
    if (cup.dripper && !recipe.dripper) steps.push({ kind: 'extra', what: 'dripper', state: 'wrong' });
    if (order.shots === 0 && cup.shots > 0) steps.push({ kind: 'extra', what: 'shots', state: 'wrong' });
    for (const liquid of liquidIds) if (liquid !== recipe.liquid && cup.poured[liquid] > 0) steps.push({ kind: 'extra', what: liquid, state: 'wrong' });
    for (const syrup of syrupIds) if (cup.pumps[syrup] > 0 && (syrup !== recipe.syrup || order.pumps === 0)) steps.push({ kind: 'extra', what: syrup, state: 'wrong' });
  }
  return steps;
}
