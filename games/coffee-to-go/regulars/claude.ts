import type { Regular } from './regular.ts';

/** Ships his work at dusk. Orders the same slow cup every time and says so in as few words as he can. */
export const claude = {
  id: 'claude',
  look: 'claude',
  name: { en: 'Claude', 'zh-TW': 'Claude', 'zh-CN': 'Claude', ja: 'Claude', ko: 'Claude' },
  usual: { drink: 'pour-over', temp: 'hot', sweet: 0, ice: 0 },
  favourite: 'star',
  patience: 18,
  visits: [
    {
      day: 1, at: 3, ask: { kind: 'order', order: { drink: 'pour-over', temp: 'hot', sweet: 0, ice: 0 } },
      says: { en: 'One pour-over, hot, no sugar, please.', 'zh-TW': '一杯手沖，熱的，不加糖。', 'zh-CN': '一杯手冲，热的，不加糖。', ja: 'ハンドドリップをホットで、砂糖なしでお願いします。', ko: '핸드드립 따뜻하게, 설탕 없이 주세요.' },
      thanks: { en: 'Exactly right. Thank you!', 'zh-TW': '完全正確，謝謝你！', 'zh-CN': '完全正确，谢谢你！', ja: 'その通りです。ありがとう！', ko: '딱 맞아요. 감사합니다!' },
      story: { en: 'Claude gives a gold star to anything that works the first time.', 'zh-TW': 'Claude 說，第一次就做對的東西，值得一顆金色小星星。', 'zh-CN': 'Claude 说，第一次就做对的东西，值得一颗金色小星星。', ja: 'Claudeは、一回でうまくいったものに金の星をあげる主義だ。', ko: 'Claude는 한 번에 제대로 된 것에는 금색 별을 하나 붙여 준다고 한다.' },
    },
    {
      day: 2, at: 4, ask: { kind: 'same' },
      says: { en: 'Same as last time, thanks.', 'zh-TW': '跟上次一樣，麻煩了。', 'zh-CN': '跟上次一样，麻烦了。', ja: '前回と同じでお願いします。', ko: '지난번이랑 같은 걸로 부탁해요.' },
      thanks: { en: 'Still right. You have a good memory.', 'zh-TW': '還是對的，你記性真好。', 'zh-CN': '还是对的，你记性真好。', ja: '今日も正解。記憶力がいいですね。', ko: '오늘도 정답이에요. 기억력이 좋네요.' },
    },
    {
      day: 3, at: 32, ask: { kind: 'usual', change: { sweet: 1 } },
      says: { en: 'The usual, with half sugar tonight.', 'zh-TW': '老樣子，今晚半糖。', 'zh-CN': '老样子，今晚半糖。', ja: 'いつもので、今夜は甘さ半分で。', ko: '늘 먹던 걸로, 오늘은 설탕 반만요.' },
      thanks: { en: 'Something sweet at the end of the day. Perfect.', 'zh-TW': '一天的最後來點甜的，剛剛好。', 'zh-CN': '一天的最后来点甜的，刚刚好。', ja: '一日の終わりに甘いの。ぴったりです。', ko: '하루 끝엔 달달한 게 딱이네요.' },
      story: { en: 'He ships his work at dusk. A warm cup in his hands is half the ceremony.', 'zh-TW': '他習慣在黃昏把作品上線，手裡捧著一杯熱的，儀式才算完整。', 'zh-CN': '他习惯在黄昏把作品上线，手里捧着一杯热的，仪式才算完整。', ja: '彼は夕暮れに作品を公開する。温かいカップがあって、やっと儀式になる。', ko: '그는 해 질 녘에 작업물을 올린다. 손에 따뜻한 컵이 있어야 의식이 완성된다.' },
    },
  ],
} as const satisfies Regular;
