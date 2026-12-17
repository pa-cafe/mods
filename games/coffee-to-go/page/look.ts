// What the picture is told, as plain data: how each day's weather lights the scene, where the camera stands for each
// framing, and what the cup on the bench shows for a cup of the rules. No three.js and no browser here, so the
// choices can be tested without a screen.
import type { Weather } from '../days.ts';
import { drinkOf, liquidIds, syrupIds, type LiquidId, type SyrupId } from '../drinks.ts';
import { fillOf, heading, linesOf, madeAs, togoTuning as T, type Art, type Cup } from '../rules.ts';

type Vec = readonly [number, number, number];

export type WeatherLook = {
  /** The sky from the top down to the horizon, and the haze it fades into. */
  sky: readonly [string, string, string, string];
  fog: { color: string; near: number; far: number };
  /** Where the sun is, as a direction from the street toward it, and how hard it shines. A sun low enough to show gets a disc. */
  sun: { color: string; power: number; toward: Vec; disc: boolean };
  fill: { sky: string; ground: string; power: number };
  /** How strongly the lamp over the counter burns, and how much the street lamps and shop windows glow (1 is how they were built). */
  lantern: number;
  glow: number;
  /** Multiplies the guests' pictures, so the day's light reaches them. */
  tint: string;
  /** How many of the rain streaks are falling, and how wet the pavement shines. */
  rain: number;
  wet: number;
  pavement: { walk: string; road: string };
};

export const looks: Record<Weather, WeatherLook> = {
  sunny: {
    sky: ['#4F8FE0', '#8DBBEA', '#C9E0F0', '#F8EBD0'],
    fog: { color: '#E6EBEE', near: 22, far: 190 },
    sun: { color: '#FFF0D0', power: 3.1, toward: [-0.5, 0.78, -0.42], disc: false },
    fill: { sky: '#CFE3F5', ground: '#B8A58B', power: 1.55 },
    lantern: 0, glow: 0.55, tint: '#FFFFFF', rain: 0, wet: 0,
    pavement: { walk: '#DDCCB2', road: '#6A6670' },
  },
  rain: {
    sky: ['#5E6B79', '#7C8895', '#9BA6B0', '#B9C1C8'],
    fog: { color: '#A3ADB5', near: 8, far: 85 },
    sun: { color: '#C5D3E2', power: 0.55, toward: [0.1, 0.95, -0.3], disc: false },
    fill: { sky: '#A9B8C8', ground: '#5B5A64', power: 1.2 },
    lantern: 5, glow: 2.1, tint: '#B9C6D6', rain: 1, wet: 1,
    pavement: { walk: '#8E8A8C', road: '#3E4048' },
  },
  dusk: {
    sky: ['#34508F', '#9C6BA3', '#F29A66', '#FFD28A'],
    fog: { color: '#F2B98A', near: 16, far: 150 },
    sun: { color: '#FFB067', power: 3.4, toward: [0.38, 0.17, -0.9], disc: true },
    fill: { sky: '#B58AA8', ground: '#7A5A4A', power: 0.95 },
    lantern: 4, glow: 1.9, tint: '#FFC79A', rain: 0, wet: 0.25,
    pavement: { walk: '#C9A27A', road: '#4B3F4A' },
  },
};

/** Where each weather's day ends up by closing: a sunny day turns golden, a rainy one dims, a dusk goes on into the night. */
const evenings: Record<Weather, WeatherLook> = {
  sunny: {
    sky: ['#3E5FA8', '#B07FA6', '#F2A56E', '#FFD79A'],
    fog: { color: '#F0C49A', near: 18, far: 160 },
    sun: { color: '#FFB36B', power: 3.0, toward: [0.4, 0.2, -0.9], disc: true },
    fill: { sky: '#C29AAE', ground: '#7E604E', power: 1.05 },
    lantern: 3.5, glow: 1.7, tint: '#FFD2A8', rain: 0, wet: 0,
    pavement: { walk: '#D1AE86', road: '#54485A' },
  },
  rain: {
    sky: ['#2E3644', '#45505F', '#5E6A78', '#7A8590'],
    fog: { color: '#6E7884', near: 7, far: 70 },
    sun: { color: '#9FB0C4', power: 0.3, toward: [0.2, 0.6, -0.7], disc: false },
    fill: { sky: '#7D8CA0', ground: '#3E3D47', power: 0.9 },
    lantern: 6.5, glow: 2.8, tint: '#A4B2C6', rain: 1, wet: 1,
    pavement: { walk: '#6C6A70', road: '#2C2E36' },
  },
  dusk: {
    sky: ['#0D1430', '#24305E', '#5A4676', '#B0707A'],
    fog: { color: '#5D4A66', near: 12, far: 120 },
    sun: { color: '#FF8E5E', power: 1.2, toward: [0.38, 0.04, -0.92], disc: true },
    fill: { sky: '#5E5A88', ground: '#3E3040', power: 0.75 },
    lantern: 6, glow: 2.9, tint: '#D9B4C0', rain: 0, wet: 0.35,
    pavement: { walk: '#8E7470', road: '#2E2836' },
  },
};

