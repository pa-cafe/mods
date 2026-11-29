import type { Regular } from './regular.ts';

/** Brags, hurries, and tips better than he talks. His usual is the cold brew. */
export const grok = {
  id: 'grok',
  look: 'grok-bot',
  name: { en: 'Grok', 'zh-TW': 'Grok', 'zh-CN': 'Grok', ja: 'Grok', ko: 'Grok' },
  usual: { drink: 'cold-brew', temp: 'iced', sweet: 0, ice: 2 },
  favourite: 'smile',
  patience: 14,
  visits: [
    {
      day: 1, at: 21, ask: { kind: 'order', order: { drink: 'cold-brew', temp: 'iced', sweet: 0, ice: 2 } },
      says: { en: 'Cold brew, no sugar, regular ice. Fast.', 'zh-TW': '冷萃，無糖，正常冰。快一點。', 'zh-CN': '冷萃，无糖，正常冰。快一点。', ja: 'コールドブリュー、砂糖なし、氷はふつう。急ぎで。', ko: '콜드브루, 설탕 없이, 얼음은 보통. 빨리요.' },
      thanks: { en: 'Fast and correct. My dad would be proud.', 'zh-TW': '又快又準，我爸會很滿意。', 'zh-CN': '又快又准，我爸会很满意。', ja: '速くて正確。パパも満足するよ。', ko: '빠르고 정확하네. 우리 아빠도 좋아하겠다.' },
      story: { en: 'Grok checks every claim twice, except the smile on a cup. “A smile needs no fact-checking,” he says.', 'zh-TW': 'Grok 什麼都要查證兩次，只有杯子上的笑臉例外：「笑臉不需要事實查核。」', 'zh-CN': 'Grok 什么都要查证两次，只有杯子上的笑脸例外：“笑脸不需要事实核查。”', ja: 'Grokは何でも二度確認するけれど、カップのスマイルだけは例外。「笑顔にファクトチェックはいらないよ」', ko: 'Grok는 뭐든 두 번 확인하지만 컵에 붙은 웃는 얼굴만은 예외다. “웃음은 팩트체크가 필요 없어.”' },
    },
    {
      day: 2, at: 36, ask: { kind: 'usual' },
      says: { en: 'The usual. You know it.', 'zh-TW': '照舊。你知道的。', 'zh-CN': '照旧。你知道的。', ja: 'いつもの。わかってるよね。', ko: '늘 먹던 걸로. 알지?' },
      thanks: { en: 'See? Nobody makes it like you do. Probably.', 'zh-TW': '你看，沒人做得比你好。大概。', 'zh-CN': '你看，没人做得比你好。大概。', ja: 'ほらね、君の淹れ方が一番。たぶん。', ko: '봐, 너만큼 하는 사람 없다니까. 아마도.' },
    },
    {
      day: 3, at: 4, ask: { kind: 'same', change: { ice: 1 } },
      says: { en: 'Same as last time, but light ice. Ice is a scam.', 'zh-TW': '跟上次一樣，少冰。冰塊都是騙人的。', 'zh-CN': '跟上次一样，少冰。冰块都是骗人的。', ja: '前回と同じで、氷は少なめ。氷って水増しだよね。', ko: '지난번이랑 같게, 얼음은 적게. 얼음은 사기야.' },
      thanks: { en: 'Light ice, more coffee. Honest work.', 'zh-TW': '少冰，咖啡更多，這才叫誠實。', 'zh-CN': '少冰，咖啡更多，这才叫诚实。', ja: '氷少なめでコーヒーたっぷり。誠実だね。', ko: '얼음은 적고 커피는 많고. 정직해서 좋아.' },
      story: { en: 'Grok brags about everything, but he never leaves without saying thank you. He just says it fast.', 'zh-TW': 'Grok 什麼都愛吹，但離開前一定會說謝謝，只是說得很快。', 'zh-CN': 'Grok 什么都爱吹，但离开前一定会说谢谢，只是说得很快。', ja: 'Grokは何でも自慢するけれど、帰る前には必ずお礼を言う。ただ、すごく早口。', ko: 'Grok는 뭐든 자랑하지만 떠나기 전에 꼭 고맙다고 말한다. 다만 아주 빨리.' },
    },
  ],
} as const satisfies Regular;
