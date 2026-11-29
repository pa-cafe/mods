// The cup on the counter, in three.js, and everything that is done to it. A hot drink goes in a paper cup and an iced one
// in a clear cup that comes with its ice. Then each thing the barista does has its own short show: the spouts swing in
// and pull a shot, a bottle is pumped and squirts, a jug, a kettle or the tap pours, water circles into the dripper and
// the grounds bloom, a heart is drawn on the milk, cream or caramel goes on top, and the lid, the sleeve and the straw
// arrive. One band on the cup says where the drink should stop, and turns green when it has. The same model is the cup
// that goes out of the window. Metres, base at y = 0.
import * as THREE from 'three';
import { CREAM, INK, PINK } from '../../barista-blast/page/art.ts';
import type { LiquidId, SyrupId } from '../drinks.ts';
import type { Art } from '../rules.ts';
import { ESPRESSO, liquidTone, syrupTone, type CupLook, type Reach } from './look.ts';

/** Height, and radius at the foot and at the rim: a cup a little larger than life, so it reads on a phone. */
const H = 0.22, RB = 0.052, RT = 0.074, BASE = 0.008, SIDES = 36;
const radiusAt = (y: number) => RB + (RT - RB) * y / H;
/** The height at which the liquid of a cup `share` full stands. */
const levelY = (share: number) => BASE + (H - BASE - 0.008) * share;
/** The slope of the wall, which tips every surface normal of the cup the same way. */
const LEAN = (RT - RB) / H;
const SLEEVE = { from: 0.38 * H, to: 0.72 * H };
/** Ice cubes from the bottom of the cup: across, up and turn. */
const cubes = [[-12, 14, 0.2], [11, 12, -0.3], [-2, 33, 0.5], [-14, 47, -0.2], [13, 45, 0.35]] as const;
const PX = 0.00218;
/** The band's colour while the drink is short of it, in it, and past it. */
const reachTone: Record<Reach, string> = { low: PINK, right: '#2FBF71', over: '#E0572F' };
/** How long each show runs, in milliseconds. */
const SHOT_MS = 900, PUMP_MS = 420, TOP_MS = 420, MIX_MS = 380;
const TONE = new THREE.Color();
/** Where the jug's lip is when it pours, the bottle stands, and the water rests in the dripper. */
const LIP = { x: 0.0155, y: H + 0.123 }, BOTTLE = { x: 0.142, z: 0.035 }, NOZZLE = new THREE.Vector3(0.108, 0.168, 0.035), DRIP_Y = H + 0.05;

const ease = (k: number) => k * k * (3 - 2 * k);
const back = (k: number) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
const clamp = (k: number) => Math.min(1, Math.max(0, k));

