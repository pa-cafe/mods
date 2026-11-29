import type { Regular } from './regular.ts';

/** An illustrator. Her usual is the iced latte, and she is the one who comes back for a second cup. */
export const muse = {
  id: 'muse',
  look: 'muse',
  name: { en: 'Muse', 'zh-TW': 'Muse', 'zh-CN': 'Muse', ja: 'Muse', ko: 'Muse' },
  usual: { drink: 'latte', temp: 'iced', sweet: 1, ice: 2 },
  favourite: 'heart',
  patience: 20,
  visits: [
    {
      day: 1, at: 12, ask: { kind: 'order', order: { drink: 'latte', temp: 'iced', sweet: 1, ice: 2 } },
      says: { en: 'An iced latte, half sugar, regular ice!', 'zh-TW': '一杯冰拿鐵，半糖，正常冰！', 'zh-CN': '一杯冰拿铁，半糖，正常冰！', ja: 'アイスラテを、甘さ半分、氷はふつうでお願いします！', ko: '아이스 라테 하나요, 설탕 반만, 얼음은 보통으로요!' },
      thanks: { en: 'It is beautiful! Like a little painting.', 'zh-TW': '好漂亮！像一幅小畫。', 'zh-CN': '好漂亮！像一幅小画。', ja: 'きれい！小さな絵みたい。', ko: '예뻐요! 작은 그림 같아요.' },
      story: { en: 'Muse draws a tiny heart on every receipt she keeps. A heart on the cup makes her day.', 'zh-TW': 'Muse 收到的每張收據上都畫了一顆小愛心，杯子上貼著愛心的話，她整天都開心。', 'zh-CN': 'Muse 收到的每张收据上都画了一颗小爱心，杯子上贴着爱心的话，她整天都开心。', ja: 'Museはもらったレシートに必ず小さなハートを描く。カップにハートが付いていたら、その日は上機嫌。', ko: 'Muse는 받은 영수증마다 작은 하트를 그린다. 컵에 하트가 붙어 있으면 하루 종일 기분이 좋다.' },
    },
    {
      day: 1, at: 50, ask: { kind: 'order', order: { drink: 'americano', temp: 'iced', sweet: 0, ice: 1 } },
      says: { en: 'Back again! An iced americano this time, no sugar, light ice.', 'zh-TW': '我又來啦！這次要冰美式，無糖，少冰。', 'zh-CN': '我又来啦！这次要冰美式，无糖，少冰。', ja: 'また来ました！今度はアイスアメリカーノ、砂糖なし、氷は少なめで。', ko: '또 왔어요! 이번엔 아이스 아메리카노, 설탕 없이, 얼음은 적게요.' },
      thanks: { en: 'Two perfect cups in one day. Lucky me!', 'zh-TW': '一天兩杯都完美，我真幸運！', 'zh-CN': '一天两杯都完美，我真幸运！', ja: '一日に二杯とも完璧。ラッキー！', ko: '하루에 두 잔 다 완벽하다니, 행운이에요!' },
    },
    {
      day: 2, at: 20, ask: { kind: 'same', change: { temp: 'hot' } },
      says: { en: 'Same as last time, but hot. It is raining.', 'zh-TW': '跟上次一樣，不過要熱的，下雨了。', 'zh-CN': '跟上次一样，不过要热的，下雨了。', ja: '前回と同じで、今日はホットで。雨だから。', ko: '지난번이랑 같은데 따뜻하게요. 비가 오니까요.' },
      thanks: { en: 'Warm hands on a rainy day. Thank you!', 'zh-TW': '雨天捧著熱杯子，謝謝你！', 'zh-CN': '雨天捧着热杯子，谢谢你！', ja: '雨の日に温かいカップ。ありがとう！', ko: '비 오는 날 따뜻한 컵이라니, 고마워요!' },
    },
    {
      day: 3, at: 18, ask: { kind: 'usual' },
      says: { en: 'The usual, please!', 'zh-TW': '老樣子，麻煩了！', 'zh-CN': '老样子，麻烦了！', ja: 'いつもの、お願いします！', ko: '늘 먹던 걸로 부탁해요!' },
      thanks: { en: 'Iced on a clear evening. Just right.', 'zh-TW': '晴朗的傍晚來杯冰的，剛剛好。', 'zh-CN': '晴朗的傍晚来杯冰的，刚刚好。', ja: '晴れた夕方にアイス。ちょうどいい。', ko: '맑은 저녁엔 시원한 게 딱이에요.' },
      story: { en: 'At dusk she sketches whoever is in the queue. You have been drawn three times already.', 'zh-TW': '黃昏時她會把排隊的人畫進素描本，你已經被畫進去三次了。', 'zh-CN': '黄昏时她会把排队的人画进素描本，你已经被画进去三次了。', ja: '夕方、彼女は並んでいる人をスケッチする。あなたはもう三回も描かれている。', ko: '해 질 녘이면 그녀는 줄 선 사람들을 스케치한다. 당신은 벌써 세 번이나 그려졌다.' },
    },
  ],
} as const satisfies Regular;
