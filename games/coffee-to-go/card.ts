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
    pitch: { 'zh-TW': '聽完點單、做好飲料，從窗口遞出去。', 'zh-CN': '听完点单、做好饮品，从窗口递出去。', ja: '注文を聞いて、ドリンクを作って、窓から手渡そう。', ko: '주문을 듣고 음료를 만들어 창문으로 건네세요.', en: 'Take the order, pour the drink, and hand it out of the window.' },
    cover: ['muse', 'claude'],
    tint: ['#c98b5a', '#3b2418'],
    plays: 'one',
  },
} satisfies GameCard;
