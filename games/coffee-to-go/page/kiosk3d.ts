// The inside of the kiosk as the barista sees it: the counter, the wall with the takeaway window in it, the awning and
// the hanging sign outside, and the cafe's furniture standing on the counter. The counter is procedural, so a page that
// brings no furniture still gets a working one. Metres; the counter top is y = 1, the window wall's outer face z = -0.8.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CREAM, houseFont, PINK } from '../../barista-blast/page/art.ts';
import type { FurnitureModels } from '../../barista-blast/page/host.ts';
import { tools, type ToolId } from '../drinks.ts';
import type { UpgradeId } from '../shop.ts';

export const COUNTER = 1;
export const WALL = -0.8;
/** The opening of the window, from the sill up to the lintel. */
const OPENING = { half: 1.05, top: 2.35 };
const WOOD = '#C99560', PLASTER = '#F1E0C2', TRIM = '#7A4B3A', CARD = '#3B2418';
/** The room behind the barista: its side walls, its back wall, and where each resident stands, beans on the left and milk on the right. */
const ROOM = { side: 2.3, back: 3.4 };
export const CREW_SPOTS: readonly { x: number; z: number }[] = [{ x: -1.2, z: 3.0 }, { x: 1.2, z: 3.0 }];
/** Where a resident who goes to fetch more walks to: the door in the back wall, out of sight. */
export const CREW_DOOR: readonly { x: number; z: number }[] = [{ x: -0.55, z: 3.3 }, { x: 0.55, z: 3.3 }];

/** What stands on the counter: the cafe's furniture by id, with where (across, back from the middle), how it is turned, its size, and the tool it comes with, if it is not there from the first day. */
const furniture: readonly (readonly [id: string, x: number, z: number, turn: number, size: number, needs?: ToolId])[] = [
  ['daybreak__espresso_machine_core_v1', -0.98, -0.2, 8, 1.15],
  ['atelier__item_09_pourover_station', -0.66, -0.34, -14, 0.8, 'dripper'],
  ['terra__counter_tissue_stirrer_caddy', -0.36, 0.26, 24, 1.1],
  ['terra__counter_pitcher_tamper_mat', -0.9, 0.28, 0, 1],
  ['terra__counter_classic_cash_register', 1.0, -0.22, -14, 1.1],
  ['terra__counter_takeaway_carrier', 0.5, -0.3, 6, 1.1],
  ['terra__counter_service_bell', 0.4, 0.24, 0, 1.3],
  ['everyday__item_d03_takeaway_cup', 0.74, 0.16, 0, 1.3],
  ['everyday__item_d03_takeaway_cup', 0.86, 0.04, 0, 1.3],
  ['everyday__item_d03_takeaway_cup', 0.8, 0.28, 0, 1.3],
];
/** What stands on the pavement outside, in world metres. */
const outside: readonly (readonly [id: string, x: number, z: number, turn: number, size: number])[] = [
  ['atelier__item_21_cafe_sandwich_sign', 1.5, -1.5, -25, 1.2],
];

function grain() {
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = WOOD; ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 256; row += 2) { ctx.fillStyle = `rgba(90,50,20,${0.05 + (row * 7 % 11) / 120})`; ctx.fillRect(0, row, 256, 1 + (row * 5 % 3)); }
  ctx.fillStyle = 'rgba(60,30,10,0.35)'; for (const row of [0, 64, 128, 192]) ctx.fillRect(0, row, 256, 2);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4;
  return texture;
}

/** The neon sign: tubes of light drawn with their own glow. */
function neon() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 220;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(20,12,10,0.9)'; ctx.beginPath(); ctx.roundRect(6, 6, 500, 208, 30); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const tube = (text: string, y: number, size: number, color: string) => {
    ctx.font = `900 ${size}px ${houseFont()}`;
    ctx.shadowColor = color; ctx.shadowBlur = 26; ctx.strokeStyle = color; ctx.lineWidth = 9; ctx.strokeText(text, 256, y);
    ctx.shadowBlur = 8; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.strokeText(text, 256, y);
  };
  tube('COFFEE', 78, 88, '#FF5C8A'); tube('TO GO', 160, 70, '#6BFFD8');
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

