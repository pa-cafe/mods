import type { Locale } from '../../locales.ts';

/** Text in the cafe's five languages. */
export type Localized = Record<Locale, string>;

export type Temp = 'hot' | 'iced';

/** What can be wrong with a cup handed out of the window. */
export type Mark = 'drink' | 'temp' | 'shots' | 'pumps' | 'flavour' | 'fill' | 'brew' | 'lid' | 'wait' | 'bonk';
