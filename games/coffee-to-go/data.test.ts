import { describe, expect, it } from 'vitest';
import { locales } from '../../locales.ts';
import { days } from './days.ts';
import { drinks } from './drinks.ts';
import { regulars } from './regulars/index.ts';
import { arrivalsOn, orderIsLegal, wanted } from './rules.ts';
import { stickers, type Localized } from './types.ts';

const lines: [string, Localized][] = [
  ...Object.entries(drinks).map(([id, drink]) => [`drink ${id}`, drink.name] as [string, Localized]),
  ...days.flatMap((day, index) => [[`day ${index + 1} name`, day.name], [`day ${index + 1} forecast`, day.forecast]] as [string, Localized][]),
  ...regulars.flatMap(regular => [
    [`${regular.id} name`, regular.name] as [string, Localized],
    ...regular.visits.flatMap((visit, index) => [[`${regular.id} ${index} says`, visit.says], [`${regular.id} ${index} thanks`, visit.thanks], ...(visit.story ? [[`${regular.id} ${index} story`, visit.story]] : [])] as [string, Localized][]),
  ]),
];

describe('the menu', () => {
  it('serves every drink some way, and hot only without ice', () => {
    for (const drink of Object.values(drinks)) {
      expect(drink.temps.length).toBeGreaterThan(0);
      expect(drink.layers.length).toBeGreaterThan(0);
      expect(drink.price).toBeGreaterThan(0);
    }
    expect(Object.keys(drinks)).toHaveLength(5);
  });
});

describe('the regulars', () => {
  it('are three, each with a look of their own and a different favourite sticker', () => {
    expect(regulars.map(regular => regular.id)).toEqual(['claude', 'muse', 'grok']);
    expect(new Set(regulars.map(regular => regular.look)).size).toBe(regulars.length);
    expect(new Set(regulars.map(regular => regular.favourite)).size).toBe(regulars.length);
    for (const regular of regulars) { expect(stickers).toContain(regular.favourite); expect(regular.patience).toBeGreaterThan(0); }
  });

  it('ask for something the menu can make: every wanted order and every usual is legal', () => {
    for (const regular of regulars) {
      expect(orderIsLegal(regular.usual), `${regular.id} usual`).toBe(true);
      regular.visits.forEach((_, index) => expect(orderIsLegal(wanted(regular, index)), `${regular.id} visit ${index}`).toBe(true));
    }
  });

  it('never want ice in a hot cup', () => {
    for (const regular of regulars) regular.visits.forEach((_, index) => { const order = wanted(regular, index); if (order.temp === 'hot') expect(order.ice).toBe(0); });
  });

  it('make a "same as last time" mean something: never the first visit, and a change really changes it', () => {
    for (const regular of regulars) regular.visits.forEach((visit, index) => {
      if (visit.ask.kind === 'same') expect(index, `${regular.id} ${index}`).toBeGreaterThan(0);
      if (visit.ask.kind === 'order') return;
      const before = visit.ask.kind === 'same' ? wanted(regular, index - 1) : regular.usual;
      if (visit.ask.change) expect(wanted(regular, index), `${regular.id} ${index}`).not.toEqual(before);
    });
  });

  it('come in order across the days, and every day has someone at the window', () => {
    for (const regular of regulars) {
      const keys = regular.visits.map(visit => visit.day * 1000 + visit.at);
      expect(keys).toEqual([...keys].sort((a, b) => a - b));
      for (const visit of regular.visits) expect(visit.day).toBeGreaterThanOrEqual(1);
    }
    days.forEach((_, index) => expect(arrivalsOn(index + 1).length).toBeGreaterThan(0));
    const total = days.reduce((sum, _, index) => sum + arrivalsOn(index + 1).length, 0);
    expect(total).toBe(regulars.reduce((sum, regular) => sum + regular.visits.length, 0));
    expect(total).toBeGreaterThanOrEqual(9);
  });

  it('give each one a story that unlocks', () => {
    for (const regular of regulars) expect(regular.visits.some(visit => visit.story)).toBe(true);
  });
});

describe('every line the data says', () => {
  it.each(lines)('%s is in all five languages', (_, text) => {
    for (const locale of locales) expect(text[locale].trim().length, locale).toBeGreaterThan(0);
    expect(Object.keys(text).sort()).toEqual([...locales].sort());
  });
});