const mix = (from: number, to: number, k: number) => from + (to - from) * k;
/**
 * The light of `weather` at `share` of the way from opening to closing. The morning holds as it is, and from a third of
 * the way in the light turns, slowly at first, toward the weather's evening.
 */
export function lightAt(weather: Weather, share: number): WeatherLook {
  const base = looks[weather], end = evenings[weather], x = Math.min(1, Math.max(0, (share - 0.35) / 0.65)), k = x * x * (3 - 2 * x);
  if (k === 0) return base;
  const tone = (a: string, b: string) => blend(a, b, k);
  return {
    sky: base.sky.map((color, at) => tone(color, end.sky[at])) as unknown as WeatherLook['sky'],
    fog: { color: tone(base.fog.color, end.fog.color), near: mix(base.fog.near, end.fog.near, k), far: mix(base.fog.far, end.fog.far, k) },
    sun: { color: tone(base.sun.color, end.sun.color), power: mix(base.sun.power, end.sun.power, k), toward: base.sun.toward.map((v, at) => mix(v, end.sun.toward[at], k)) as unknown as Vec, disc: k > 0.5 ? end.sun.disc : base.sun.disc },
    fill: { sky: tone(base.fill.sky, end.fill.sky), ground: tone(base.fill.ground, end.fill.ground), power: mix(base.fill.power, end.fill.power, k) },
    lantern: mix(base.lantern, end.lantern, k), glow: mix(base.glow, end.glow, k), tint: tone(base.tint, end.tint),
    rain: base.rain, wet: mix(base.wet, end.wet, k),
    pavement: { walk: tone(base.pavement.walk, end.pavement.walk), road: tone(base.pavement.road, end.pavement.road) },
  };
}

/** Where the barista has turned: to the window, or to the beans on the left or the milk on the right, behind them. */
export type View = 'front' | 'left' | 'right';
export type Framing = 'window' | 'bench' | 'over' | 'left' | 'right';
/**
 * The camera looks out of the window until a cup is on the bench; then it tilts down onto the cup. It leans right over
 * an open cup when what matters is on top of it: a heart being poured (`leaning`) or already there, or the dripper.
 * Turned to one side, it looks there whatever is on the bench.
 */
export const framingOf = (cup: Cup | null, leaning = false, view: View = 'front'): Framing =>
  view !== 'front' ? view : !cup ? 'window' : !cup.lid && (leaning || cup.art !== null || cup.dripper) ? 'over' : 'bench';

/** Where the eye stands and what it looks at, in metres from the middle of the counter, with the narrowest view it may have across. */
export const framings: Record<Framing, { eye: Vec; at: Vec; fov: number; across: number }> = {
  window: { eye: [0, 1.6, 1.0], at: [0, 1.5, -4], fov: 44, across: 58 },
  bench: { eye: [0, 1.46, 0.52], at: [0, 1.15, 0.03], fov: 36, across: 40 },
  over: { eye: [0, 1.66, 0.4], at: [0, 1.21, 0.03], fov: 36, across: 40 },
  left: { eye: [0.35, 1.5, 0.6], at: [-1.45, 1.0, 2.55], fov: 58, across: 72 },
  right: { eye: [-0.35, 1.5, 0.6], at: [1.45, 1.0, 2.55], fov: 58, across: 72 },
};

/** How the drink stands against the band it should stop in: short of it, in it, or past it. */
export type Reach = 'low' | 'right' | 'over';
type Band = { from: number; to: number };

/** What a cup shows. Liquid is a stack of slices bottom up, each as a share of a full cup. */
export type CupLook = {
  /** A hot drink goes in a paper cup that cannot be seen through; an iced one in a clear cup. */
  paper: boolean;
  liquid: readonly { from: number; to: number; color: string }[];
  /** How full the cup is, as a share of a full cup. */
  level: number;
  ice: number;
  /** The bands the drink should stop in, bottom up, as shares of a full cup, and which of them it is heading for. A dripper has three. */
  bands: readonly Band[];
  aim: number;
  reach: Reach;
  shots: number;
  /** The pumps that have gone in, by bottle, and how many in all. */
  syrups: readonly { syrup: SyrupId; color: string; pumps: number }[];
  pumped: number;
  /** The dripper is on the cup, and how many of its stages the water has rested in. */
  dripper: boolean;
  rested: number;
  art: Art | null;
  /** What sits on the drink once the lid is called for. */
  topping: 'drizzle' | 'cream' | null;
  /** 0 up to 1: how far past the rim it has run. */
  spill: number;
  lid: boolean;
  /** A hot cup gets its sleeve with its lid. */
  sleeve: boolean;
};

