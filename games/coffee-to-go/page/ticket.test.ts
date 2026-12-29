import { describe, expect, it } from 'vitest';
import type { Order } from '../drinks.ts';
import { startTogo, stepTogo, togoTuning as T, type Cup, type Move } from '../rules.ts';
import { ticketOf } from './ticket.ts';

const bench = (...moves: Move[]): Cup | null => {
  const start = startTogo(1);
  const shift = moves.reduce(stepTogo, { stage: 'serving', day: 1, book: { ...start.book, tools: 4 }, plan: [], goal: 0, clock: 0, arrived: 0, line: [], cup: null, paying: null, trays: {}, secondBar: null, fever: 0, stock: { beans: T.beans, milk: T.milk }, crew: [], naps: [] });
  return shift.stage === 'serving' ? shift.cup : null;
};
const states = (order: Order, ...moves: Move[]) => ticketOf(order, bench(...moves)).map(step => `${step.kind}:${step.state}`);
const latte: Order = { drink: 'latte', temp: 'iced', shots: 2, pumps: 1 };

describe('the order ticket', () => {
  it('lists the steps of the order, all still to do', () => {
    expect(states(latte)).toEqual(['cup:todo', 'shots:todo', 'pour:todo', 'pumps:todo', 'lid:todo']);
    expect(states({ drink: 'cold-brew', temp: 'iced', shots: 0, pumps: 0 })).toEqual(['cup:todo', 'pour:todo', 'lid:todo']);
    expect(states({ drink: 'pour-over', temp: 'hot', shots: 0, pumps: 0 })).toEqual(['cup:todo', 'dripper:todo', 'pour:todo', 'lid:todo']);
    expect(states({ ...latte, temp: 'hot', pumps: 0 })).toEqual(['cup:todo', 'shots:todo', 'pour:todo', 'art:bonus', 'lid:todo']);
  });

  it('ticks each step off as the cup comes to have it', () => {
    const moves: Move[] = [{ action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'shot' }, { action: 'pump', syrup: 'sugar' }, { action: 'pour', liquid: 'milk', amount: T.line - 2 * T.shot }, { action: 'lid' }];
    expect(states(latte, ...moves.slice(0, 1))).toEqual(['cup:done', 'shots:todo', 'pour:todo', 'pumps:todo', 'lid:todo']);
    expect(ticketOf(latte, bench(...moves.slice(0, 2)))[1]).toEqual({ kind: 'shots', want: 2, have: 1, state: 'todo' });
    expect(states(latte, ...moves.slice(0, 4))).toEqual(['cup:done', 'shots:done', 'pour:todo', 'pumps:done', 'lid:todo']);
    expect(states(latte, ...moves)).toEqual(['cup:done', 'shots:done', 'pour:done', 'pumps:done', 'lid:done']);
  });

  it('marks what has gone wrong, and what nobody asked for', () => {
    expect(states(latte, { action: 'cup', temp: 'hot' })[0]).toBe('cup:wrong');
    expect(states(latte, { action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'shot' }, { action: 'shot' })[1]).toBe('shots:wrong');
    expect(states(latte, { action: 'cup', temp: 'iced' }, { action: 'pour', liquid: 'milk', amount: 99 })[2]).toBe('pour:wrong');
    expect(states(latte, { action: 'cup', temp: 'iced' }, { action: 'pour', liquid: 'water', amount: 20 }, { action: 'pump', syrup: 'caramel' }).slice(-2)).toEqual(['extra:wrong', 'extra:wrong']);
    expect(states({ drink: 'cold-brew', temp: 'iced', shots: 0, pumps: 0 }, { action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'pump', syrup: 'sugar' }).slice(-2)).toEqual(['extra:wrong', 'extra:wrong']);
  });

  it('counts the bands a pour-over has rested in', () => {
    const order: Order = { drink: 'pour-over', temp: 'hot', shots: 0, pumps: 0 }, start: Move[] = [{ action: 'cup', temp: 'hot' }, { action: 'dripper' }];
    const pour = (amount: number): Move[] => [{ action: 'pour', liquid: 'water', amount }, { action: 'rest' }];
    expect(ticketOf(order, bench(...start, ...pour(30)))[2]).toMatchObject({ kind: 'pour', want: 3, have: 1, state: 'todo' });
    expect(ticketOf(order, bench(...start, ...pour(30), ...pour(28), ...pour(27)))[2]).toMatchObject({ have: 3, state: 'done' });
    expect(ticketOf(order, bench(...start, ...pour(58)))[2]).toMatchObject({ have: 2, state: 'wrong' });
  });

  it('shows a heart that was poured, and one that was not quite', () => {
    const hot: Order = { ...latte, temp: 'hot' }, moves: Move[] = [{ action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'milk', amount: 50 }];
    expect(states(hot, ...moves, { action: 'art', quality: 2 })).toContain('art:done');
    expect(states(hot, ...moves, { action: 'art', quality: 1 })).toContain('art:wrong');
  });
});
