import type { GameCard } from '../kit/game.ts';
import { TOGO_VERSION } from './rules.ts';

export const togoCard = {
  id: 'coffee-to-go',
  title: { 'zh-TW': '外帶咖啡店', 'zh-CN': '外带咖啡店', ja: 'テイクアウト珈琲店', ko: '테이크아웃 커피', en: 'Coffee To Go' },
  version: TOGO_VERSION,
  players: { min: 1, max: 1 },
  residents: false,
} satisfies GameCard;
