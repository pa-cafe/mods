// The menu: one row a drink. Adding a drink is adding a row here and a button colour on the bench; the rules and the
// screen read this table and name no drink themselves.
import type { Level, Localized, Temp } from './types.ts';

type Drink = {
  name: Localized;
  /** In coins. A tip is a share of it. */
  price: number;
  temps: readonly Temp[];
  /** Colours of the liquid, bottom up. They share the height of the cup equally. */
  layers: readonly string[];
};

export const drinks = {
  americano: {
    name: { en: 'Americano', 'zh-TW': '美式', 'zh-CN': '美式', ja: 'アメリカーノ', ko: '아메리카노' },
    price: 55, temps: ['hot', 'iced'], layers: ['#3B2418'],
  },
  latte: {
    name: { en: 'Latte', 'zh-TW': '拿鐵', 'zh-CN': '拿铁', ja: 'ラテ', ko: '라테' },
    price: 65, temps: ['hot', 'iced'], layers: ['#F3E6D0', '#9A6A45'],
  },
  'cold-brew': {
    name: { en: 'Cold brew', 'zh-TW': '冷萃', 'zh-CN': '冷萃', ja: 'コールドブリュー', ko: '콜드브루' },
    price: 70, temps: ['iced'], layers: ['#2A1A12'],
  },
  'pour-over': {
    name: { en: 'Pour-over', 'zh-TW': '手沖', 'zh-CN': '手冲', ja: 'ハンドドリップ', ko: '핸드드립' },
    price: 80, temps: ['hot'], layers: ['#8A5A2B'],
  },
  'tea-latte': {
    name: { en: 'Tea latte', 'zh-TW': '茶拿鐵', 'zh-CN': '茶拿铁', ja: 'ティーラテ', ko: '티 라테' },
    price: 60, temps: ['hot', 'iced'], layers: ['#F0E2BE', '#C08A4A'],
  },
} as const satisfies Record<string, Drink>;

export type DrinkId = keyof typeof drinks;
export const drinkIds = Object.keys(drinks) as readonly DrinkId[];

/** What a guest asks for. `ice` is 0 when the drink is hot. */
export type Order = { drink: DrinkId; temp: Temp; sweet: Level; ice: Level };
