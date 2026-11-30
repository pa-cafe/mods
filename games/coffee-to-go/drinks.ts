// The menu. Nothing on the bench is a drink's own button: a drink is what the hands did. Espresso and water is an
// americano, espresso and milk is a latte, the tap alone is a cold brew, water through the dripper is a pour-over. So a
// drink is one row here that says which of the few things on the bench it takes, and the rules and the screen read
// this table and name no drink themselves.
import type { Localized, Temp } from './types.ts';

/** What a held pour runs into the cup. */
export const liquids = {
  water: { name: { en: 'Water', 'zh-TW': '熱水', 'zh-CN': '热水', ja: 'お湯', ko: '물' } },
  milk: { name: { en: 'Milk', 'zh-TW': '牛奶', 'zh-CN': '牛奶', ja: 'ミルク', ko: '우유' } },
  brew: { name: { en: 'Cold brew', 'zh-TW': '冷萃', 'zh-CN': '冷萃', ja: 'コールドブリュー', ko: '콜드브루' } },
} as const satisfies Record<string, { name: Localized }>;
export type LiquidId = keyof typeof liquids;
export const liquidIds = Object.keys(liquids) as readonly LiquidId[];

/** The pump bottles. One press is one pump. */
export const syrups = {
  sugar: { name: { en: 'Syrup', 'zh-TW': '糖漿', 'zh-CN': '糖浆', ja: 'シロップ', ko: '시럽' } },
  caramel: { name: { en: 'Caramel', 'zh-TW': '焦糖', 'zh-CN': '焦糖', ja: 'キャラメル', ko: '캐러멜' } },
  chocolate: { name: { en: 'Chocolate', 'zh-TW': '巧克力', 'zh-CN': '巧克力', ja: 'チョコ', ko: '초코' } },
} as const satisfies Record<string, { name: Localized }>;
export type SyrupId = keyof typeof syrups;
export const syrupIds = Object.keys(syrups) as readonly SyrupId[];

/**
 * What the kiosk does not start with. One arrives after each day that makes its goal, in this order, and each brings a
 * drink with it.
 */
export const tools = [
  { id: 'tap', name: { en: 'Cold brew tap', 'zh-TW': '冷萃龍頭', 'zh-CN': '冷萃龙头', ja: 'コールドブリューのタップ', ko: '콜드브루 탭' } },
  { id: 'caramel', name: { en: 'Caramel pump', 'zh-TW': '焦糖壓瓶', 'zh-CN': '焦糖压瓶', ja: 'キャラメルのポンプ', ko: '캐러멜 펌프' } },
  { id: 'dripper', name: { en: 'Dripper', 'zh-TW': '手沖濾杯', 'zh-CN': '手冲滤杯', ja: 'ドリッパー', ko: '드리퍼' } },
  { id: 'chocolate', name: { en: 'Chocolate pump', 'zh-TW': '巧克力壓瓶', 'zh-CN': '巧克力压瓶', ja: 'チョコのポンプ', ko: '초코 펌프' } },
] as const satisfies readonly { id: string; name: Localized }[];
export type ToolId = (typeof tools)[number]['id'];

type Drink = {
  name: Localized;
  /** In coins, a multiple of five so that change comes out in coins. A tip is a share of it. */
  price: number;
  temps: readonly Temp[];
  /** How many shots of espresso a guest may ask for. A drink with no espresso in it has `[0]`. Said twice, a number is twice as likely. */
  shots: readonly number[];
  liquid: LiquidId;
  /** Poured through the dripper, in stages. */
  dripper?: true;
  /** The bottle this drink is sweetened from, and how many pumps a guest may ask for. */
  syrup: SyrupId;
  pumps: readonly number[];
  /** Milk on a hot one can be poured into a heart. */
  art?: true;
  /** What goes on top of its own accord when the lid is called for. */
  topping?: 'drizzle' | 'cream';
  /** The tool the kiosk must have before anyone asks for this. */
  needs?: ToolId;
};

/** In the order the kiosk comes to serve them: a drink's tool arrives no sooner than those of the rows above it. */
export const drinks = {
  americano: {
    name: { en: 'Americano', 'zh-TW': '美式', 'zh-CN': '美式', ja: 'アメリカーノ', ko: '아메리카노' },
    price: 55, temps: ['hot', 'iced'], shots: [1, 2, 2, 3], liquid: 'water', syrup: 'sugar', pumps: [0, 0, 1, 2],
  },
  latte: {
    name: { en: 'Latte', 'zh-TW': '拿鐵', 'zh-CN': '拿铁', ja: 'ラテ', ko: '라테' },
    price: 65, temps: ['hot', 'iced'], shots: [1, 2], liquid: 'milk', syrup: 'sugar', pumps: [0, 1, 2, 3], art: true,
  },
  'cold-brew': {
    name: { en: 'Cold brew', 'zh-TW': '冷萃', 'zh-CN': '冷萃', ja: 'コールドブリュー', ko: '콜드브루' },
    price: 60, temps: ['iced'], shots: [0], liquid: 'brew', syrup: 'sugar', pumps: [0, 0, 1, 2], needs: 'tap',
  },
  'caramel-latte': {
    name: { en: 'Caramel latte', 'zh-TW': '焦糖拿鐵', 'zh-CN': '焦糖拿铁', ja: 'キャラメルラテ', ko: '캐러멜 라테' },
    price: 75, temps: ['hot', 'iced'], shots: [1, 2], liquid: 'milk', syrup: 'caramel', pumps: [1, 2, 3], art: true, topping: 'drizzle', needs: 'caramel',
  },
  'pour-over': {
    name: { en: 'Pour-over', 'zh-TW': '手沖', 'zh-CN': '手冲', ja: 'ハンドドリップ', ko: '핸드드립' },
    price: 85, temps: ['hot'], shots: [0], liquid: 'water', dripper: true, syrup: 'sugar', pumps: [0, 0, 0, 1], needs: 'dripper',
  },
  mocha: {
    name: { en: 'Mocha', 'zh-TW': '摩卡', 'zh-CN': '摩卡', ja: 'モカ', ko: '모카' },
    price: 80, temps: ['hot', 'iced'], shots: [1, 2], liquid: 'milk', syrup: 'chocolate', pumps: [1, 2, 3], topping: 'cream', needs: 'chocolate',
  },
} as const satisfies Record<string, Drink>;

export type DrinkId = keyof typeof drinks;
export const drinkIds = Object.keys(drinks) as readonly DrinkId[];
/** The row of a drink, with the parts that only some rows have. */
export const drinkOf = (id: DrinkId): Drink => drinks[id];

/** What a guest asks for. `shots` is 0 for a drink with no espresso in it. */
export type Order = { drink: DrinkId; temp: Temp; shots: number; pumps: number };
