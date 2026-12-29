import { describe, expect, it } from 'vitest';
import { days } from '../days.ts';
import { startTogo, stepTogo, togoTuning as T, type Cup, type Move } from '../rules.ts';
import { blend, cupLook, framingOf, framings, lightAt, looks } from './look.ts';

const bench = (...moves: Move[]): Cup => {
  const start = startTogo(1);
  const shift = moves.reduce(stepTogo, { stage: 'serving', day: 1, book: { ...start.book, tools: 4 }, plan: [], goal: 0, clock: 0, arrived: 0, line: [], cup: null, paying: null, trays: {}, secondBar: null, fever: 0, stock: { beans: T.beans, milk: T.milk }, crew: [], naps: [] });
  if (shift.stage !== 'serving' || !shift.cup) throw new Error('No cup on the bench');
  return shift.cup;
};
const shown = (...moves: Move[]) => cupLook(bench(...moves));
const luma = (hex: string) => [1, 3, 5].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16), 0);

describe('how the picture looks', () => {
  it('has a look for the weather of every day', () => {
    for (const day of days) expect(looks[day.weather]).toBeDefined();
    expect(looks.rain.rain).toBeGreaterThan(0);
    expect(looks.sunny.rain).toBe(0);
    expect(looks.dusk.sun.disc).toBe(true);
  });

  it('looks out of the window until a cup is on the bench', () => {
    expect(framingOf(null)).toBe('window');
    expect(framingOf(bench({ action: 'cup', temp: 'hot' }))).toBe('bench');
    expect(framings.bench.eye[1]).toBeLessThan(framings.window.eye[1]);
  });

  it('leans over an open cup for a heart or the dripper, and stands back once the lid is on', () => {
    const milk: Move[] = [{ action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 79 }];
    expect(framingOf(bench(...milk))).toBe('bench');
    expect(framingOf(bench(...milk), true)).toBe('over');
    expect(framingOf(bench(...milk, { action: 'art', quality: 2 }))).toBe('over');
    expect(framingOf(bench(...milk, { action: 'art', quality: 2 }, { action: 'lid' }))).toBe('bench');
    expect(framingOf(bench({ action: 'cup', temp: 'hot' }, { action: 'dripper' }))).toBe('over');
    expect(framings.over.eye[1]).toBeGreaterThan(framings.bench.eye[1]);
  });

  it('blends one colour into another', () => {
    expect(blend('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(blend('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(blend('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(blend('#102030', '#102030', 7)).toBe('#102030');
  });
});

describe('what a cup shows', () => {
  it('is paper for hot and clear with ice in it for iced', () => {
    expect(shown({ action: 'cup', temp: 'hot' })).toMatchObject({ paper: true, ice: 0, liquid: [], level: 0, lid: false, sleeve: false });
    expect(shown({ action: 'cup', temp: 'iced' })).toMatchObject({ paper: false, ice: 5 });
  });

  it('has one band to stop in, and says where the drink stands against it', () => {
    const cup: Move = { action: 'cup', temp: 'hot' }, pour = (amount: number): Move => ({ action: 'pour', liquid: 'water', amount });
    const empty = shown(cup);
    expect(empty.bands).toEqual([{ from: (T.line - T.band) / 100, to: (T.line + T.band) / 100 }]);
    expect(empty).toMatchObject({ aim: 0, reach: 'low' });
    expect(shown(cup, pour(T.line - T.band - 1)).reach).toBe('low');
    expect(shown(cup, pour(T.line - T.band)).reach).toBe('right');
    expect(shown(cup, pour(T.line + T.band)).reach).toBe('right');
    expect(shown(cup, pour(T.line + T.band + 1)).reach).toBe('over');
  });

  it('has three bands under the dripper, and aims at the next as the water rests', () => {
    const start: Move[] = [{ action: 'cup', temp: 'hot' }, { action: 'dripper' }];
    expect(shown(...start)).toMatchObject({ dripper: true, aim: 0, rested: 0 });
    expect(shown(...start).bands).toHaveLength(3);
    const rested = shown(...start, { action: 'pour', liquid: 'water', amount: 30 }, { action: 'rest' });
    expect(rested).toMatchObject({ aim: 1, rested: 1, reach: 'low' });
  });

  it('is darker with more shots', () => {
    const made = (shots: number, liquid: 'water' | 'milk') => shown({ action: 'cup', temp: 'hot' }, ...Array.from({ length: shots }, () => ({ action: 'shot' }) as Move), { action: 'pour', liquid, amount: 85 - shots * T.shot }).liquid[0].color;
    expect(luma(made(3, 'water'))).toBeLessThan(luma(made(1, 'water')));
    expect(luma(made(2, 'milk'))).toBeLessThan(luma(made(1, 'milk')));
    expect(luma(made(1, 'milk'))).toBeLessThan(luma(made(0, 'milk')));
    expect(luma(made(1, 'water'))).toBeLessThan(luma(made(1, 'milk')));
  });

  it('floats the espresso on the milk of an iced cup', () => {
    const iced = shown({ action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 60 });
    expect(iced.liquid).toHaveLength(2);
    expect(iced.liquid[0]).toMatchObject({ from: 0, to: 0.6 });
    expect(iced.liquid[1]).toMatchObject({ from: 0.6, to: 0.72 });
    expect(luma(iced.liquid[1].color)).toBeLessThan(luma(iced.liquid[0].color));
    const lidded = shown({ action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 60 }, { action: 'lid' });
    expect(lidded.liquid[1].color).toBe(lidded.liquid[0].color);
    expect(luma(lidded.liquid[0].color)).toBeLessThan(luma(iced.liquid[0].color));
    expect(shown({ action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 60 }).liquid).toHaveLength(1);
  });

  it('counts the pumps by bottle', () => {
    const pumped = shown({ action: 'cup', temp: 'iced' }, { action: 'pump', syrup: 'sugar' }, { action: 'pump', syrup: 'caramel' }, { action: 'pump', syrup: 'caramel' });
    expect(pumped.syrups.map(entry => [entry.syrup, entry.pumps])).toEqual([['sugar', 1], ['caramel', 2]]);
    expect(pumped.pumped).toBe(3);
  });

  it('tops a mocha with cream and a caramel latte with caramel, once the lid is called for', () => {
    const mocha: Move[] = [{ action: 'cup', temp: 'iced' }, { action: 'shot' }, { action: 'pump', syrup: 'chocolate' }, { action: 'pour', liquid: 'milk', amount: 79 }];
    expect(shown(...mocha).topping).toBeNull();
    expect(shown(...mocha, { action: 'lid' })).toMatchObject({ topping: 'cream', lid: true, sleeve: false });
    expect(shown({ action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pump', syrup: 'caramel' }, { action: 'pour', liquid: 'milk', amount: 79 }, { action: 'lid' })).toMatchObject({ topping: 'drizzle', sleeve: true });
    expect(shown({ action: 'cup', temp: 'hot' }, { action: 'shot' }, { action: 'pour', liquid: 'milk', amount: 79 }, { action: 'lid' }).topping).toBeNull();
  });

  it('runs over the rim past a full cup', () => {
    const over = shown({ action: 'cup', temp: 'hot' }, { action: 'pour', liquid: 'water', amount: 100 }, { action: 'pour', liquid: 'water', amount: 25 });
    expect(over.level).toBe(1);
    expect(over.spill).toBeCloseTo(0.5);
  });
});

describe('the light through the day', () => {
  it('holds the morning, then turns toward evening by closing', () => {
    for (const weather of ['sunny', 'rain', 'dusk'] as const) {
      expect(lightAt(weather, 0)).toBe(looks[weather]);
      expect(lightAt(weather, 0.3)).toBe(looks[weather]);
      const late = lightAt(weather, 1), mid = lightAt(weather, 0.7);
      expect(late.lantern).toBeGreaterThan(looks[weather].lantern);
      expect(mid.lantern).toBeGreaterThan(looks[weather].lantern);
      expect(mid.lantern).toBeLessThan(late.lantern);
      expect(late.rain).toBe(looks[weather].rain);
      expect(late.sky.every(color => /^#[0-9A-F]{6}$/.test(color))).toBe(true);
    }
  });
});
