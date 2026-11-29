import type { Locale } from '../../locales.ts';

/** Text in the cafe's five languages. */
export type Localized = Record<Locale, string>;

export type Temp = 'hot' | 'iced';
/** How much of something: none, a little, the usual. Sweetness is none, half, full; ice is none, light, regular. */
export type Level = 0 | 1 | 2;
export const levels = [0, 1, 2] as const satisfies readonly Level[];

/** What a sticker on the lid shows. */
export type Sticker = 'smile' | 'heart' | 'star';
export const stickers = ['smile', 'heart', 'star'] as const satisfies readonly Sticker[];

/** What can be wrong with a cup handed out of the window. */
export type Mark = 'drink' | 'temp' | 'sweet' | 'ice' | 'fill' | 'lid' | 'sleeve' | 'wait';