function painted(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}
/** What was drawn on the milk: a heart, a blob that meant to be one, or a spot. */
function paintArt(ctx: CanvasRenderingContext2D, art: Art) {
  ctx.translate(64, 64); ctx.fillStyle = '#FFF6E6'; ctx.strokeStyle = '#FFF6E6'; ctx.lineCap = 'round';
  if (art === 2) {
    const r = 34; ctx.beginPath();
    ctx.moveTo(0, r * 1.05); ctx.bezierCurveTo(-r * 1.6, -r * 0.1, -r * 0.75, -r * 1.15, 0, -r * 0.4); ctx.bezierCurveTo(r * 0.75, -r * 1.15, r * 1.6, -r * 0.1, 0, r * 1.05); ctx.fill();
    ctx.lineWidth = 5; ctx.globalAlpha = 0.7;
    for (const ring of [50, 58]) { ctx.beginPath(); ctx.arc(0, 8, ring, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
  } else if (art === 1) {
    ctx.beginPath(); ctx.ellipse(-6, 4, 34, 26, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(22, -16, 16, 12, -0.4, 0, Math.PI * 2); ctx.fill();
  } else { ctx.beginPath(); ctx.arc(4, 2, 15, 0, Math.PI * 2); ctx.fill(); }
}
function paintDrizzle(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = syrupTone.caramel; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const turn of [0, Math.PI / 2]) {
    ctx.save(); ctx.translate(64, 64); ctx.rotate(turn + 0.3); ctx.beginPath();
    for (let row = -4; row <= 4; row++) ctx.lineTo(row % 2 ? 46 : -46, row * 11);
    ctx.stroke(); ctx.restore();
  }
}
function paintPuff(ctx: CanvasRenderingContext2D) {
  const glow = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  glow.addColorStop(0, 'rgba(255,255,255,0.9)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 64, 64);
}

/** The side of a slice of the cup's inside, between two heights. The wall's lean is the same everywhere, so the normals are set once and only the points move. */
class Slice extends THREE.BufferGeometry {
  private readonly points: THREE.BufferAttribute;
  constructor() {
    super();
    const count = (SIDES + 1) * 2, normals = new Float32Array(count * 3), indices: number[] = [];
    this.points = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const lean = new THREE.Vector3();
    for (let side = 0; side <= SIDES; side++) {
      const turn = side / SIDES * Math.PI * 2;
      lean.set(Math.sin(turn), -LEAN, Math.cos(turn)).normalize();
      for (let row = 0; row < 2; row++) lean.toArray(normals, (side * 2 + row) * 3);
      if (side < SIDES) indices.push(side * 2, side * 2 + 1, side * 2 + 2, side * 2 + 1, side * 2 + 3, side * 2 + 2);
    }
    this.setAttribute('position', this.points); this.setAttribute('normal', new THREE.BufferAttribute(normals, 3)); this.setIndex(indices);
  }
  /** Fits the slice between the heights `y0` and `y1`, `inset` inside the wall: the drink a little inside it, a band on the outside of it with less than nothing. */
  between(y0: number, y1: number, inset = 0.0035) {
    const r0 = radiusAt(y0) - inset, r1 = radiusAt(y1) - inset;
    for (let side = 0; side <= SIDES; side++) {
      const turn = side / SIDES * Math.PI * 2, sin = Math.sin(turn), cos = Math.cos(turn);
      this.points.setXYZ(side * 2, sin * r0, y0, cos * r0); this.points.setXYZ(side * 2 + 1, sin * r1, y1, cos * r1);
    }
    this.points.needsUpdate = true;
  }
}

export class CupModel {
  /** Where the scene stands the cup. Its parts hang from `body`, which plays the motion of arriving. */
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly slices: { side: THREE.Mesh<Slice, THREE.MeshStandardMaterial>; cap: THREE.Mesh }[] = [];
  private readonly ice: THREE.Mesh[] = [];
  private readonly lid = new THREE.Group(); private readonly sleeve: THREE.Mesh;
  /** The two cups, of which one shows, and the lid each takes. */
  private readonly clear = new THREE.Group(); private readonly paper = new THREE.Group();
  private readonly lidHot = new THREE.Group(); private readonly lidIced = new THREE.Group();
  private readonly band: THREE.Mesh<Slice, THREE.MeshBasicMaterial>; private readonly mark: THREE.Mesh<Slice, THREE.MeshBasicMaterial>;
  private readonly syrups: THREE.Mesh<Slice, THREE.MeshStandardMaterial>[] = [];
  private readonly stream: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>; private readonly ripple: THREE.Mesh;
  private readonly spill: { puddle: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>; rim: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>; runs: THREE.Mesh[] };
  // What does things to the cup.
  private readonly spouts = new THREE.Group(); private readonly pulls: THREE.Mesh[] = [];
  private readonly bottle = new THREE.Group(); private readonly pumpHead = new THREE.Group(); private readonly syrupGlass: THREE.MeshStandardMaterial; private readonly drops: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
  private readonly jug = new THREE.Group(); private readonly jugSkin: THREE.MeshStandardMaterial; private readonly tap = new THREE.Group(); private readonly tapHandle = new THREE.Group();
  private readonly dripper = new THREE.Group(); private readonly grounds: THREE.Mesh; private readonly pool: THREE.Mesh; private readonly drip: THREE.Mesh;
  private readonly steam: THREE.Sprite[] = [];
  private readonly art: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>; private readonly arts = new Map<Art, THREE.CanvasTexture>();
  private readonly drizzle: THREE.Mesh; private readonly cream = new THREE.Group();
  private look: CupLook | null = null;
  private since = { lid: -1e9, shown: -1e9, shot: -1e9, pump: -1e9, art: -1e9, pour: -1e9, dry: -1e9, rested: -1e9 };
  private pumping: SyrupId = 'sugar';
  private pouring: LiquidId | null = null; private poured: LiquidId = 'water';
  /** How full the cup is drawn, which follows how full it is. */
  private level = 0; private last = 0;
  /** The colour each slice of the drink shows now, on its way to the colour it should be, and how many of them have one. */
  private readonly shades = [new THREE.Color(), new THREE.Color()]; private shaded = 0;
  private top = BASE;

  constructor() {
    const own = <Item extends { dispose(): void }>(item: Item) => { this.owned.push(item); return item; };
    const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra }));
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => { const part = new THREE.Mesh(own(geometry), material); part.position.set(x, y, z); return part; };
    const group = this.body;
    this.group.add(group);

    // The drink: two slices at most, each with a lid of its own colour on top that only the highest one shows.
    for (let index = 0; index < 2; index++) {
      const side = new THREE.Mesh(own(new Slice()), own(new THREE.MeshStandardMaterial({ roughness: 0.4, transparent: true, opacity: 0.97, side: THREE.DoubleSide, depthWrite: false })));
      const cap = new THREE.Mesh(own(new THREE.CircleGeometry(1, SIDES)), own(new THREE.MeshStandardMaterial({ roughness: 0.2, transparent: true, opacity: 0.95, depthWrite: false })));
      cap.rotation.x = -Math.PI / 2;
      side.renderOrder = 1; cap.renderOrder = 1; side.frustumCulled = false; side.castShadow = true;
      side.visible = cap.visible = false;
      this.slices.push({ side, cap }); group.add(side, cap);
    }
    // The syrups, which lie at the bottom of a clear cup, one layer a bottle.
    for (let index = 0; index < 3; index++) {
      const layer = new THREE.Mesh(own(new Slice()), own(new THREE.MeshStandardMaterial({ roughness: 0.3, emissiveIntensity: 0.35, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false })));
      layer.renderOrder = 2; layer.frustumCulled = false; layer.visible = false;
      this.syrups.push(layer); group.add(layer);
    }
    // Ice.
    const cube = own(new THREE.BoxGeometry(0.032, 0.032, 0.032)), frost = own(new THREE.MeshStandardMaterial({ color: '#EAF8FF', emissive: '#8FBBD2', emissiveIntensity: 0.4, roughness: 0.12, transparent: true, opacity: 0.78, depthWrite: false }));
    cubes.forEach(([across, up, turn], index) => {
      const piece = new THREE.Mesh(cube, frost); piece.position.set(across * PX, BASE + 0.008 + up * PX, ((index * 37) % 5 - 2) * 0.008); piece.rotation.set(0.3 * index, turn, 0.2 - 0.1 * index);
      piece.userData.rest = piece.position.y;
      piece.renderOrder = 2; piece.visible = false; this.ice.push(piece); group.add(piece);
    });

    // The clear cup: its far wall is drawn before the drink and its near wall after it, so the drink is hazed by one sheet and not two.
    const wall = own(new THREE.CylinderGeometry(RT, RB, H, SIDES, 1, true).translate(0, H / 2, 0));
    const glass = (side: THREE.Side, opacity: number) => own(new THREE.MeshStandardMaterial({ color: '#EAF6FF', roughness: 0.06, transparent: true, opacity, side, depthWrite: false }));
    const far = new THREE.Mesh(wall, glass(THREE.BackSide, 0.26)), shell = new THREE.Mesh(wall, glass(THREE.FrontSide, 0.1));
    far.renderOrder = 0; shell.renderOrder = 3;
    const foot = new THREE.Mesh(own(new THREE.CircleGeometry(RB, SIDES)), own(new THREE.MeshStandardMaterial({ color: '#EAF6FF', roughness: 0.1, transparent: true, opacity: 0.45, depthWrite: false })));
    foot.rotation.x = -Math.PI / 2; foot.position.y = 0.001; foot.renderOrder = 3;
    const rim = new THREE.Mesh(own(new THREE.TorusGeometry(RT, 0.0028, 8, SIDES * 2)), std('#FFFFFF', { roughness: 0.2, transparent: true, opacity: 0.8 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = H; rim.renderOrder = 3;
    const streak = new THREE.Mesh(own(new THREE.CylinderGeometry(RT + 0.0015, RB + 0.0015, H * 0.72, 6, 1, true, -1.0, 0.16).translate(0, H * 0.5, 0)), own(new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })));
    streak.renderOrder = 4;
    this.clear.add(far, shell, foot, rim, streak);

    // The paper cup: a wall nothing shows through, white inside, with a rolled rim. The drink is seen from above.
    const card = std('#F8F1E4', { roughness: 0.9 }), lining = own(new THREE.MeshStandardMaterial({ color: '#FFFDF8', roughness: 0.8, side: THREE.BackSide }));
    const outer = new THREE.Mesh(wall, card), inner = new THREE.Mesh(own(new THREE.CylinderGeometry(RT - 0.0012, RB - 0.0012, H - BASE, SIDES, 1, true).translate(0, BASE + (H - BASE) / 2, 0)), lining);
    const floor = new THREE.Mesh(own(new THREE.CircleGeometry(RB, SIDES)), std('#FFFDF8', { roughness: 0.8 })); floor.rotation.x = -Math.PI / 2; floor.position.y = BASE;
    const roll = new THREE.Mesh(own(new THREE.TorusGeometry(RT, 0.0036, 8, SIDES * 2)), std('#FFFFFF', { roughness: 0.6 })); roll.rotation.x = Math.PI / 2; roll.position.y = H;
    const stripe = new THREE.Mesh(own(new THREE.CylinderGeometry(radiusAt(0.03) + 0.0006, RB + 0.0006, 0.03, SIDES, 1, true).translate(0, 0.015, 0)), std('#B98655', { roughness: 0.85 }));
    outer.castShadow = true; inner.receiveShadow = true;
    this.paper.add(outer, inner, floor, roll, stripe);
    this.paper.visible = false;

    // Where the drink should stop: a band, with a line through the middle of it. Outside the clear cup; inside the paper one, where the drink meets it.
    const tape = (opacity: number) => new THREE.Mesh(own(new Slice()), own(new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity, depthWrite: false, toneMapped: false })));
    this.band = tape(0.42); this.mark = tape(1);
    for (const part of [this.band, this.mark]) { part.renderOrder = 4; part.frustumCulled = false; part.visible = false; }
    group.add(this.clear, this.paper, this.band, this.mark);

    // What was drawn on the milk, and what goes on top when the lid is called for: caramel in a lattice, or a swirl of cream.
    this.art = new THREE.Mesh(own(new THREE.CircleGeometry(1, 32)), own(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })));
    this.art.rotation.x = -Math.PI / 2; this.art.renderOrder = 2; this.art.visible = false;
    this.drizzle = new THREE.Mesh(own(new THREE.CircleGeometry(1, 32)), own(new THREE.MeshBasicMaterial({ map: own(painted(128, 128, paintDrizzle)), transparent: true, depthWrite: false })));
    this.drizzle.rotation.x = -Math.PI / 2; this.drizzle.renderOrder = 3; this.drizzle.visible = false;
    const whip = std('#FFFDF6', { roughness: 0.7, emissive: '#FFF3DD', emissiveIntensity: 0.25 }), dollop = own(new THREE.SphereGeometry(1, 20, 12));
    [[0.047, 0.008], [0.034, 0.024], [0.02, 0.037], [0.009, 0.047]].forEach(([radius, up], index) => {
      const puff = new THREE.Mesh(dollop, whip); puff.scale.set(radius, radius * 0.5, radius); puff.position.set(index % 2 ? 0.003 : -0.003, up, 0); this.cream.add(puff);
    });
    this.cream.visible = false;
    group.add(this.art, this.drizzle, this.cream);

    // The lids. A hot cup takes a white one with a hole to sip from; an iced cup takes a clear dome with a straw through it.
    const white = std(CREAM, { roughness: 0.45 });
    const disc = new THREE.Mesh(own(new THREE.CylinderGeometry(RT + 0.005, RT + 0.004, 0.012, SIDES)), white); disc.position.y = 0.006;
    const dome = new THREE.Mesh(own(new THREE.CylinderGeometry(RT * 0.7, RT * 0.95, 0.016, SIDES)), white); dome.position.y = 0.02;
    const hole = new THREE.Mesh(own(new THREE.CircleGeometry(0.009, 16)), std(INK, { roughness: 0.8 })); hole.rotation.x = -Math.PI / 2; hole.position.set(0.028, 0.0285, 0.012);
    for (const part of [disc, dome]) part.castShadow = true;
    this.lidHot.add(disc, dome, hole);
    const sheet = (opacity: number) => own(new THREE.MeshStandardMaterial({ color: '#EAF6FF', roughness: 0.08, transparent: true, opacity, depthWrite: false }));
    const brim = new THREE.Mesh(own(new THREE.CylinderGeometry(RT + 0.004, RT + 0.004, 0.006, SIDES)), sheet(0.5)); brim.position.y = 0.003;
    const bubble = new THREE.Mesh(own(new THREE.SphereGeometry(RT * 0.97, SIDES, 10, 0, Math.PI * 2, 0, Math.PI / 2)), sheet(0.3)); bubble.scale.y = 0.5; bubble.position.y = 0.005;
    const straw = new THREE.Mesh(own(new THREE.CylinderGeometry(0.0062, 0.0062, 0.27, 12)), std(PINK, { roughness: 0.5 })); straw.position.set(0.012, -0.03, 0); straw.rotation.z = -0.13; straw.castShadow = true;
    brim.renderOrder = bubble.renderOrder = 5;
    this.lidIced.add(brim, bubble, straw);
    this.lid.add(this.lidHot, this.lidIced); this.lid.visible = false; group.add(this.lid);

    // The sleeve of corrugated card, which a hot cup gets with its lid.
    const ridged = own(painted(64, 64, ctx => { ctx.fillStyle = '#B98655'; ctx.fillRect(0, 0, 64, 64); ctx.fillStyle = 'rgba(80,45,20,0.28)'; for (let row = 4; row < 64; row += 8) ctx.fillRect(0, row, 64, 3); }));
    ridged.wrapS = ridged.wrapT = THREE.RepeatWrapping; ridged.repeat.set(6, 3);
    this.sleeve = new THREE.Mesh(own(new THREE.CylinderGeometry(radiusAt(SLEEVE.to) + 0.0045, radiusAt(SLEEVE.from) + 0.0045, SLEEVE.to - SLEEVE.from, SIDES, 1, true).translate(0, (SLEEVE.from + SLEEVE.to) / 2, 0)), std('#FFFFFF', { map: ridged, side: THREE.DoubleSide, roughness: 0.8 }));
    this.sleeve.castShadow = true; this.sleeve.visible = false; group.add(this.sleeve);

    // The stream of the pour, and where it lands.
    this.stream = new THREE.Mesh(own(new THREE.CylinderGeometry(0.0075, 0.006, 1, 12)), std(ESPRESSO, { roughness: 0.25 }));
    this.stream.visible = false;
    this.ripple = new THREE.Mesh(own(new THREE.RingGeometry(0.7, 1, 28)), own(new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.5, depthWrite: false })));
    this.ripple.rotation.x = -Math.PI / 2; this.ripple.visible = false; this.ripple.renderOrder = 2;
    group.add(this.stream, this.ripple);

    // The machine's spouts, which swing in over the cup and pull a shot in two thin streams.
    const steel = std('#3A3F45', { roughness: 0.3, metalness: 0.7 }), chrome = std('#C9CED3', { roughness: 0.2, metalness: 0.8 }), grip = std('#1E1B1A', { roughness: 0.6 });
    this.spouts.add(mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.024, 24), chrome, 0, 0.03, 0), mesh(new THREE.BoxGeometry(0.03, 0.012, 0.03), steel, 0, 0.014, 0));
    const handle = mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.13, 12), grip, 0, 0.03, -0.098); handle.rotation.x = Math.PI / 2; this.spouts.add(handle);
    for (const side of [-1, 1]) {
      this.spouts.add(mesh(new THREE.CylinderGeometry(0.0042, 0.0034, 0.014, 10), steel, side * 0.011, 0.004, 0));
      const pull = mesh(new THREE.CylinderGeometry(0.0022, 0.0018, 1, 8), std('#6B4226', { roughness: 0.25, emissive: '#3B2418', emissiveIntensity: 0.4 }), side * 0.011, 0, 0);
      pull.visible = false; this.pulls.push(pull); this.spouts.add(pull);
    }
    this.spouts.traverse(part => { part.castShadow = true; });
    this.spouts.visible = false; group.add(this.spouts);

    // The pump bottle, which stands by the cup once it has been used, and the squirt from it.
    this.syrupGlass = std(syrupTone.sugar, { roughness: 0.25, transparent: true, opacity: 0.92 });
    this.bottle.add(mesh(new THREE.CylinderGeometry(0.027, 0.03, 0.115, 20), this.syrupGlass, 0, 0.0575, 0), mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.02, 16), this.syrupGlass, 0, 0.125, 0), mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16), grip, 0, 0.14, 0));
    this.pumpHead.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.034, 8), chrome, 0, 0.012, 0), mesh(new THREE.BoxGeometry(0.04, 0.008, 0.012), grip, -0.014, 0.031, 0), mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 14), grip, 0, 0.037, 0));
    this.pumpHead.position.y = 0.146; this.bottle.add(this.pumpHead);
    this.bottle.position.set(BOTTLE.x, 0, BOTTLE.z); this.bottle.traverse(part => { part.castShadow = true; });
    this.bottle.visible = false; group.add(this.bottle);
    const bead = own(new THREE.SphereGeometry(0.005, 10, 8));
    for (let index = 0; index < 4; index++) { const drop = new THREE.Mesh(bead, std(syrupTone.sugar, { roughness: 0.2, emissiveIntensity: 0.3 })); drop.visible = false; this.drops.push(drop); group.add(drop); }

    // What pours: a jug for the milk, the same in black for the kettle, and the tap for the cold brew.
    this.jugSkin = std('#D8DDE2', { roughness: 0.25, metalness: 0.75 });
    const pot = mesh(new THREE.CylinderGeometry(0.03, 0.037, 0.075, 24, 1, true), this.jugSkin); (pot.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const beak = mesh(new THREE.ConeGeometry(0.014, 0.03, 3), this.jugSkin, -0.034, 0.03, 0); beak.rotation.set(0, Math.PI / 6, Math.PI / 2 + 0.5);
    const loop = mesh(new THREE.TorusGeometry(0.022, 0.0045, 8, 16, Math.PI), this.jugSkin, 0.036, 0, 0); loop.rotation.z = -Math.PI / 2;
    this.jug.add(pot, mesh(new THREE.CircleGeometry(0.037, 24).rotateX(-Math.PI / 2), this.jugSkin, 0, -0.0375, 0), beak, loop);
    this.jug.traverse(part => { part.castShadow = true; });
    const bar = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.3, 14), chrome, 0, H + 0.15, -0.15); bar.rotation.x = Math.PI / 2;
    this.tapHandle.add(mesh(new THREE.BoxGeometry(0.014, 0.07, 0.012), grip, 0, 0.035, 0), mesh(new THREE.SphereGeometry(0.012, 12, 10), grip, 0, 0.074, 0)); this.tapHandle.position.set(0, H + 0.158, 0);
    this.tap.add(bar, mesh(new THREE.CylinderGeometry(0.01, 0.008, 0.034, 14), chrome, 0, H + 0.138, 0), mesh(new THREE.SphereGeometry(0.013, 14, 10), chrome, 0, H + 0.152, 0), this.tapHandle);
    this.tap.traverse(part => { part.castShadow = true; });
    this.jug.visible = this.tap.visible = false; group.add(this.jug, this.tap);

    // The dripper: a cone on a saucer over the cup, paper in it, the grounds that swell when the water rests, and the water on them.
    const china = std('#FFFDF8', { roughness: 0.35, side: THREE.DoubleSide });
    this.dripper.add(mesh(new THREE.CylinderGeometry(0.064, 0.02, 0.066, 28, 1, true), china, 0, H + 0.04, 0), mesh(new THREE.CylinderGeometry(RT + 0.014, RT + 0.014, 0.005, 28), china, 0, H + 0.006, 0),
      mesh(new THREE.CylinderGeometry(0.066, 0.022, 0.07, 28, 1, true), std('#F1E3C6', { roughness: 0.9, side: THREE.DoubleSide }), 0, H + 0.043, 0));
    this.grounds = mesh(new THREE.SphereGeometry(0.036, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#4A2E1C', { roughness: 0.95 }), 0, H + 0.034, 0);
    this.pool = mesh(new THREE.CircleGeometry(0.05, 24).rotateX(-Math.PI / 2), own(new THREE.MeshStandardMaterial({ color: '#8A5A34', roughness: 0.15, transparent: true, opacity: 0.8, depthWrite: false })), 0, DRIP_Y, 0);
    this.drip = mesh(new THREE.CylinderGeometry(0.002, 0.002, 1, 6), std('#7A4A22', { roughness: 0.3 }));
    this.pool.visible = this.drip.visible = false;
    this.dripper.add(this.grounds, this.pool); this.dripper.traverse(part => { part.castShadow = true; });
    this.dripper.visible = false; group.add(this.dripper, this.drip);

    // The steam of a hot cup.
    const puff = own(painted(64, 64, paintPuff));
    for (let index = 0; index < 3; index++) {
      const wisp = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0, depthWrite: false })));
      wisp.visible = false; wisp.renderOrder = 6; this.steam.push(wisp); group.add(wisp);
    }

    // What runs over the rim: a bead round it, three runs down the front, and a puddle that grows.
    const wet = std(ESPRESSO, { roughness: 0.2 });
    const puddle = new THREE.Mesh(own(new THREE.CircleGeometry(1, 40)), wet); puddle.rotation.x = -Math.PI / 2; puddle.position.y = 0.0015; puddle.visible = false; puddle.receiveShadow = true;
    const beaded = new THREE.Mesh(own(new THREE.TorusGeometry(RT, 0.006, 8, SIDES * 2)), wet); beaded.rotation.x = Math.PI / 2; beaded.position.y = H; beaded.visible = false;
    const runs = [-0.62, 0.1, 0.78].map(turn => {
      const run = new THREE.Mesh(own(new THREE.BoxGeometry(0.014, 1, 0.004)), wet); run.userData.turn = turn; run.visible = false; return run;
    });
    group.add(puddle, beaded, ...runs);
    this.spill = { puddle, rim: beaded, runs };
  }

  private artTexture(art: Art) {
    let texture = this.arts.get(art);
    if (!texture) { texture = painted(128, 128, ctx => paintArt(ctx, art)); this.arts.set(art, texture); this.owned.push(texture); }
    return texture;
  }

  /** Shows what `look` says at time `now`: part by part, only what changed. A `settled` cup shows all it has at once, with no arriving. The motion of what arrives runs in `update`. */
  set(look: CupLook | null, now: number, settled = false) {
    const before = this.look, at = settled ? -1e9 : now;
    this.group.visible = look !== null;
    if (!look) { this.look = null; this.pouring = null; return; }
    // A cup that was not there, or was the other kind, arrives.
    if (!before || before.paper !== look.paper) { this.since = { lid: -1e9, shown: at, shot: -1e9, pump: -1e9, art: -1e9, pour: -1e9, dry: -1e9, rested: -1e9 }; this.level = settled ? look.level : 0; this.shaded = 0; this.bottle.visible = false; }
    if (look.shots > (before?.shots ?? 0)) this.since.shot = at;
    if (look.pumped > (before?.pumped ?? 0)) {
      this.since.pump = at;
      this.pumping = look.syrups.find(entry => entry.pumps > (before?.syrups.find(was => was.syrup === entry.syrup)?.pumps ?? 0))?.syrup ?? this.pumping;
      this.syrupGlass.color.set(syrupTone[this.pumping]);
      for (const drop of this.drops) { drop.material.color.set(syrupTone[this.pumping]); drop.material.emissive.set(syrupTone[this.pumping]); }
      this.bottle.visible = !settled;
    }
    if (look.rested > (before?.rested ?? 0)) this.since.rested = at;
    if (look.art !== null && before?.art !== look.art) { this.since.art = at; this.art.material.map = this.artTexture(look.art); this.art.material.needsUpdate = true; }
    if (look.lid && !before?.lid) this.since.lid = at;
    if (settled) { this.level = look.level; this.bottle.visible = false; }
    this.look = look;
    if (settled) { this.shaded = 0; this.mix(1); }
    this.clear.visible = this.lidIced.visible = !look.paper; this.paper.visible = this.lidHot.visible = look.paper;
    this.ice.forEach((piece, index) => { piece.visible = index < look.ice; });
    this.dripper.visible = look.dripper && !look.lid;
    const band = look.bands[look.aim];
    this.band.visible = this.mark.visible = !look.lid;
    {
      // Outside the clear cup, where its near half faces the eye; inside the paper one, where its far half does.
      const inset = look.paper ? 0.0022 : -0.0024, middle = levelY((band.from + band.to) / 2);
      this.band.geometry.between(levelY(band.from), levelY(band.to), inset); this.mark.geometry.between(middle - 0.0022, middle + 0.0022, inset - 0.0003);
      for (const part of [this.band, this.mark]) { part.material.color.set(reachTone[look.reach]); part.material.side = look.paper ? THREE.BackSide : THREE.FrontSide; }
    }
    let floor = BASE;
    this.syrups.forEach((layer, index) => {
      const entry = look.syrups[index];
      layer.visible = entry !== undefined && !look.paper;
      if (!entry || look.paper) return;
      layer.material.color.set(entry.color); layer.material.emissive.set(entry.color);
      layer.geometry.between(floor, floor + 0.008 * entry.pumps, 0.0042); floor += 0.008 * entry.pumps;
    });
    const over = look.spill > 0, color = look.liquid.length ? look.liquid[look.liquid.length - 1].color : ESPRESSO;
    this.spill.rim.visible = over; this.spill.puddle.visible = over;
    this.spill.rim.material.color.set(color); this.spill.puddle.material.color.set(color);
    const reach = 0.04 + look.spill * 0.12;
    this.spill.puddle.scale.setScalar(0.085 + look.spill * 0.14);
    for (const run of this.spill.runs) {
      run.visible = over; if (!over) continue;
      const turn = run.userData.turn as number, y = H - reach / 2;
      run.scale.set(1, reach, 1);
      run.position.set(Math.sin(turn) * (radiusAt(y) + 0.0012), y, Math.cos(turn) * (radiusAt(y) + 0.0012)); run.rotation.set(0, turn, 0); run.rotateX(-Math.atan(LEAN));
    }
    this.fill();
  }

  /**
   * Moves the colour of the drink towards what is in it now: milk into espresso turns it pale by degrees, and the
   * layers of an iced latte run together. `share` of the way in one go; 1 is at once. Says whether anything changed.
   */
  private mix(share: number) {
    let changed = false;
    this.look!.liquid.forEach((part, index) => {
      const shade = this.shades[index];
      TONE.set(part.color);
      // A layer that has just appeared starts as the drink it settled onto.
      if (index >= this.shaded) shade.copy(index && share < 1 ? this.shades[index - 1] : TONE);
      if (shade.equals(TONE)) return;
      if (share >= 1 || Math.abs(shade.r - TONE.r) + Math.abs(shade.g - TONE.g) + Math.abs(shade.b - TONE.b) < 0.004) shade.copy(TONE); else shade.lerp(TONE, share);
      changed = true;
    });
    this.shaded = this.look!.liquid.length;
    return changed;
  }

  /** Stands the drink as high as it is drawn now. */
  private fill() {
    const look = this.look!, scale = look.level > 0 ? this.level / look.level : 0, lastSlice = look.liquid.length - 1;
    this.slices.forEach((slice, index) => {
      const part = look.liquid[index], on = part !== undefined && this.level > 0.002;
      slice.side.visible = on; slice.cap.visible = on && index === lastSlice;
      if (!part || !on) return;
      const surface = slice.cap.material as THREE.MeshStandardMaterial;
      // Nothing shows through paper, so there the drink hides what is under it; in the clear cup the ice shows through the drink.
      slice.side.material.depthWrite = surface.depthWrite = look.paper;
      const shade = this.shades[index];
      slice.side.material.color.copy(shade); slice.side.material.emissive.copy(shade).multiplyScalar(0.45);
      surface.color.copy(shade).multiplyScalar(1.12); surface.emissive.copy(shade).multiplyScalar(0.5);
      const y0 = levelY(part.from * scale) - (index ? 0.0005 : 0), y1 = levelY(part.to * scale);
      slice.side.geometry.between(index ? y0 : BASE, y1);
      slice.cap.position.y = y1; slice.cap.scale.setScalar(radiusAt(y1) - 0.0035);
    });
    this.top = this.level > 0.002 ? levelY(this.level) : BASE;
  }

  /** Runs the part of the show that moves. `pouring` is what runs into the cup now, if anything. `calm` skips the motion and the flicker. */
  update(now: number, pouring: LiquidId | null, calm: boolean) {
    const look = this.look, dt = Math.min(100, Math.max(0, now - this.last));
    this.last = now;
    if (!look) return;
    const arrive = (since: number, ms: number) => calm ? 1 : clamp((now - since) / ms);
    const drop = arrive(this.since.shown, 220), pop = back(drop);
    this.body.scale.setScalar(0.9 + 0.1 * pop); this.body.position.y = (1 - ease(drop)) * 0.04;

    // The drink rises to where it is, and does not jump there.
    const mixed = this.mix(calm ? 1 : 1 - Math.exp(-dt / MIX_MS));
    if (Math.abs(look.level - this.level) > 0.0005) { this.level = calm ? look.level : this.level + (look.level - this.level) * (1 - Math.exp(-dt / 70)); this.fill(); }
    else if (mixed) this.fill();
    // The ice falls in, one cube after another.
    this.ice.forEach((piece, index) => {
      if (!piece.visible) return;
      const k = arrive(this.since.shown + 120 + index * 70, 260);
      piece.position.y = (piece.userData.rest as number) + (1 - back(k)) * 0.3; piece.scale.setScalar(k > 0 ? 1 : 0.001);
    });

    // A shot: the spouts swing in from the machine, the two streams run, and they swing away.
    const pulled = calm ? 2 : (now - this.since.shot) / SHOT_MS;
    this.spouts.visible = pulled >= 0 && pulled < 1 && !look.lid;
    if (this.spouts.visible) {
      const swing = ease(clamp(pulled / 0.18)) * (1 - ease(clamp((pulled - 0.86) / 0.14)));
      this.spouts.position.set(0, H + 0.06, -0.26 * (1 - swing));
      const running = pulled > 0.2 && pulled < 0.82, length = H + 0.06 - this.top;
      for (const pull of this.pulls) { pull.visible = running; pull.scale.set(1 + Math.sin(now / 30) * 0.15, length, 1); pull.position.y = -length / 2; }
    }

    // A pump: the head goes down and comes up, and beads of syrup arc into the cup.
    const pumped = calm ? 2 : (now - this.since.pump) / PUMP_MS;
    this.pumpHead.position.y = 0.146 - (pumped >= 0 && pumped < 1 ? Math.sin(Math.min(1, pumped * 2.2) * Math.PI) * 0.016 : 0);
    this.drops.forEach((bead, index) => {
      const k = (pumped * PUMP_MS - 70 - index * 32) / 190;
      bead.visible = k > 0 && k < 1 && this.bottle.visible;
      if (bead.visible) bead.position.set(NOZZLE.x * (1 - k) + 0.01 * k, NOZZLE.y + (this.top + 0.01 - NOZZLE.y) * k * k + Math.sin(k * Math.PI) * 0.035, NOZZLE.z * (1 - k));
    });

    // The pour: what pours tips in, the stream runs, and it tips away a moment after the hand lets go.
    const flowing = pouring !== null && !look.lid && look.spill === 0;
    if (flowing && this.pouring === null) this.since.pour = now;
    if (!flowing && this.pouring !== null) this.since.dry = now;
    if (flowing) this.poured = pouring;
    this.pouring = flowing ? pouring : null;
    const tipped = flowing ? ease(arrive(this.since.pour, 140)) : 1 - ease(arrive(this.since.dry, 220)), tapped = this.poured === 'brew';
    const circle = look.dripper && flowing && !calm ? now / 260 : 0, swirl = look.dripper ? 0.02 : 0, sx = (tapped ? 0 : LIP.x) + Math.cos(circle) * swirl - (look.dripper ? LIP.x : 0), sz = Math.sin(circle) * swirl;
    this.jug.visible = !tapped && tipped > 0.01; this.tap.visible = tapped && (flowing || tipped > 0.01);
    if (this.jug.visible) {
      this.jugSkin.color.set(this.poured === 'water' ? '#2B2F33' : '#D8DDE2'); this.jugSkin.metalness = this.poured === 'water' ? 0.3 : 0.75;
      this.jug.position.set(sx - LIP.x + 0.062 + (1 - tipped) * 0.16, H + 0.135 + (1 - tipped) * 0.08, sz); this.jug.rotation.z = 1.15 * tipped;
    }
    if (this.tap.visible) { this.tap.position.z = -(1 - Math.max(tipped, flowing ? 1 : 0)) * 0.1; this.tapHandle.rotation.x = 0.9 * tipped; }
    const landing = look.dripper ? DRIP_Y : this.top, mouth = tapped ? H + 0.122 : LIP.y;
    this.stream.visible = flowing && tipped > 0.6; this.ripple.visible = this.stream.visible && !look.dripper;
    if (this.stream.visible) {
      const length = mouth - landing, wobble = calm ? 1 : 1 + Math.sin(now / 38) * 0.14;
      this.stream.material.color.set(liquidTone[this.poured]); this.stream.material.emissive.set(liquidTone[this.poured]).multiplyScalar(0.25);
      this.stream.scale.set(wobble, length, wobble); this.stream.position.set(sx, landing + length / 2, sz);
      this.ripple.position.set(sx, this.top + 0.0006, sz); this.ripple.scale.setScalar(0.016 + (calm ? 0.008 : Math.abs(Math.sin(now / 90)) * 0.012));
    }

    // The dripper: water stands on the grounds while it pours and for a moment after, the coffee runs out under it, and the grounds swell when the water rests.
    if (this.dripper.visible) {
      const wetted = flowing ? 1 : 1 - arrive(this.since.dry, 900), bloom = arrive(this.since.rested, 500);
      this.pool.visible = wetted > 0.02 && look.level > 0; (this.pool.material as THREE.MeshStandardMaterial).opacity = 0.8 * wetted;
      this.grounds.scale.set(1, 0.55 + 0.45 * look.rested / 3 + Math.sin(bloom * Math.PI) * 0.35, 1);
      this.drip.visible = this.pool.visible;
      if (this.drip.visible) { const length = H + 0.008 - this.top; this.drip.scale.set(1, length, 1); this.drip.position.set(0, this.top + length / 2, 0); }
    } else this.drip.visible = false;

    // A heart on the milk, which opens out from the middle.
    this.art.visible = look.art !== null && !look.lid && look.level > 0;
    if (this.art.visible) { const k = back(arrive(this.since.art, 360)); this.art.position.y = this.top + 0.0012; this.art.scale.setScalar(Math.max(0.001, (radiusAt(this.top) - 0.006) * k)); this.art.rotation.z = (1 - k) * 1.2; }

    // The top and the lid: caramel or cream first, then the lid comes down on it, and a hot cup's sleeve comes up.
    const wait = look.topping ? TOP_MS : 0, topped = arrive(this.since.lid, TOP_MS);
    this.drizzle.visible = look.topping === 'drizzle'; this.cream.visible = look.topping === 'cream';
    if (this.drizzle.visible) { this.drizzle.position.y = this.top + 0.002; this.drizzle.scale.setScalar(Math.max(0.001, (radiusAt(this.top) - 0.005) * ease(topped))); this.drizzle.rotation.z = topped * 1.6; }
    if (this.cream.visible) { this.cream.position.y = this.top; this.cream.scale.setScalar(Math.max(0.001, back(topped))); this.cream.rotation.y = topped * 3; }
    const lidded = arrive(this.since.lid + wait, 260);
    this.lid.visible = look.lid && (calm || now >= this.since.lid + wait);
    if (this.lid.visible) this.lid.position.y = H + (1 - back(lidded)) * 0.1;
    this.sleeve.visible = look.sleeve && this.lid.visible;
    if (this.sleeve.visible) this.sleeve.position.y = Math.pow(1 - arrive(this.since.lid + wait + 160, 300), 3) * -0.16;

    // Steam off a hot drink: from the cup while it is open, from the sip hole once the lid is on.
    const hot = look.paper && look.level > 0.05 && !calm && !look.dripper;
    this.steam.forEach((wisp, index) => {
      wisp.visible = hot;
      if (!hot) return;
      const k = (now / 1900 + index / 3) % 1, lidOn = this.lid.visible;
      wisp.position.set((lidOn ? 0.028 : 0) + Math.sin(k * 6 + index * 2) * 0.012, (lidOn ? H + 0.03 : H - 0.01) + k * 0.13, lidOn ? 0.012 : 0);
      wisp.scale.setScalar((lidOn ? 0.02 : 0.035) + k * 0.06); wisp.material.opacity = Math.sin(k * Math.PI) * 0.4;
    });
  }

  dispose() { for (const item of this.owned) item.dispose(); }
}
