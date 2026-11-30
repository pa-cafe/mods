// The five days: their weather, how many come to the window, how many of them want it hot, and the forecast the evening
// before, which hints at that. Who comes and what they ask for is drawn afresh for every game, in the rules.
import type { Localized } from './types.ts';

export type Weather = 'sunny' | 'rain' | 'dusk';
type Day = {
  weather: Weather; name: Localized; forecast: Localized;
  guests: number;
  /** The share of guests who want a hot cup, where the drink comes both ways. */
  hot: number;
};

export const days = [
  {
    weather: 'sunny', guests: 4, hot: 0.4,
    name: { en: 'Morning rush', 'zh-TW': '早晨尖峰', 'zh-CN': '早晨高峰', ja: '朝のラッシュ', ko: '아침 러시' },
    forecast: { en: 'Sunny and bright. The morning commuters will want something cold.', 'zh-TW': '晴朗明亮，早上通勤的人大概會想來點冰的。', 'zh-CN': '晴朗明亮，早上通勤的人大概会想来点冰的。', ja: '快晴。朝の通勤客は冷たいものが欲しくなりそう。', ko: '맑고 화창해요. 출근길 손님들은 시원한 걸 찾을 거예요.' },
  },
  {
    weather: 'rain', guests: 5, hot: 0.85,
    name: { en: 'Rainy day', 'zh-TW': '下雨天', 'zh-CN': '下雨天', ja: '雨の日', ko: '비 오는 날' },
    forecast: { en: 'Rain is on the way. People will want something hot.', 'zh-TW': '明天會下雨，大家應該會想喝熱的。', 'zh-CN': '明天会下雨，大家应该会想喝热的。', ja: '明日は雨。温かいものが欲しくなりそう。', ko: '내일은 비가 와요. 따뜻한 걸 찾는 사람이 많을 거예요.' },
  },
  {
    weather: 'dusk', guests: 6, hot: 0.5,
    name: { en: 'Clear dusk', 'zh-TW': '晴朗的黃昏', 'zh-CN': '晴朗的黄昏', ja: '晴れた夕暮れ', ko: '맑은 해 질 녘' },
    forecast: { en: 'A clear evening with a golden sky. Hot and iced, half and half.', 'zh-TW': '明天傍晚天晴，天空會是金色的，冷熱大概各半。', 'zh-CN': '明天傍晚天晴，天空会是金色的，冷热大概各半。', ja: '明日は晴れて、夕焼けがきれいそう。ホットとアイスは半々かな。', ko: '내일 저녁은 맑고 하늘이 금빛이에요. 따뜻한 것과 시원한 것이 반반일 거예요.' },
  },
  {
    weather: 'sunny', guests: 7, hot: 0.25,
    name: { en: 'Weekend market', 'zh-TW': '假日市集', 'zh-CN': '假日市集', ja: '週末マーケット', ko: '주말 장터' },
    forecast: { en: 'A hot weekend, and a market on the street. A long line, nearly all of it iced.', 'zh-TW': '明天是大熱天，街上有市集。隊伍會很長，幾乎都要冰的。', 'zh-CN': '明天是大热天，街上有市集。队伍会很长，几乎都要冰的。', ja: '明日は暑い週末で、通りにマーケットが出ます。列は長く、ほとんどアイス。', ko: '내일은 더운 주말이고 거리에 장이 서요. 줄이 길고 거의 다 시원한 걸 찾을 거예요.' },
  },
  {
    weather: 'dusk', guests: 8, hot: 0.6,
    name: { en: 'Festival night', 'zh-TW': '祭典之夜', 'zh-CN': '祭典之夜', ja: 'お祭りの夜', ko: '축제의 밤' },
    forecast: { en: 'The festival is tomorrow evening. Everyone on the street will stop by.', 'zh-TW': '明天傍晚是祭典，整條街的人都會過來。', 'zh-CN': '明天傍晚是祭典，整条街的人都会过来。', ja: '明日の夕方はお祭り。通りのみんなが寄っていきます。', ko: '내일 저녁은 축제예요. 거리의 모두가 들를 거예요.' },
  },
] as const satisfies readonly Day[];

/**
 * The day of that number. The five above are the season; a kiosk that made the goal of the last keeps its window open
 * after it, on evenings and market days as busy as the last, for as long as it goes on making its goal.
 */
export const dayAt = (day: number): Day => days[day - 1] ?? { ...days[2 + (day - days.length - 1) % 3], guests: days[days.length - 1].guests };
/** How many days past the season this one is. */
export const overtime = (day: number) => Math.max(0, day - days.length);
