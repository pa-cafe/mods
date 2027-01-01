import type { Localized } from './types.ts';
import { upgrades as furnishings, upgradeIds as furnishingIds } from './upgrades.ts';

export const expansionIds = ['brewer', 'cashier', 'twin'] as const;
export type Expansion = typeof expansionIds[number];

const expansions = {
  brewer: {
    price: 200,
    name: { en: 'Auto brewer', 'zh-TW': '自動咖啡機', 'zh-CN': '自动咖啡机', ja: '自動抽出機', ko: '자동 추출기' },
    does: { en: 'Pick the right empty cup, then tap Auto brew to fill it to the line. Add syrup, put the lid on and serve. No pour-overs.', 'zh-TW': '先選對冷熱杯，空杯時按「一鍵沖煮」就會加到刻度。你負責加糖、上蓋和交杯。手沖不適用。', 'zh-CN': '先选对冷热杯，空杯时按“一键冲煮”就会加到刻度。你负责加糖、盖上杯盖和递杯。手冲不适用。', ja: '注文に合う空のカップを選んで「自動抽出」で目盛りまで。シロップ、フタ、お渡しは自分で。ハンドドリップは対象外。', ko: '주문에 맞는 빈 컵을 고르고 자동 추출을 누르면 눈금까지 채워요. 시럽과 뚜껑, 전달은 직접 해요. 핸드드립 제외.' },
    stage: { en: 'Brew bar', 'zh-TW': '自動沖煮吧台', 'zh-CN': '自动冲煮吧台', ja: '抽出バー', ko: '자동 추출 바' },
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
