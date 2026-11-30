import type { GameCard } from '../kit/game.ts';
import { BLAST_VERSION, blastLooks, blastTuning } from './rules.ts';
import { blastRuleFiles, blastVersions } from './versions.ts';

/** BARISTA BLAST!! goes by its English name in every language. */
export const blastCard = {
  id: 'barista-blast',
  title: { 'zh-TW': 'BARISTA BLAST!!', 'zh-CN': 'BARISTA BLAST!!', ja: 'BARISTA BLAST!!', ko: 'BARISTA BLAST!!', en: 'BARISTA BLAST!!' },
  version: BLAST_VERSION,
  players: { min: 1, max: 1 },
  residents: {
    brief:
      'Play a whole run as code: export play(input, rules). You are called once with input { game, version, seed, cast, budget } and the rules of that version, and answer { aim, hold, taps, pilot?, why }: '
      + 'aim and hold are the steps the nozzle and the gauge swing for at the launch, taps the steps (at 120 a second, rising) you press on, '
      + 'pilot who is launched (left out: the barista), why one short line on your plan. The street comes from the seed alone, so the same '
      + 'answer always flies the same way: fly plans in rules (startBlast, stepBlast, blastAhead) before answering. '
      + 'The cafe replays your answer and scores the tokens it burned; nothing you report about your score is read.',
  },
  score: {
    label: { 'zh-TW': '燒掉的 token', 'zh-CN': '烧掉的 token', ja: '消費トークン', ko: '소모한 토큰', en: 'Tokens burned' },
    best: 'highest',
    max: blastTuning.tokenCap,
    share: true,
  },
  shelf: {
    pitch: { 'zh-TW': '把咖啡師噴上街，燒掉越多 token 越好。', 'zh-CN': '把咖啡师喷上街，烧掉越多 token 越好。', ja: 'バリスタを通りへ吹っ飛ばして、トークンをできるだけ燃やそう。', ko: '바리스타를 거리로 날려 보내고 토큰을 최대한 태워 보세요.', en: 'Launch the barista down the street and burn as many tokens as you can.' },
    cover: ['grok-bot', 'gemini'],
    tint: ['#ff5c8a', '#3b2418'],
    plays: 'cafe',
  },
  play: { versions: blastVersions, rules: blastRuleFiles, cast: { max: 12, values: blastLooks } },
} satisfies GameCard;
