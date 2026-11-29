import { describe, expect, it } from 'vitest';
import { locales } from '../../locales.ts';
import { days } from './days.ts';
import { drinkIds, drinkOf, liquids, syrups, tools } from './drinks.ts';
import { guests } from './guests.ts';
import { menuOf, togoTuning as T } from './rules.ts';
import type { Localized } from './types.ts';

const lines: [string, Localized][] = [
  ...drinkIds.map(id => [`drink ${id}`, drinkOf(id).name] as [string, Localized]),
  ...Object.entries(liquids).map(([id, liquid]) => [`liquid ${id}`, liquid.name] as [string, Localized]),
  ...Object.entries(syrups).map(([id, syrup]) => [`syrup ${id}`, syrup.name] as [string, Localized]),
  ...tools.map(tool => [`tool ${tool.id}`, tool.name] as [string, Localized]),
  ...days.flatMap((day, index) => [[`day ${index + 1} name`, day.name], [`day ${index + 1} forecast`, day.forecast]] as [string, Localized][]),
  ...Object.entries(guests).flatMap(([id, guest]) => [[`${id} name`, guest.name], [`${id} thanks`, guest.thanks]] as [string, Localized][]),
];

describe('the menu', () => {
  it('prices every drink in coins that change can be counted in', () => {
    const coin = Math.min(...T.coins);
    for (const id of drinkIds) {
      const drink = drinkOf(id);
      expect(drink.price % coin, id).toBe(0);
      expect(drink.price, id).toBeLessThan(100);
      expect(drink.temps.length, id).toBeGreaterThan(0);
    }
  });

  it('asks for shots and pumps a cup can hold, and leaves room to pour', () => {
    for (const id of drinkIds) {
      const drink = drinkOf(id);
      expect(Math.max(...drink.shots), id).toBeLessThanOrEqual(T.shots);
      expect(Math.max(...drink.pumps), id).toBeLessThanOrEqual(T.pumps);
      expect(Math.max(...drink.shots) * T.shot, id).toBeLessThan(T.line - T.band);
      // A drink without espresso never has some, and a flavoured one always has its flavour: that is how a cup is told from another.
      expect(drink.shots.every(count => count > 0) || drink.shots.every(count => count === 0), id).toBe(true);
      if (drink.syrup !== 'sugar') expect(Math.min(...drink.pumps), id).toBeGreaterThan(0);
      if (drink.dripper) { expect(drink.temps, id).toEqual(['hot']); expect(drink.liquid, id).toBe('water'); }
    }
  });

  it('tells every drink from every other by what goes into the cup', () => {
    const made = drinkIds.map(id => { const drink = drinkOf(id); return [drink.liquid, !!drink.dripper, drink.syrup, drink.shots[0] > 0].join(); });
    expect(new Set(made).size).toBe(drinkIds.length);
  });

  it('grows by one drink with each tool, in the order of the table', () => {
    expect(menuOf(0)).toEqual(['americano', 'latte']);
    tools.forEach((tool, index) => {
      const fresh = menuOf(index + 1).filter(id => !menuOf(index).includes(id));
      expect(fresh, tool.id).toHaveLength(1);
      expect(drinkOf(fresh[0]).needs).toBe(tool.id);
      expect(menuOf(index + 1).at(-1)).toBe(fresh[0]);
    });
    expect(menuOf(tools.length)).toEqual(drinkIds);
  });
});

describe('the days', () => {
  it('are as many as there are tools to earn and one more, each busier than the last', () => {
    expect(days).toHaveLength(tools.length + 1);
    days.forEach((day, index) => {
      expect(day.hot).toBeGreaterThan(0); expect(day.hot).toBeLessThan(1);
      if (index) expect(day.guests).toBeGreaterThan(days[index - 1].guests);
    });
  });

  it('give every guest time: nobody need walk off while the one before is served', () => {
    for (const guest of Object.values(guests)) expect(guest.patience).toBeGreaterThanOrEqual(T.gap + T.spread);
  });
});

describe('the words', () => {
  it('are there in all five languages', () => {
    for (const [name, line] of lines) for (const locale of locales) expect(line[locale]?.trim().length, `${name} ${locale}`).toBeGreaterThan(0);
  });

  it('never use the long dash', () => {
    for (const [name, line] of lines) for (const locale of locales) expect(line[locale], `${name} ${locale}`).not.toMatch(/[—–]/);
  });
});
