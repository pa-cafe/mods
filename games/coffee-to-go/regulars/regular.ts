import type { Order } from '../drinks.ts';
import type { Localized, Sticker } from '../types.ts';

/** How a regular asks. The two short forms lean on what the player has written in the notebook. */
export type Ask =
  /** Says the whole order. */
  | { kind: 'order'; order: Order }
  /** "Same as last time": their previous visit's order, with perhaps one change. */
  | { kind: 'same'; change?: Partial<Order> }
  /** "The usual": `Regular.usual`, with perhaps one change. */
  | { kind: 'usual'; change?: Partial<Order> };

export type Visit = {
  day: number;
  /** Seconds after the window opens that they come up the street. */
  at: number;
  ask: Ask;
  /** At the window. */
  says: Localized;
  /** After a cup that earned three stars. */
  thanks: Localized;
  /** Written in the notebook once a cup for this visit earns three stars: what the player learns about the regular. */
  story?: Localized;
};

export type Regular = {
  id: string;
  /** Whose picture stands at the window: a look on BARISTA BLAST!!'s sheet of poses. */
  look: 'claude' | 'grok-bot' | 'muse';
  name: Localized;
  usual: Order;
  /** A cup with this sticker on it, and two stars at least, wins a heart. A story line says which. */
  favourite: Sticker;
  /** Seconds at the window before waiting counts against the cup. */
  patience: number;
  /** In the order they come, across all the days. */
  visits: readonly Visit[];
};
