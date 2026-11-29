// The two sheets the game draws its people from: BARISTA BLAST!!'s poses for the guests, and the cafe's service sheet
// for the barista behind the window. Both load on their own, and a plain shape stands in for a picture until it has.
import poses from '../../barista-blast/art/poses.json';
import { faceCrop } from '../../barista-blast/page/art.ts';
import { togoHost } from './host.ts';

export type Look = 'claude' | 'grok-bot' | 'muse';
export type Pose = 'stand' | 'cheer' | 'hurt' | 'help';
const frames = poses.frames as unknown as Record<string, [number, number, number, number]>, bodies = poses.bodies as Record<string, number>;

let atlas: HTMLImageElement | null = null, service: HTMLImageElement | null = null, loading: Promise<void> | null = null;
const fetchImage = (src: string) => { const image = new Image(); image.decoding = 'async'; image.src = src; return image.decode().then(() => image); };

/** Starts both downloads, once. A failed load is tried again on the next call. */
export function loadSprites(): Promise<void> {
  if (loading) return loading;
  const wait = Promise.allSettled([
    fetchImage(togoHost().art(poses.file)).then(image => { atlas = image; }),
    fetchImage(togoHost().baristaSheet()).then(image => { service = image; }),
  ]).then(results => { if (results.some(result => result.status === 'rejected')) loading = null; });
  loading = wait;
  return wait;
}

/** One pose of one look, soles at (x, y), `tall` pixels from soles to hair. */
export function drawGuest(ctx: CanvasRenderingContext2D, look: Look, pose: Pose, x: number, y: number, tall: number, squash = 1) {
  const key = `${look}/${pose}`, frame = frames[key];
  ctx.save(); ctx.translate(x, y); ctx.scale(1, squash);
  if (atlas && frame) {
    const [sx, sy, w, h] = frame, k = tall / (bodies[key] ?? h);
    ctx.drawImage(atlas, sx, sy, w, h, -w * k / 2, -h * k, w * k, h * k);
  } else {
    ctx.fillStyle = '#FF5C8A'; ctx.strokeStyle = '#263F35'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-tall * 0.22, -tall, tall * 0.44, tall, tall * 0.2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** What a round portrait of a look needs: the sheet's address, and how to lay it inside a frame `size` pixels across. */
export function portrait(look: Look, size: number) {
  const { scale, left, top } = faceCrop(look, size);
  return { src: togoHost().art(poses.file), scale, left, top };
}

const CELL = 256, FEET = 240, TOP = 40;
/** Frame timings of the service sheet's five rows, in milliseconds: the same rows the cafe's own barista plays. */
const clips = {
  idle: { row: 0, ms: [700, 700, 160, 70, 70, 160, 700, 700], loop: true },
  greet: { row: 1, ms: [120, 120, 140, 160, 180, 160, 140, 180], loop: false },
  brew: { row: 2, ms: [180, 180, 220, 220, 220, 220, 200, 300], loop: false },
  serve: { row: 3, ms: [160, 180, 180, 220, 220, 180, 160, 240], loop: false },
  wipe: { row: 4, ms: [160, 160, 180, 180, 180, 180, 160, 220], loop: false },
} as const;
export type BaristaAction = keyof typeof clips;
export const clipMs = (action: BaristaAction) => clips[action].ms.reduce((sum, ms) => sum + ms, 0);

/** The cell to show `elapsed` milliseconds into a clip. A clip that does not loop holds its last frame; `calm` holds the first. */
export function baristaCell(action: BaristaAction, elapsed: number, calm = false) {
  const clip = clips[action];
  if (calm) return { col: 0, row: clip.row };
  const total = clipMs(action);
  let time = Math.max(0, elapsed);
  time = clip.loop ? time % total : Math.min(time, total - 1);
  let col = 0;
  while (col < clip.ms.length - 1 && time >= clip.ms[col]) { time -= clip.ms[col]; col++; }
  return { col, row: clip.row };
}

/** The barista with her feet at (x, y), `tall` pixels from soles to the top of her hat. */
export function drawBarista(ctx: CanvasRenderingContext2D, action: BaristaAction, elapsed: number, calm: boolean, x: number, y: number, tall: number) {
  const { col, row } = baristaCell(action, elapsed, calm), k = tall / (FEET - TOP);
  if (service) ctx.drawImage(service, col * CELL, row * CELL, CELL, CELL, x - CELL * k / 2, y - FEET * k, CELL * k, CELL * k);
  else { ctx.fillStyle = '#6FA8FF'; ctx.beginPath(); ctx.roundRect(x - tall * 0.25, y - tall, tall * 0.5, tall, tall * 0.2); ctx.fill(); }
}
