// What the game needs from the page that carries it, and nothing else: the language to speak in, where the pictures
// are served, and the cafe's furniture for the counter. The cafe installs it once before the game starts; a page that
// never does gets English, the cafe's own address for BARISTA BLAST!!'s pictures, which this game draws its guests
// from, and a counter without furniture.
import type { Locale } from '../../../locales.ts';
import type { AtlasLook } from '../../barista-blast/page/art.ts';
import type { FurnitureModels } from '../../barista-blast/page/host.ts';

export interface TogoHost {
  locale(): Locale;
  /** The address of one file of games/barista-blast/art. */
  art(file: string): string;
  /** The cafe's furniture models, by their id in its catalogue. The game asks for a pool when it opens and gives it back when it closes. */
  furniture(): FurnitureModels;
  /** Who works behind the counter: the beans first, then the milk. The cafe passes its own residents; by default Dots and Muse. */
  crew(): readonly [AtlasLook, AtlasLook];
}

const none: FurnitureModels = { load: () => Promise.reject(new Error('This page brings no furniture')), dispose() {} };
let host: TogoHost = { locale: () => 'en', art: file => `/art/blast/${file}`, furniture: () => none, crew: () => ['dots', 'muse'] };
export function installTogoHost(next: Partial<TogoHost>) { host = { ...host, ...next }; }
export const togoHost = () => host;
