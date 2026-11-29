// The street seen through the window: the pavement the guests stand on, the road, and across it a Taipei street built
// from BARISTA BLAST!!'s own pieces (its shop fronts, trees, lamps, scooters, far towers, the tall landmark and the
// clouds), all from the models that game loads. Metres, the kiosk's wall at z = -0.8. Until the models are in, only the
// ground stands; the street is built once they arrive, from the same pieces without them if they never do.
import * as THREE from 'three';
import { hash } from '../../barista-blast/page/art.ts';
import { scenes } from '../../barista-blast/page/scenes.ts';
import { Build, type Kit, meshes, type Part } from '../../barista-blast/page/street3d-kit.ts';
import type { StreetModels } from '../../barista-blast/page/street3d-models.ts';
import { FAR_TILE, groundMarks, skyline, TILE } from '../../barista-blast/page/street3d-sets.ts';
import { shopFront } from '../../barista-blast/page/street3d.ts';
import type { WeatherLook } from './look.ts';
import { WALL } from './kiosk3d.ts';

/** Where the pavement ends, where the far kerb is, and so where the shops across stand: BARISTA BLAST!!'s streets are built from their kerb back. */
const KERB = -3.8;
const FAR_KERB = -9.6;
const SPAN = 180;
const scene = scenes[0];
/** The shops across the road, left to right, as the kinds of BARISTA BLAST!!'s Taipei street: arcade, gabled cafe, bubble tea, corner cafe, park, coffee cart, gabled cafe. */
const shops = [3, 5, 1, 0, 4, 2, 5] as const;
/** The stretch of skyline that carries the tall landmark, and which landmark it is. */
const LANDMARK = { stretch: 1, sight: 0 };

const mod = (value: number, by: number) => (value % by + by) % by;
const haze = new THREE.Color();

