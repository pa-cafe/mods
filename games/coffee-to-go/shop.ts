import type { Localized } from './types.ts';
import { upgrades as furnishings, upgradeIds as furnishingIds } from './upgrades.ts';

export const expansionIds = ['brewer', 'cashier', 'twin'] as const;
export type Expansion = typeof expansionIds[number];

const expansions = {
  brewer: {
    price: 200,
    name: { en: 'Auto brewer', 'zh-TW': '定量咖啡機', 'zh-CN': '定量咖啡机', ja: '自動抽出機', ko: '자동 추출기' },
    does: { en: 'Tap once for shots and a filled cup. Finish by hand. Excludes pour-overs.', 'zh-TW': '一鍵萃取、注到刻度。調味和手沖留給你。', 'zh-CN': '一键萃取、注到刻度。调味和手冲留给你。', ja: 'ワンタップで抽出して目盛りまで注ぐ。味付けとハンドドリップはおまかせ。', ko: '한 번에 추출해 눈금까지 채워요. 시럽과 핸드드립은 직접 해요.' },
    stage: { en: 'Brew bar', 'zh-TW': '定量吧台', 'zh-CN': '定量吧台', ja: '抽出バー', ko: '자동 추출 바' },
  },
  cashier: {
    price: 420,
    name: { en: 'Staffed till', 'zh-TW': '夥伴收銀台', 'zh-CN': '伙伴收银台', ja: 'おまかせレジ', ko: '직원 계산대' },
    does: { en: 'Your bean keeper takes payments and gives change when free.', 'zh-TW': '管咖啡豆的夥伴有空時會收款、找零。', 'zh-CN': '管咖啡豆的伙伴有空时会收款、找零。', ja: '豆の担当が手の空いた時に会計とお釣りを引き受ける。', ko: '원두 담당이 한가할 때 결제와 거스름돈을 맡아요.' },
    stage: { en: 'Team café', 'zh-TW': '夥伴小店', 'zh-CN': '伙伴小店', ja: 'チームカフェ', ko: '팀 카페' },
  },
  twin: {
    price: 800,
    name: { en: 'Second bar', 'zh-TW': '第二吧台', 'zh-CN': '第二吧台', ja: '第2カウンター', ko: '두 번째 바' },
    does: { en: 'Before taking a cup, let your milk keeper make one in parallel. First order for two, plus two extra rush guests.', 'zh-TW': '拿杯前可請管牛奶的夥伴同步做一杯。每天首單兩杯，尖峰多兩位客人。', 'zh-CN': '拿杯前可请管牛奶的伙伴同步做一杯。每天首单两杯，高峰多两位客人。', ja: 'カップを取る前にミルク担当に1杯おまかせ。毎朝の初注文は2杯、ピーク時のお客は2人増える。', ko: '컵을 들기 전에 우유 담당에게 한 잔을 맡겨요. 첫 주문은 두 잔, 혼잡 시간에는 손님 두 명이 더 와요.' },
    stage: { en: 'Twin-bar café', 'zh-TW': '雙吧台咖啡店', 'zh-CN': '双吧台咖啡店', ja: 'ダブルバーカフェ', ko: '더블 바 카페' },
  },
} as const satisfies Record<Expansion, { price: number; name: Localized; does: Localized; stage: Localized }>;

export const upgrades = { ...furnishings, ...expansions };
export type UpgradeId = keyof typeof upgrades;
export const upgradeIds = [...furnishingIds, ...expansionIds] as const;
export const nextExpansion = (owned: readonly UpgradeId[]) => expansionIds.find(id => !owned.includes(id));
export const stageOf = (owned: readonly UpgradeId[]) => expansionIds.findLast(id => owned.includes(id));

export function canBuy(owned: readonly UpgradeId[], purse: number, id: UpgradeId) {
  return upgradeIds.includes(id) && !owned.includes(id) && purse >= upgrades[id].price &&
    (id in furnishings || nextExpansion(owned) === id);
}
