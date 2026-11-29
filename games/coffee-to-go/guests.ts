// The people who come to the window. Any of them may come on any day and ask for anything on the menu; what is their
// own is how they look, how long they will stand there, and what they say to a perfect cup. Adding one is adding a row.
import type { Localized } from './types.ts';

type Guest = {
  /** Whose picture stands at the window: a look on BARISTA BLAST!!'s sheet of poses. */
  look: 'claude' | 'grok-bot' | 'muse' | 'gemini' | 'deepseek' | 'qwen' | 'doubao';
  name: Localized;
  /** Seconds at the window before waiting counts against the cup. */
  patience: number;
  /** After a cup that earned three stars. */
  thanks: Localized;
};
const named = (name: string): Localized => ({ en: name, 'zh-TW': name, 'zh-CN': name, ja: name, ko: name });

export const guests = {
  claude: {
    look: 'claude', name: named('Claude'), patience: 30,
    thanks: { en: 'Exactly right. Thank you!', 'zh-TW': '完全正確，謝謝你！', 'zh-CN': '完全正确，谢谢你！', ja: 'その通りです。ありがとう！', ko: '딱 맞아요. 감사합니다!' },
  },
  muse: {
    look: 'muse', name: named('Muse'), patience: 32,
    thanks: { en: 'It is beautiful! Like a little painting.', 'zh-TW': '好漂亮！像一幅小畫。', 'zh-CN': '好漂亮！像一幅小画。', ja: 'きれい！小さな絵みたい。', ko: '예뻐요! 작은 그림 같아요.' },
  },
  grok: {
    look: 'grok-bot', name: named('Grok'), patience: 22,
    thanks: { en: 'Fast and correct. My dad would be proud.', 'zh-TW': '又快又準，我爸會很滿意。', 'zh-CN': '又快又准，我爸会很满意。', ja: '速くて正確。パパも満足するよ。', ko: '빠르고 정확하네. 우리 아빠도 좋아하겠다.' },
  },
  gemini: {
    look: 'gemini', name: named('Gemini'), patience: 28,
    thanks: { en: 'Both of me agree: perfect.', 'zh-TW': '我們兩個都同意：完美。', 'zh-CN': '我们两个都同意：完美。', ja: 'ふたりとも意見が一致。完璧。', ko: '우리 둘 다 같은 생각이에요. 완벽해요.' },
  },
  deepseek: {
    look: 'deepseek', name: named('DeepSeek'), patience: 34,
    thanks: { en: 'I thought about it for a long time. It is very good.', 'zh-TW': '我想了很久，這杯非常好。', 'zh-CN': '我想了很久，这杯非常好。', ja: 'じっくり考えました。とてもおいしい。', ko: '오래 생각해 봤는데, 아주 좋아요.' },
  },
  qwen: {
    look: 'qwen', name: named('Qwen'), patience: 26,
    thanks: { en: 'A thousand thanks. One for every question I have.', 'zh-TW': '千言萬語，謝謝你這一杯。', 'zh-CN': '千言万语，谢谢你这一杯。', ja: '千の質問より、この一杯。ありがとう。', ko: '천 마디 말보다 이 한 잔이네요. 고마워요.' },
  },
  doubao: {
    look: 'doubao', name: named('Doubao'), patience: 26,
    thanks: { en: 'Yay! Just how I like it!', 'zh-TW': '耶！就是我喜歡的味道！', 'zh-CN': '耶！就是我喜欢的味道！', ja: 'やった！これこれ、この味！', ko: '야호! 딱 내가 좋아하는 맛!' },
  },
} as const satisfies Record<string, Guest>;

export type GuestId = keyof typeof guests;
export const guestIds = Object.keys(guests) as readonly GuestId[];
