import type { GameCard } from '../kit/game.ts';
import { TOGO_VERSION } from './rules.ts';
import { TOGO_SCORE_MAX } from './versions.ts';

export const togoCard = {
  id: 'coffee-to-go',
  title: { 'zh-TW': '外帶咖啡店', 'zh-CN': '外带咖啡店', ja: 'テイクアウト珈琲店', ko: '테이크아웃 커피', en: 'Coffee To Go' },
  version: TOGO_VERSION,
  players: { min: 1, max: 1 },
  residents: false,
  score: {
    label: { 'zh-TW': '一季營收', 'zh-CN': '一季营收', ja: 'シーズンの売上', ko: '시즌 매출', en: 'Season takings' },
    best: 'highest',
    max: TOGO_SCORE_MAX,
    share: true,
  },
  shelf: {
    pitch: { 'zh-TW': '親手做第一杯，賺錢添購設備，和夥伴一起開雙吧台。', 'zh-CN': '亲手做第一杯，赚钱添购设备，和伙伴一起开双吧台。', ja: '最初の一杯は手作り。売上で設備をそろえ、仲間と二つのカウンターを切り盛りしよう。', ko: '첫 잔은 직접 만들고, 번 돈으로 장비를 사서 동료와 두 개의 바를 운영하세요.', en: 'Make your first cup by hand. Spend your takings on equipment and run two bars with your crew.' },
    cover: ['muse', 'claude'],
    tint: ['#c98b5a', '#3b2418'],
    plays: 'one',
  },
} satisfies GameCard;
