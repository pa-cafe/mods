// What the game asks of its picture, and nothing more: who is in the line, what is on the counter, what the weather is
// and where a head is on the screen. The game owns the rules and the pace; the picture owns how it looks. Where there is
// no WebGL the game has none, and plays on without it.
import type { Weather } from '../days.ts';
import type { LiquidId } from '../drinks.ts';
import type { Cup } from '../rules.ts';
import type { UpgradeId } from '../upgrades.ts';
import type { Look } from './sprites.ts';

/** Someone in the line: who, the number they have come to pick up (0 for a guest who orders at the window), and whether they have waited past their patience. */
export type Queued = { key: string; look: Look; rider: number; late: boolean };
/** Where something on the picture is on the canvas, in CSS pixels, and whether it can be seen. */
export type Spot = { x: number; y: number; on: boolean };

export interface Picture {
  /** The canvas has changed size. */
  resize(): void;
  /** A new day: nobody is in the street, the weather is this, and the kiosk has this many of its tools and these upgrades. */
  start(weather: Weather, tools: number, owned: readonly UpgradeId[]): void;
  /** How far through the day the clock is, 0 at opening and 1 at closing: the light follows it toward evening. */
  daylight(share: number): void;
  /** Who is in the line, front first. Newcomers walk in from the left; the ones already there step along. */
  line(queued: readonly Queued[]): void;
  /** The cup on the bench, what is running into it, if anything, and whether the barista leans over it to pour a heart. */
  bench(cup: Cup | null, pouring: LiquidId | null, leaning: boolean): void;
  /** The front guest took `cup` through the window, with the face their stars earned. They go off when they are out of the line. */
  served(key: string, stars: 0 | 1 | 2 | 3, cup: Cup): void;
  /** The cup on the bench was set aside, in a carrier or a bag: it goes to the side of the bench, and not into the bin. */
  kept(cup: Cup): void;
  /** What stands ready at the side of the bench: how many cups wait in the carrier, and the bags of the online orders in hand. */
  shelf(carried: number, bags: readonly { number: number; full: boolean }[]): void;
  /** Set from the user's choice of calm: the camera cuts instead of easing, and nothing sways, flickers or falls. */
  calm: boolean;
  /** Above the front guest's head once they stand at the window, and above the head of the guest who has just left. Updated by `draw`. */
  readonly heads: { front: Spot; leaving: Spot };
  draw(now: number, dt: number): void;
  dispose(): void;
}