/** A soft round glow, white at the middle and clear at the edge, for lamps and for the sun. */
export function halo(color: string) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!, glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, `${color}ff`); glow.addColorStop(0.25, `${color}88`); glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Avenue {
  readonly group = new THREE.Group();
  private readonly street = new THREE.Group();
  private readonly made = new Map<string, Part[]>();
  private readonly owned: { dispose(): void }[] = [];
  private readonly ground: { walk: THREE.MeshStandardMaterial; road: THREE.MeshStandardMaterial };
  /** The lit things of the street, with how strongly they glow by day, so a weather can dim or brighten them all. */
  private readonly lit = new Map<THREE.MeshStandardMaterial, number>();
  private readonly lamps: THREE.Sprite[] = [];
  private glow = 1;
  private alive = true;

  constructor(private readonly kit: Kit, private readonly models: StreetModels) {
    const own = <Item extends { dispose(): void }>(item: Item) => { this.owned.push(item); return item; };
    const material = (color: string) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    const slab = (mat: THREE.Material, width: number, depth: number, top: number, z: number) => {
      const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(width, 0.3, depth)), mat); mesh.position.set(0, top - 0.15, z); mesh.receiveShadow = true; this.group.add(mesh); return mesh;
    };
    const walk = material('#DDCCB2'), road = material('#6A6670');
    this.ground = { walk, road };
    slab(walk, SPAN, KERB - WALL, 0, (WALL + KERB) / 2);
    slab(road, SPAN, FAR_KERB - KERB, -0.12, (KERB + FAR_KERB) / 2);
    slab(walk, SPAN, -22 - FAR_KERB, 0, (FAR_KERB - 22) / 2);
    // The lane marks: a dashed line down the middle of the road and a stop line before the kiosk's kerb.
    const paint = own(new THREE.MeshStandardMaterial({ color: '#F4E8C8', roughness: 0.8 })), dash = own(new THREE.BoxGeometry(1.7, 0.01, 0.16));
    for (let x = -SPAN / 2; x < SPAN / 2; x += 4) { const mark = new THREE.Mesh(dash, paint); mark.position.set(x, -0.115, (KERB + FAR_KERB) / 2); this.group.add(mark); }
    this.group.add(this.street);
    this.land();
  }

  /** The hill the far towers and the landmark stand on, rising to the shelf the landmark is built for and fading into the haze. */
  private land() {
    const profile = [[-13, -0.22, '#BAAF97', 1], [-32, 0, '#BAAF97', 1], [-54, 4.95, '#929A83', 1], [-82, 5.02, '#929A83', 1], [-115, 2.8, '#A9A692', 1], [-176, 1.2, '#A9A692', 1], [-330, 0, '#A9A692', 0]] as const;
    const positions: number[] = [], paint: number[] = [], indices: number[] = [];
    profile.forEach(([z, y, tint, alpha], at) => {
      haze.set(tint);
      for (const x of [-SPAN * 3, SPAN * 3]) { positions.push(x, y, z + FAR_KERB); paint.push(haze.r, haze.g, haze.b, alpha); }
      if (at) { const k = at * 2; indices.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(paint, 4));
    geometry.setIndex(indices); geometry.computeVertexNormals();
    this.owned.push(geometry);
    const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 1, side: THREE.DoubleSide }));
    this.owned.push(land.material as THREE.Material);
    land.position.y = -0.2;
    this.group.add(land);
  }

  private parts(key: string, make: (b: Build) => void) {
    let parts = this.made.get(key);
    if (!parts) { const build = new Build(this.kit, this.models.hasStyle(0)); make(build); parts = build.done().map(part => ({ ...part, shadow: false })); this.made.set(key, parts); }
    return meshes(parts);
  }

  /** Raises the street the day it is told to, with the models that came. Safe to call again. */
  build() {
    if (!this.alive) return;
    for (const child of [...this.street.children]) this.street.remove(child);
    const frame = new THREE.Group(); frame.position.z = FAR_KERB;
    // The shops across the road, each on its own 7 m of pavement.
    shops.forEach((kind, at) => {
      const index = at - (shops.length >> 1), v = Math.floor(hash(index + 20, 62) * 4);
      const row = this.parts(`row:${kind}:${v}`, b => { shopFront(b, 0, kind, v); groundMarks(b, scene); });
      row.position.x = index * TILE - TILE / 2; frame.add(row);
    });
    // The skyline behind them: far towers, the hill, the viaduct, and the tall landmark on one stretch.
    const sightOf = (stretch: number) => stretch === LANDMARK.stretch ? LANDMARK.sight : -1;
    for (let stretch = -4; stretch <= 4; stretch++) {
      const v = mod(stretch, 4), near = [-1, 1].flatMap(away => sightOf(stretch + away) >= 0 ? [[away, sightOf(stretch + away)] as const] : []);
      const far = this.parts(`far:${v}:${sightOf(stretch)}:${near.join(';')}`, b => skyline(b, 0, v, sightOf(stretch), v === 2, near));
      far.position.x = stretch * FAR_TILE - FAR_TILE / 2; frame.add(far);
    }
    // Clouds high over the far end of the street.
    for (let at = 0; at < 9; at++) {
      const cloud = this.parts('cloud', b => {
        if (b.model('tpe5_cloud_lobe', 0, 0, 0, 1)) return;
        b.ball(scene.cloud, 3, 1.1, 1.4, 0, 0, 0, { glow: 0.35, rough: 1 }); b.ball(scene.cloud, 1.9, 1.3, 1.3, -0.6, 0.7, 0.1, { glow: 0.35, rough: 1 }); b.ball(scene.cloud, 2.2, 0.9, 1.2, 2, -0.3, 0.2, { glow: 0.35, rough: 1 });
      });
      const size = 2.4 + hash(at, 41) * 2.2;
      cloud.position.set((at - 4) * 22 + (hash(at, 42) - 0.5) * 12, 34 + hash(at, 44) * 22, -70 - hash(at, 43) * 60); cloud.scale.setScalar(size);
      frame.add(cloud);
    }
    // Lamps at the near kerb, lit when the day is dim.
    if (this.models.hasStyle(0)) for (const x of [-2.7, 2.8]) {
      const lamp = this.parts('lamp', b => { b.model('tpe5_heritage_lamp', 0, 0, 0); });
      lamp.position.set(x, 0, KERB + 0.4 - FAR_KERB); frame.add(lamp);
      const top = new THREE.Box3().setFromObject(lamp).max.y;
      const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.lampLight(), color: '#FFD48A', blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
      bulb.position.set(x, top - 0.45, KERB + 0.4 - FAR_KERB); bulb.scale.setScalar(2.6); this.lamps.push(bulb); frame.add(bulb);
    }
    frame.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = false; node.receiveShadow = false; } });
    this.street.add(frame);
    this.lit.clear();
    frame.traverse(node => {
      const mat = node instanceof THREE.Mesh ? node.material as THREE.MeshStandardMaterial : null;
      if (mat?.emissive && mat.emissive.getHex() !== 0 && !this.lit.has(mat)) this.lit.set(mat, mat.emissiveIntensity);
    });
    this.apply();
  }

  private lampLight() {
    const texture = halo('#FFFFFF'); this.owned.push(texture);
    return texture;
  }

  private look: WeatherLook | null = null;
  /** Lights the street, and wets it, as the day says. */
  dress(look: WeatherLook) { this.look = look; this.glow = look.glow; this.apply(); }

  private apply() {
    const look = this.look;
    if (!look) return;
    for (const [mat, base] of this.lit) mat.emissiveIntensity = base * this.glow;
    for (const bulb of this.lamps) bulb.visible = this.glow > 1;
    for (const [mat, color] of [[this.ground.walk, look.pavement.walk], [this.ground.road, look.pavement.road]] as const) {
      mat.color.set(color); mat.roughness = 0.9 - look.wet * 0.62; mat.metalness = look.wet * 0.1;
    }
  }

  dispose() {
    this.alive = false;
    this.street.traverse(node => { if (node instanceof THREE.InstancedMesh) node.dispose(); });
    for (const parts of this.made.values()) for (const part of parts) part.geometry.dispose();
    for (const item of this.owned) item.dispose();
    for (const bulb of this.lamps) bulb.material.dispose();
  }
}
