// The pictures the game draws its people from: BARISTA BLAST!!'s sheet of poses. It loads on its own, and the guests
// wait until it has.
import poses from '../../barista-blast/art/poses.json';
import type { AtlasLook } from '../../barista-blast/page/art.ts';
import { togoHost } from './host.ts';

/** The looks a guest may have. */
export type Look = Exclude<AtlasLook, 'dots'>;
/** The looks a resident behind the counter may have: any on the sheet. */
export type CrewLook = AtlasLook;
export type Pose = 'stand' | 'cheer' | 'hurt' | 'help' | 'splat';
const frames = poses.frames as unknown as Record<string, [number, number, number, number]>, bodies = poses.bodies as Record<string, number>;

let loading: Promise<HTMLImageElement> | null = null;
/** Starts the download of the sheet, once. A failed load is tried again on the next call. */
export function loadAtlas(): Promise<HTMLImageElement> {
  if (loading) return loading;
  const image = new Image();
  image.decoding = 'async'; image.src = togoHost().art(poses.file);
  const wait = image.decode().then(() => image);
  loading = wait;
  wait.catch(() => { if (loading === wait) loading = null; });
  return wait;
}

/** Where one pose of one look sits on the sheet, in pixels, and how tall the body in it is from soles to hair. */
export function poseBox(look: AtlasLook, pose: Pose) {
  const key = `${look}/${pose}`, [x, y, width, height] = frames[key];
  return { x, y, width, height, body: bodies[key] ?? height };
}
