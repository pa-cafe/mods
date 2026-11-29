// The three days of the slice: their weather, and the forecast the evening before, which hints at what people will ask for.
import type { Localized } from './types.ts';

export type Weather = 'sunny' | 'rain' | 'dusk';
type Day = { weather: Weather; name: Localized; forecast: Localized };

export const days = [
  {
    weather: 'sunny',
    name: { en: 'Morning rush', 'zh-TW': '早晨尖峰', 'zh-CN': '早晨高峰', ja: '朝のラッシュ', ko: '아침 러시' },
    forecast: { en: 'Sunny and bright. The morning commuters will want something cold.', 'zh-TW': '晴朗明亮，早上通勤的人大概會想來點冰的。', 'zh-CN': '晴朗明亮，早上通勤的人大概会想来点冰的。', ja: '快晴。朝の通勤客は冷たいものが欲しくなりそう。', ko: '맑고 화창해요. 출근길 손님들은 시원한 걸 찾을 거예요.' },
  },
  {
    weather: 'rain',
    name: { en: 'Rainy day', 'zh-TW': '下雨天', 'zh-CN': '下雨天', ja: '雨の日', ko: '비 오는 날' },
    forecast: { en: 'Rain is on the way. People will want something hot.', 'zh-TW': '明天會下雨，大家應該會想喝熱的。', 'zh-CN': '明天会下雨，大家应该会想喝热的。', ja: '明日は雨。温かいものが欲しくなりそう。', ko: '내일은 비가 와요. 따뜻한 걸 찾는 사람이 많을 거예요.' },
  },
  {
    weather: 'dusk',
    name: { en: 'Clear dusk', 'zh-TW': '晴朗的黃昏', 'zh-CN': '晴朗的黄昏', ja: '晴れた夕暮れ', ko: '맑은 해 질 녘' },
    forecast: { en: 'A clear evening with a golden sky. Iced drinks may be back.', 'zh-TW': '明天傍晚天晴，天空會是金色的，冰飲可能會回來。', 'zh-CN': '明天傍晚天晴，天空会是金色的，冰饮可能会回来。', ja: '明日は晴れて、夕焼けがきれいそう。冷たい飲み物が戻ってくるかも。', ko: '내일 저녁은 맑고 하늘이 금빛이에요. 시원한 음료가 다시 나갈지도 몰라요.' },
  },
] as const satisfies readonly Day[];
