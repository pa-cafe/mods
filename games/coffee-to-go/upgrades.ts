// What the takings can buy after the window shuts for the day. Each is bought once, stays for the rest of the game, and
// stands in the picture from the next morning. The rules read what each does from here and name no upgrade themselves.
import type { Localized } from './types.ts';

export const upgrades = {
  awning: {
    price: 300,
    /** Guests stand this much longer before waiting counts against them. */
    patience: 1.25,
    name: { en: 'Awning', 'zh-TW': '遮陽棚', 'zh-CN': '遮阳棚', ja: 'ひさし', ko: '차양' },
    does: { en: 'Shade over the line: guests wait a quarter longer.', 'zh-TW': '排隊的人有遮蔭：客人多等四分之一的時間。', 'zh-CN': '排队的人有遮荫：客人多等四分之一的时间。', ja: '列に日陰ができて、お客さんが4分の1長く待ってくれる。', ko: '줄에 그늘이 생겨 손님이 4분의 1 더 기다려요.' },
  },
  guide: {
    price: 250,
    /** How much wider either side of the line counts as filled to it. */
    band: 3,
    name: { en: 'Marked cups', 'zh-TW': '刻度杯', 'zh-CN': '刻度杯', ja: '目盛りカップ', ko: '눈금 컵' },
    does: { en: 'A wider band to pour to.', 'zh-TW': '倒到刻度的範圍變寬。', 'zh-CN': '倒到刻度的范围变宽。', ja: '注ぐ目安の帯が広くなる。', ko: '따르는 기준 띠가 넓어져요.' },
  },
  neon: {
    price: 400,
    /** Every tip is multiplied by this. */
    tip: 1.25,
    name: { en: 'Neon sign', 'zh-TW': '霓虹招牌', 'zh-CN': '霓虹招牌', ja: 'ネオン看板', ko: '네온 간판' },
    does: { en: 'A sign people remember: tips a quarter bigger.', 'zh-TW': '讓人記得的招牌：小費多四分之一。', 'zh-CN': '让人记得的招牌：小费多四分之一。', ja: '覚えてもらえる看板で、チップが4分の1増える。', ko: '기억에 남는 간판: 팁이 4분의 1 늘어요.' },
  },
  lights: {
    price: 450,
    /** How many fewer perfect cups in a row set off a fever. */
    fever: 1,
    name: { en: 'String lights', 'zh-TW': '串燈', 'zh-CN': '串灯', ja: 'ストリングライト', ko: '전구 줄' },
    does: { en: 'A fever starts one perfect cup sooner.', 'zh-TW': '熱潮少一杯完美就會開始。', 'zh-CN': '热潮少一杯完美就会开始。', ja: 'フィーバーがパーフェクト1杯ぶん早く始まる。', ko: '피버가 완벽한 한 잔 더 빨리 시작돼요.' },
  },
} as const satisfies Record<string, { price: number; name: Localized; does: Localized; patience?: number; band?: number; tip?: number; fever?: number }>;
export type UpgradeId = keyof typeof upgrades;
export const upgradeIds = Object.keys(upgrades) as readonly UpgradeId[];