function board() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 200;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = CARD; ctx.beginPath(); ctx.roundRect(4, 4, 504, 192, 26); ctx.fill();
  ctx.strokeStyle = '#D9A877'; ctx.lineWidth = 8; ctx.stroke();
  ctx.fillStyle = CREAM; ctx.font = `900 74px ${houseFont()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('COFFEE', 256, 74); ctx.fillText('TO GO', 256, 144);
  ctx.fillStyle = PINK; ctx.beginPath(); ctx.arc(60, 100, 16, 0, Math.PI * 2); ctx.arc(452, 100, 16, 0, Math.PI * 2); ctx.fill();
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

export class Kiosk {
  readonly group = new THREE.Group();
  /** Lights the counter from above when the day is dim. */
  readonly lantern = new THREE.PointLight('#FFD9A0', 0, 7, 1.6);
  private readonly owned: { dispose(): void }[] = [];
  private pool: FurnitureModels | null;
  private alive = true;
  /** What is on the counter only once the kiosk has earned it, by tool; and how many tools it has now. */
  private readonly gear = new Map<ToolId, THREE.Object3D[]>(); private owned_ = 0;
  /** A thing that has just arrived pops up: what, and when it began. */
  private readonly pops: { part: THREE.Object3D; since: number }[] = []; private now = 0;
  /** The carrier with the cups that wait for the rest of an order. */
  private readonly carrier = new THREE.Group(); private readonly carried: THREE.Object3D[] = [];
  /** What the shop has sold the kiosk, by upgrade, and the bulbs of the string lights, which twinkle. */
  private readonly extras = new Map<UpgradeId, THREE.Object3D>();
  /** What an upgrade takes the place of: the striped awning goes when the mint one comes, the board when the neon does. */
  private readonly replaced = new Map<UpgradeId, THREE.Object3D>(); private bought: readonly UpgradeId[] = [];
  private readonly brewing = new THREE.Group();
  private readonly level: THREE.Mesh;
  private readonly till: THREE.CanvasTexture;
  private sales = -1;
  private readonly bulbs: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  /** The beans in the big jar on the left, and the milk cartons on the right: they show how much is left. */
  private readonly beans: THREE.Mesh; private readonly cartons: THREE.Object3D[] = [];

  constructor(pool: FurnitureModels) {
    this.pool = pool;
    const own = <Item extends { dispose(): void }>(item: Item) => { this.owned.push(item); return item; };
    const material = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra }));
    const block = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, shadow = true) => {
      const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(w, h, d)), mat); mesh.position.set(x, y + h / 2, z); mesh.castShadow = shadow; mesh.receiveShadow = true; this.group.add(mesh); return mesh;
    };
    const { group } = this;

    // The counter, with its wooden top.
    const wood = grain(); own(wood); wood.repeat.set(1.6, 0.8);
    const top = material('#FFFFFF', { map: wood, roughness: 0.5 });
    block(top, 3.6, 0.06, 1.6, 0, COUNTER - 0.06, 0);
    block(material('#5B3A29'), 3.6, 0.7, 0.05, 0, COUNTER - 0.76, 0.78);
    // The pale mat the cup is made on: coffee is the colour of the wood, and has to be read against something lighter.
    block(material('#F4EBDD', { roughness: 0.85, emissive: '#F4EBDD', emissiveIntensity: 0.3 }), 0.62, 0.006, 0.9, 0, COUNTER, -0.12, false);

    // The wall: plaster either side of the window and above it, with a frame of dark wood round the opening.
    const wall = material(PLASTER, { roughness: 0.9 }), frame = material(TRIM, { roughness: 0.6 });
    const side = (6 - OPENING.half) / 2 + OPENING.half;
    block(wall, 6 - OPENING.half, 3.2, 0.2, -side, COUNTER, WALL + 0.1); block(wall, 6 - OPENING.half, 3.2, 0.2, side, COUNTER, WALL + 0.1);
    block(wall, OPENING.half * 2, 3.6 - OPENING.top, 0.2, 0, OPENING.top, WALL + 0.1);
    // The frame stands a centimetre into the opening: flush with the plaster, the two fight for the same pixels and flicker.
    for (const x of [-OPENING.half - 0.04, OPENING.half + 0.04]) block(frame, 0.1, OPENING.top - COUNTER + 0.1, 0.3, x, COUNTER, WALL + 0.07);
    block(frame, OPENING.half * 2 + 0.2, 0.11, 0.3, 0, OPENING.top - 0.01, WALL + 0.07);
    block(frame, OPENING.half * 2 + 0.2, 0.05, 0.14, 0, COUNTER, WALL + 0.02);
    // Shelves along the wall inside, with a few jars, so the room has something on its walls.
    block(frame, 1.4, 0.04, 0.2, -1.9, 1.8, WALL + 0.3, false); block(frame, 1.4, 0.04, 0.2, 1.9, 1.8, WALL + 0.3, false);

    // The awning over the window, striped like BARISTA BLAST!!'s, with its scalloped edge, and the sign that hangs from it.
    const stripes = [material(PINK, { roughness: 0.7 }), material(CREAM, { roughness: 0.7 })], striped = new THREE.Group(), hung = new THREE.Group();
    const slat = 0.2, count = 14, lean = 0.34;
    for (let at = 0; at < count; at++) {
      const x = (at - (count - 1) / 2) * slat, mat = stripes[at % 2];
      const roof = new THREE.Mesh(own(new THREE.BoxGeometry(slat, 0.03, 0.82)), mat); roof.position.set(x, 2.58, WALL - 0.37); roof.rotation.x = -lean; roof.castShadow = true; roof.receiveShadow = true;
      // The hem reaches up into the roof's outer edge (its underside is at about 2.43), so no sky shows between them.
      const hem = new THREE.Mesh(own(new THREE.BoxGeometry(slat, 0.24, 0.03)), mat); hem.position.set(x, 2.33, WALL - 0.76); hem.castShadow = true;
      striped.add(roof, hem);
    }
    const edge = material(CARD), face = own(new THREE.MeshBasicMaterial({ map: own(board()) }));
    const sign = new THREE.Mesh(own(new THREE.BoxGeometry(0.8, 0.31, 0.05)), [edge, edge, edge, edge, face, face]);
    sign.position.set(0.82, 1.95, WALL - 0.66); sign.rotation.y = 0.03; sign.castShadow = true;
    for (const at of [-0.3, 0.3]) { const chain = new THREE.Mesh(own(new THREE.CylinderGeometry(0.008, 0.008, 0.42)), material('#2A2A2A')); chain.position.set(0.82 + at, 2.2, WALL - 0.66); hung.add(chain); }
    hung.add(sign);
    group.add(striped, hung);
    this.replaced.set('awning', striped); this.replaced.set('neon', hung);

    // What the kiosk earns: the bottles of caramel and chocolate beside the syrup, and the cold brew tower with its tap.
    const part = (geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const mesh = new THREE.Mesh(own(geometry), mat); mesh.position.set(x, y, z); mesh.castShadow = true; return mesh; };
    const chrome = material('#C9CED3', { roughness: 0.2, metalness: 0.8 }), dark = material('#1E1B1A', { roughness: 0.6 });
    const pumpBottle = (tone: string, x: number, z: number) => {
      const bottle = new THREE.Group(), glass = material(tone, { roughness: 0.25 });
      bottle.add(part(new THREE.CylinderGeometry(0.027, 0.03, 0.115, 20), glass, 0, 0.0575, 0), part(new THREE.CylinderGeometry(0.012, 0.022, 0.02, 16), glass, 0, 0.125, 0), part(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16), dark, 0, 0.14, 0),
        part(new THREE.CylinderGeometry(0.0035, 0.0035, 0.034, 8), chrome, 0, 0.158, 0), part(new THREE.BoxGeometry(0.04, 0.008, 0.012), dark, -0.014, 0.177, 0));
      bottle.position.set(x, COUNTER, z); bottle.rotation.y = -0.5; group.add(bottle);
      return bottle;
    };
    const rack = part(new THREE.BoxGeometry(0.24, 0.012, 0.085), material('#8A5A3C'), 0.26, COUNTER + 0.006, -0.3); rack.receiveShadow = true; group.add(rack);
    pumpBottle('#F2D08A', 0.19, -0.3);
    this.gear.set('caramel', [pumpBottle('#C97B2A', 0.26, -0.3)]);
    this.gear.set('chocolate', [pumpBottle('#4A2A1A', 0.33, -0.3)]);
    const tower = new THREE.Group();
    tower.add(part(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 24), dark, 0, 0.01, 0), part(new THREE.CylinderGeometry(0.022, 0.026, 0.3, 20), chrome, 0, 0.17, 0), part(new THREE.SphereGeometry(0.03, 20, 14), chrome, 0, 0.33, 0),
      part(new THREE.BoxGeometry(0.11, 0.014, 0.09), dark, 0, 0.007, 0.06));
    for (const side of [-1, 1]) {
      const spout = part(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 12), chrome, side * 0.022, 0.26, 0.035); spout.rotation.x = Math.PI / 2 - 0.5;
      tower.add(spout, part(new THREE.BoxGeometry(0.012, 0.06, 0.012), dark, side * 0.022, 0.31, 0.05), part(new THREE.SphereGeometry(0.011, 12, 10), dark, side * 0.022, 0.345, 0.05));
    }
    tower.position.set(-0.4, COUNTER, -0.38); tower.rotation.y = 0.3; tower.scale.setScalar(0.78); tower.userData.size = 0.78; group.add(tower);
    this.gear.set('tap', [tower]);

    // The carrier, in card, with room for three cups.
    const card = material('#B98655', { roughness: 0.9 });
    this.carrier.add(part(new THREE.BoxGeometry(0.26, 0.03, 0.1), card, 0, 0.015, 0), part(new THREE.BoxGeometry(0.012, 0.13, 0.012), card, -0.05, 0.085, 0), part(new THREE.BoxGeometry(0.012, 0.13, 0.012), card, 0.05, 0.085, 0), part(new THREE.BoxGeometry(0.115, 0.014, 0.014), card, 0, 0.15, 0));
    for (let slot = 0; slot < 3; slot++) {
      const cup = new THREE.Group();
      cup.add(part(new THREE.CylinderGeometry(0.03, 0.022, 0.09, 18), material('#FBF7EE', { roughness: 0.6 }), 0, 0.07, 0), part(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 18), material('#F6F1E6', { roughness: 0.4 }), 0, 0.12, 0));
      cup.position.set((slot - 1) * 0.085, 0, slot === 1 ? 0.012 : 0); cup.visible = false; this.carried.push(cup); this.carrier.add(cup);
    }
    this.carrier.position.set(0.2, COUNTER, -0.13); this.carrier.rotation.y = -0.15; this.carrier.visible = false; group.add(this.carrier);
    this.equip(0, 0);

    // What the shop sells. A longer awning in mint, out over the line.
    const awning = new THREE.Group(), mint = [material('#6BFFD8', { roughness: 0.7 }), material(CREAM, { roughness: 0.7 })];
    for (let at = 0; at < 16; at++) {
      const x = (at - 7.5) * 0.2, mat = mint[at % 2];
      const roof = new THREE.Mesh(own(new THREE.BoxGeometry(0.2, 0.025, 0.7)), mat); roof.position.set(x, 2.38, WALL - 1.02); roof.rotation.x = -0.2; roof.castShadow = true;
      const hem = new THREE.Mesh(own(new THREE.BoxGeometry(0.2, 0.16, 0.025)), mat); hem.position.set(x, 2.24, WALL - 1.36); hem.castShadow = true;
      awning.add(roof, hem);
    }
    for (const x of [-1.55, 1.55]) awning.add(part(new THREE.CylinderGeometry(0.025, 0.025, 2.3, 10), material('#2A2A2A', { metalness: 0.5, roughness: 0.4 }), x, 1.15, WALL - 1.34));
    // A short stack of clear cups with the band marked on them, beside the mat.
    const guide = new THREE.Group(), clear = material('#DDF3FF', { roughness: 0.15, transparent: true, opacity: 0.6 }), mark = material('#FF5C8A', { roughness: 0.5 });
    for (let at = 0; at < 3; at++) guide.add(part(new THREE.CylinderGeometry(0.033, 0.024, 0.1, 18, 1, true), clear, 0, 0.05 + at * 0.018, 0), part(new THREE.CylinderGeometry(0.0335, 0.0325, 0.012, 18, 1, true), mark, 0, 0.083 + at * 0.018, 0));
    guide.position.set(0.37, COUNTER, -0.02);
    // The neon sign, hanging where the board hung: it takes the board's place.
    const glow = own(new THREE.MeshBasicMaterial({ map: own(neon()), transparent: true, toneMapped: false }));
    const lit = new THREE.Group(), tubes = new THREE.Mesh(own(new THREE.PlaneGeometry(0.7, 0.3)), glow);
    lit.add(tubes);
    for (const at of [-0.26, 0.26]) lit.add(part(new THREE.CylinderGeometry(0.006, 0.006, 0.36), material('#2A2A2A'), at, 0.33, 0));
    lit.position.set(0.82, 1.98, WALL - 0.62); lit.rotation.y = 0.03;
    // String lights along the inside of the lintel, sagging between three hooks.
    const lights = new THREE.Group(), wire = material('#2A2A2A');
    const tones = ['#FFC83D', '#FF8FA3', '#6BFFD8', '#FFF1C9'];
    const sag = (x: number) => 2.27 - 0.07 * Math.sin(((x + 1) / 1) * Math.PI) ** 2;
    for (let at = 0; at <= 20; at++) {
      const x = -1 + at * 0.1, bulb = new THREE.Mesh(own(new THREE.SphereGeometry(0.018, 10, 8)), own(new THREE.MeshBasicMaterial({ color: tones[at % tones.length], toneMapped: false })));
      bulb.position.set(x, sag(x) - 0.03, WALL + 0.24); bulb.userData.tone = tones[at % tones.length]; this.bulbs.push(bulb); lights.add(bulb);
      if (at < 20) { const from = new THREE.Vector3(x, sag(x), WALL + 0.24), to = new THREE.Vector3(x + 0.1, sag(x + 0.1), WALL + 0.24), seg = part(new THREE.CylinderGeometry(0.002, 0.002, from.distanceTo(to), 4), wire, (x + x + 0.1) / 2, (from.y + to.y) / 2, WALL + 0.24); seg.rotation.z = Math.atan2(to.y - from.y, 0.1) - Math.PI / 2; seg.castShadow = false; lights.add(seg); }
    }
    const gold = material('#F3AE3C', { metalness: 0.25, roughness: 0.3 });
    const lamp = own(new THREE.MeshBasicMaterial({ color: '#B5FFD7', toneMapped: false }));
    const machine = (x: number, tone: string) => {
      const unit = new THREE.Group(), enamel = material(tone, { roughness: 0.28 });
      unit.position.set(x, COUNTER + 0.006, -0.125); unit.rotation.y = -x * 1.3;
      unit.add(
        part(new RoundedBoxGeometry(0.163, 0.027, 0.166, 2, 0.01), dark, 0, 0.014, 0),
        part(new RoundedBoxGeometry(0.157, 0.224, 0.063, 2, 0.014), enamel, 0, 0.128, -0.05),
        part(new RoundedBoxGeometry(0.165, 0.078, 0.164, 2, 0.014), enamel, 0, 0.22, 0),
        part(new THREE.CylinderGeometry(0.04, 0.034, 0.022, 20), chrome, 0, 0.172, 0.03),
        part(new THREE.CylinderGeometry(0.009, 0.008, 0.014, 12), dark, 0, 0.155, 0.03),
        part(new THREE.CylinderGeometry(0.052, 0.052, 0.006, 20), chrome, 0, 0.03, 0.023),
        part(new THREE.CylinderGeometry(0.023, 0.023, 0.01, 24).rotateX(Math.PI / 2), gold, -0.04, 0.22, 0.084),
        part(new THREE.CircleGeometry(0.018, 24), mint[1], -0.04, 0.22, 0.09),
        part(new THREE.BoxGeometry(0.003, 0.017, 0.002).rotateZ(-0.65), dark, -0.036, 0.225, 0.091),
        part(new RoundedBoxGeometry(0.06, 0.026, 0.01, 1, 0.004), dark, 0.031, 0.22, 0.083),
      );
      for (const dx of [-0.015, 0.015]) unit.add(part(new THREE.CircleGeometry(0.007, 12), lamp, 0.031 + dx, 0.22, 0.089));
      return unit;
    };
    const brewer = machine(-0.215, '#36B5A1'), twin = machine(0.215, '#FF8795');
    this.level = part(new THREE.CylinderGeometry(0.032, 0.025, 0.081, 20).translate(0, 0.0405, 0), material('#A8693B'), 0, 0.035, 0.03);
    this.brewing.add(this.level,
      part(new THREE.CylinderGeometry(0.035, 0.026, 0.09, 20, 1, true), clear, 0, 0.078, 0.03),
      part(new THREE.CylinderGeometry(0.036, 0.036, 0.005, 20, 1, true), mint[1], 0, 0.123, 0.03),
      part(new THREE.CylinderGeometry(0.003, 0.003, 0.11, 8), material('#693D28'), 0, 0.093, 0.03));
    this.brewing.visible = false; twin.add(this.brewing);
    const cashier = new THREE.Group();
    cashier.position.set(0.26, COUNTER + 0.006, -0.49); cashier.rotation.y = -0.22;
    cashier.add(
      part(new RoundedBoxGeometry(0.21, 0.07, 0.14, 2, 0.012), gold, 0, 0.035, 0),
      part(new THREE.CylinderGeometry(0.018, 0.023, 0.23, 12), chrome, 0, 0.18, 0),
      part(new RoundedBoxGeometry(0.215, 0.109, 0.045, 2, 0.012), gold, 0, 0.33, 0),
      part(new RoundedBoxGeometry(0.19, 0.084, 0.012, 2, 0.006), dark, 0, 0.33, 0.023),
    );
    const display = document.createElement('canvas');
    display.width = 384; display.height = 160;
    this.till = own(new THREE.CanvasTexture(display)); this.till.colorSpace = THREE.SRGBColorSpace;
    cashier.add(part(new THREE.PlaneGeometry(0.18, 0.075), own(new THREE.MeshBasicMaterial({ map: this.till, toneMapped: false })), 0, 0.33, 0.03));
    this.takings(0);
    for (const [id, extra] of [['awning', awning], ['guide', guide], ['neon', lit], ['lights', lights], ['brewer', brewer], ['cashier', cashier], ['twin', twin]] as const) { extra.visible = false; this.extras.set(id, extra); group.add(extra); }

    // Behind the barista: a floor, two side walls and a back wall with a door, the bean corner on the left and the milk corner on the right.
    const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(ROOM.side * 2, ROOM.back - WALL)), material('#8C6A52', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.005, (ROOM.back + WALL) / 2); floor.receiveShadow = true; group.add(floor);
    const inside = material('#F6E7CC', { roughness: 0.92 }), paneled = material('#E8C9A0', { roughness: 0.9 });
    for (const sign of [-1, 1]) {
      const wallSide = new THREE.Mesh(own(new THREE.BoxGeometry(0.12, 3, ROOM.back - WALL)), inside); wallSide.position.set(sign * (ROOM.side + 0.06), 1.5, (ROOM.back + WALL) / 2); wallSide.receiveShadow = true; group.add(wallSide);
      const wainscot = new THREE.Mesh(own(new THREE.BoxGeometry(0.02, 0.9, ROOM.back - WALL - 0.4)), paneled); wainscot.position.set(sign * (ROOM.side - 0.01), 0.45, (ROOM.back + WALL) / 2 + 0.2); group.add(wainscot);
    }
    block(inside, ROOM.side * 2, 3, 0.12, 0, 0, ROOM.back + 0.06, false);
    block(material('#9A6544', { roughness: 0.7 }), 0.9, 2.05, 0.04, 0, 0, ROOM.back - 0.02, false);
    block(material('#D9A877', { roughness: 0.5, metalness: 0.4 }), 0.06, 0.06, 0.05, 0.3, 1.0, ROOM.back - 0.05, false);
    // A back bench along each side wall, at hip height.
    for (const sign of [-1, 1]) {
      block(material('#B07A52', { roughness: 0.8 }), 0.62, 0.9, 1.5, sign * (ROOM.side - 0.31), 0, 1.75);
      block(top, 0.68, 0.05, 1.56, sign * (ROOM.side - 0.34), 0.9, 1.75);
    }
    // The bean corner: a tall glass jar whose beans go down as shots are pulled, a grinder, and sacks on a shelf.
    const glass = material('#DDF3FF', { roughness: 0.08, transparent: true, opacity: 0.22, depthWrite: false }), roast = material('#6B3B1C', { roughness: 0.85, emissive: '#3A1A08', emissiveIntensity: 0.25 });
    const jar = part(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 28, 1, true), glass, -ROOM.side + 0.34, 0.95 + 0.31, 1.45); jar.castShadow = false; group.add(jar);
    group.add(part(new THREE.CylinderGeometry(0.21, 0.21, 0.05, 28), material('#7A4B3A'), -ROOM.side + 0.34, 0.95 + 0.645, 1.45));
    this.beans = part(new THREE.CylinderGeometry(0.19, 0.19, 1, 24).translate(0, 0.5, 0), roast, -ROOM.side + 0.34, 0.955, 1.45); this.beans.scale.y = 0.6; group.add(this.beans);
    const grinder = new THREE.Group();
    grinder.add(part(new THREE.BoxGeometry(0.2, 0.3, 0.2), material('#2E2A28', { roughness: 0.4, metalness: 0.3 }), 0, 0.15, 0), part(new THREE.ConeGeometry(0.11, 0.2, 20, 1, true).rotateX(Math.PI), glass, 0, 0.42, 0));
    grinder.position.set(-ROOM.side + 0.34, 0.95, 2.05); group.add(grinder);
    const sack = material('#C9A979', { roughness: 1 });
    block(frame, 0.3, 0.04, 1.2, -ROOM.side + 0.15, 1.85, 1.75, false);
    for (const z of [1.35, 1.75, 2.15]) group.add(part(new THREE.SphereGeometry(0.15, 14, 10).scale(0.9, 1.2, 0.8), sack, -ROOM.side + 0.16, 2.02, z));
    // The milk corner: a fridge with a round handle, and cartons on the bench, one gone for every quarter used.
    const fridge = material('#F7F4EE', { roughness: 0.35 });
    block(fridge, 0.66, 1.9, 0.7, ROOM.side - 0.33, 0, 2.95);
    group.add(part(new THREE.BoxGeometry(0.03, 0.5, 0.04), material('#C9CED3', { metalness: 0.7, roughness: 0.25 }), ROOM.side - 0.68, 1.15, 2.7));
    group.add(part(new THREE.BoxGeometry(0.005, 1.8, 0.6), material('#DAD5CC'), ROOM.side - 0.665, 0.95, 2.95));
    const carton = material('#FFFFFF', { roughness: 0.6 }), cap = material('#5BA7E0', { roughness: 0.5 });
    for (let at = 0; at < 4; at++) {
      const one = new THREE.Group(), x = ROOM.side - 0.22 - (at % 2) * 0.2, z = 1.15 + Math.floor(at / 2) * 0.22;
      one.add(part(new THREE.BoxGeometry(0.12, 0.24, 0.12), carton, 0, 0.12, 0), part(new THREE.BoxGeometry(0.12, 0.06, 0.12), cap, 0, 0.27, 0));
      one.position.set(x, 0.95, z); one.rotation.y = at * 0.2; this.cartons.push(one); group.add(one);
    }

    this.lantern.position.set(0, 2.5, 0.2); group.add(this.lantern);
    void this.dress();
  }

  /** Brings in the cafe's furniture. Each piece arrives when it is loaded; one that does not simply is not there. */
  private async dress() {
    const pool = this.pool;
    if (!pool) return;
    const stand = (id: string, x: number, y: number, z: number, turn: number, size: number, needs?: ToolId) => pool.load(id).then(model => {
      if (!this.alive) return;
      model.position.set(x, y, z); model.rotation.y = turn * Math.PI / 180; model.scale.setScalar(size); model.userData.size = size;
      model.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true; } });
      this.group.add(model);
      if (needs) { this.gear.set(needs, [...this.gear.get(needs) ?? [], model]); model.visible = this.has(needs); }
    }, () => {});
    for (const [id] of [...furniture, ...outside]) pool.warm?.(id);
    await Promise.all([
      ...furniture.map(([id, x, z, turn, size, needs]) => stand(id, x, COUNTER, z, turn, size, needs)),
      ...outside.map(([id, x, z, turn, size]) => stand(id, x, 0, z, turn, size)),
    ]);
  }

  private has(tool: ToolId) { return tools.findIndex(entry => entry.id === tool) < this.owned_; }
  private pop(part: THREE.Object3D) { if (!this.pops.some(pop => pop.part === part)) this.pops.push({ part, since: this.now }); }

  /** The kiosk has `count` tools: what came with each stands on the counter, and what has just come pops up. */
  equip(count: number, now: number) {
    const before = this.owned_;
    this.owned_ = count; this.now = now;
    for (const [tool, parts] of this.gear) {
      const at = tools.findIndex(entry => entry.id === tool), on = at < count;
      for (const part of parts) { part.visible = on; if (on && at >= before && before < count && now > 0) this.pop(part); }
    }
  }

  /** What the shop has sold the kiosk: each stands from the morning after it was bought, and what is new pops up. */
  upgrade(owned: readonly UpgradeId[], now: number) {
    for (const [id, extra] of this.extras) {
      const on = owned.includes(id);
      if (on && !this.bought.includes(id) && now > 0) this.pop(extra);
      extra.visible = on;
      const old = this.replaced.get(id);
      if (old) old.visible = !on;
    }
    this.carrier.position.z = owned.includes('twin') ? 0.07 : -0.13;
    this.bought = [...owned];
  }

  /** How much is left of the beans and the milk, as shares of full. */
  stock(beans: number, milk: number) {
    this.beans.scale.y = Math.max(0.001, Math.min(1, beans) * 0.6);
    this.cartons.forEach((carton, at) => { carton.visible = milk > at / this.cartons.length + 0.001; });
  }

  takings(sales: number) {
    if (sales === this.sales) return;
    this.sales = sales;
    const display = this.till.image as HTMLCanvasElement, ctx = display.getContext('2d')!;
    ctx.fillStyle = '#172820'; ctx.fillRect(0, 0, display.width, display.height);
    ctx.fillStyle = '#B5FFD7'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '900 108px monospace';
    ctx.fillText(`$${sales}`, display.width / 2, display.height / 2 + 6, display.width - 16);
    this.till.needsUpdate = true;
  }

  /** How many cups wait in the carrier. */
  shelf(carried: number, progress: number | null) {
    this.brewing.visible = progress !== null;
    this.level.scale.y = Math.max(0.001, progress ?? 0);
    if (carried > 0 && !this.carrier.visible) this.pop(this.carrier);
    this.carrier.visible = carried > 0;
    this.carried.forEach((cup, slot) => { if (slot < carried && !cup.visible) this.pop(cup); cup.visible = slot < carried; });
  }

  /** Plays the pop of what has just arrived. */
  update(now: number) {
    this.now = now;
    // The string lights twinkle, each bulb in its own time.
    if (this.extras.get('lights')?.visible) this.bulbs.forEach((bulb, at) => { const k = 0.65 + 0.35 * Math.max(0, Math.sin(now / 380 + at * 1.7)); bulb.material.color.set(bulb.userData.tone as string).multiplyScalar(k); });
    for (let at = this.pops.length - 1; at >= 0; at--) {
      const { part, since } = this.pops[at], k = Math.min(1, (now - since) / 380), over = 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
      part.scale.setScalar(Math.max(0.001, k >= 1 ? 1 : over) * (part.userData.size as number | undefined ?? 1));
      if (k >= 1) this.pops.splice(at, 1);
    }
  }

  dispose() {
    this.alive = false;
    for (const item of this.owned) item.dispose();
    this.pool?.dispose(); this.pool = null;
  }
}