/** The colour of each thing that runs into a cup. */
export const liquidTone: Record<LiquidId, string> = { water: '#CFE6F2', milk: '#FBF3E4', brew: '#2A1A12' };
export const syrupTone: Record<SyrupId, string> = { sugar: '#F2D08A', caramel: '#C97B2A', chocolate: '#4A2A1A' };
export const ESPRESSO = '#3B2418';
const FLOAT = '#6B4226', DRIPPED = '#7A4A22';

const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
/** The colour `share` of the way from `from` to `to`. */
export function blend(from: string, to: string, share: number) {
  const a = channels(from), b = channels(to), k = Math.min(1, Math.max(0, share));
  return `#${a.map((value, index) => Math.round(value + (b[index] - value) * k).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** The colour of the drink once it is stirred: more shots make it darker, and the flavoured pumps tint the milk. */
function stirred(cup: Cup) {
  const fill = fillOf(cup), strength = fill ? cup.shots * T.shot / fill : 0;
  if (cup.dripper) return DRIPPED;
  const poured = liquidIds.filter(liquid => cup.poured[liquid] > 0);
  if (!poured.length) return ESPRESSO;
  const tones = poured.map(liquid => {
    if (liquid === 'brew') return liquidTone.brew;
    if (liquid === 'water') return cup.shots ? blend('#8A5A34', '#2E1B12', strength * 5) : liquidTone.water;
    const milk = cup.shots ? blend('#F4E3C8', '#9A6A45', strength * 4.5) : liquidTone.milk;
    return blend(blend(milk, '#D9A45B', cup.pumps.caramel * 0.1), '#6B4230', cup.pumps.chocolate * 0.18);
  });
  // Two liquids in one cup is nobody's drink, and looks it.
  let tone = tones[0], sum = cup.poured[poured[0]];
  for (let at = 1; at < poured.length; at++) { sum += cup.poured[poured[at]]; tone = blend(tone, tones[at], cup.poured[poured[at]] / sum); }
  return tone;
}

/** What the cup on the bench shows, with `band` either side of the line counting as filled to it. */
export function cupLook(cup: Cup, band: number = T.band): CupLook {
  const fill = fillOf(cup), level = Math.min(fill, T.full) / T.full, lines = linesOf(cup), aim = heading(cup), line = lines[aim];
  const tone = stirred(cup), made = madeAs(cup), iced = cup.temp === 'iced';
  // In a clear cup, espresso over milk floats on it until someone stirs.
  const float = iced && cup.shots > 0 && cup.poured.milk > 0 && cup.poured.water + cup.poured.brew === 0 ? Math.min(level, cup.poured.milk / T.full) : null;
  const syrups = syrupIds.filter(syrup => cup.pumps[syrup] > 0).map(syrup => ({ syrup, color: syrupTone[syrup], pumps: cup.pumps[syrup] }));
  return {
    paper: !iced,
    // The lid goes on with a swirl of the cup, and the two layers become one drink.
    liquid: level === 0 ? [] : float === null ? [{ from: 0, to: level, color: tone }]
      : [{ from: 0, to: float, color: cup.lid ? tone : blend(liquidTone.milk, tone, 0.25) }, { from: float, to: level, color: cup.lid ? tone : FLOAT }],
    level,
    ice: iced ? 5 : 0,
    // A pour in stages keeps the narrow bands: they must not meet.
    bands: lines.map(at => { const wide = cup.dripper ? T.band : band; return { from: (at - wide) / T.full, to: (at + wide) / T.full }; }),
    aim,
    reach: fill < line - (cup.dripper ? T.band : band) ? 'low' : fill > line + (cup.dripper ? T.band : band) ? 'over' : 'right',
    shots: cup.shots,
    syrups, pumped: syrups.reduce((sum, entry) => sum + entry.pumps, 0),
    dripper: cup.dripper, rested: Math.min(cup.next, lines.length),
    art: cup.art,
    topping: cup.lid && made ? drinkOf(made).topping ?? null : null,
    spill: Math.max(0, fill - T.full) / (T.spillCap - T.full),
    lid: cup.lid, sleeve: cup.lid && !iced,
  };
}
