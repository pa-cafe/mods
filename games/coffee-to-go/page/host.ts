// What the game needs from the page that carries it, and nothing else: the language to speak in, and where the pictures
// are served. The cafe installs it once before the game starts; a page that never does gets English, the cafe's own
// address for BARISTA BLAST!!'s pictures, which this game draws its guests from, and the barista's sheet.
import type { Locale } from '../../../locales.ts';

export interface TogoHost {
  locale(): Locale;
  /** The address of one file of games/barista-blast/art. */
  art(file: string): string;
  /** The address of the barista's service sheet: 8 columns by 5 rows of 256 px cells, one row each of idle, greet, brew, serve and wipe. */
  baristaSheet(): string;
}

let host: TogoHost = { locale: () => 'en', art: file => `/art/blast/${file}`, baristaSheet: () => '/art/barista/dots-service.webp' };
export function installTogoHost(next: Partial<TogoHost>) { host = { ...host, ...next }; }
export const togoHost = () => host;
