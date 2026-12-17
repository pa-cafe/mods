// The people on the pavement: the guest at the window, the line behind them, the guest who has just left with their
// cup, and a few strangers crossing on the far side. Each is a flat standing picture cut from BARISTA BLAST!!'s sheet
// of poses, set in the scene so the window frame hides part of them and the day's light reaches them. They all face the
// kiosk, which is the only way the sheet's poses read.
import * as THREE from 'three';
import { type AtlasLook, hash } from '../../barista-blast/page/art.ts';
import { CREW_DOOR, CREW_SPOTS } from './kiosk3d.ts';
import type { Queued, Worker } from './picture.ts';
import { poseBox, type Pose } from './sprites.ts';

/** How tall a guest stands, soles to hair. */
const TALL = 1.72;
const SPEED = 3.2, LEAVING = 2.0;
/** Where the line stands, front first, then where newcomers come from and where the leaving go. */
const places = [{ x: 0, z: -1.95 }, { x: -1.15, z: -2.6 }, { x: -2.1, z: -3.15 }, { x: -2.95, z: -3.6 }, { x: -3.7, z: -3.95 }] as const;
/** Just out of sight to the left, and where the guests go off to the right. The rules give a guest 1.2 s to step up, so the walk is short. */
const ENTRY = { x: -5.4, z: -4.3 }, EXIT = { x: 4.4, z: -2.45 }, HIDDEN = -4.6;
const strangers: readonly AtlasLook[] = ['gemini', 'deepseek', 'qwen', 'doubao'];

class Figure {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly blob: THREE.Mesh;
  private look: AtlasLook | '' = ''; private pose: Pose | '' = ''; private tall = 1;
  constructor(material: THREE.MeshBasicMaterial, blob: THREE.Mesh) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), material);
    this.mesh.frustumCulled = false;
    this.blob = blob;
  }
  /** Cuts the pose out of the sheet. `sheet` is the sheet's size in pixels. */
  show(look: AtlasLook, pose: Pose, sheet: { width: number; height: number }) {
    if (look === this.look && pose === this.pose) return;
    this.look = look; this.pose = pose;
    const box = poseBox(look, pose), uv = this.mesh.geometry.attributes.uv as THREE.BufferAttribute;
    const u0 = box.x / sheet.width, u1 = (box.x + box.width) / sheet.width, top = 1 - box.y / sheet.height, bottom = 1 - (box.y + box.height) / sheet.height;
    uv.setXY(0, u0, top); uv.setXY(1, u1, top); uv.setXY(2, u0, bottom); uv.setXY(3, u1, bottom);
    uv.needsUpdate = true;
    const k = TALL / box.body;
    this.tall = box.height * k;
    this.mesh.scale.set(box.width * k, this.tall, 1);
  }
  /** Stands at a place, `y` off the ground, leaning by `lean` and as tall as `breath` of itself. The shadow stays on the ground. */
  at(x: number, y: number, z: number, lean = 0, breath = 1) {
    this.mesh.position.set(x, y, z); this.mesh.rotation.z = lean; this.mesh.scale.y = this.tall * breath;
    this.blob.position.set(x, 0.012, z); this.blob.scale.setScalar(1 - Math.min(0.4, y * 1.6));
  }
}

type Walker = {
  key: string; look: AtlasLook; figure: Figure | null; x: number; z: number; tx: number; tz: number; pose: Pose; later: { pose: Pose; at: number } | null;
  leaving: boolean; since: number; gone: boolean;
  /** Has waited past their patience; and when their cheer began, for the jump that goes with it. */
  late: boolean; cheered: number;
  /** A guest who has been served stays where they are until this time, while the cup comes across. */
  go: number;
  /** The face that rises over a served guest's head, and when it began; and whether they sip as they go. */
  mood: THREE.Sprite | null; moodAt: number; sips: boolean;
  /** A pest not yet bonked, one seeing stars, and when the hammer came down. */
  pest: boolean; dazed: boolean; bonked: number;
};
/** A resident behind the counter: where they stand now, where they are going, and since when they have been doing what they do. */
type Hand = { figure: Figure | null; worker: Worker; x: number; z: number; since: number; back: number; badge: THREE.Sprite | null; glyph: string };
/** How long a bonked guest lies flat before they stand up again, seeing stars. */
const SPLAT_MS = 900, HAMMER_MS = 420;
/** What rises over the head of a served guest, by the stars of what they were handed. */
const MOODS = ['😠', '😐', '🙂', '😍'] as const;
const MOOD_MS = 2200;

export class Crowd {
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private readonly outsiders: { figure: Figure; speed: number; start: number; z: number; look: AtlasLook }[] = [];
  private readonly blob = new THREE.CircleGeometry(0.42, 18).rotateX(-Math.PI / 2);
  private readonly shade = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.26, depthWrite: false });
  private material: THREE.MeshBasicMaterial | null = null;
  private sheet = { width: 1, height: 1 };
  private texture: THREE.Texture | null = null;
  private tint = new THREE.Color('#FFFFFF');
  private now = 0;

  /** Starts with no sheet: nobody shows until `ready` is given it. */
  ready(image: HTMLImageElement) {
    this.texture = new THREE.Texture(image); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4; this.texture.needsUpdate = true;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, alphaTest: 0.28, color: this.tint });
    this.sheet = { width: image.naturalWidth, height: image.naturalHeight };
    strangers.forEach((look, at) => {
      const figure = this.figure();
      this.outsiders.push({ figure, look, speed: (0.8 + hash(at, 91) * 0.5) * (at % 2 ? -1 : 1), start: hash(at, 92) * 60, z: -10.5 + (at % 2) * 0.9 });
      figure.show(look, 'stand', this.sheet);
    });
    for (const walker of this.walkers) this.attach(walker);
    for (const hand of this.hands) if (hand && !hand.figure) hand.figure = this.figure();
  }

  private figure() {
    const blob = new THREE.Mesh(this.blob, this.shade); blob.renderOrder = 1;
    const figure = new Figure(this.material!, blob);
    this.group.add(blob, figure.mesh);
    return figure;
  }

  private attach(walker: Walker) {
    if (walker.figure || !this.material) return;
    walker.figure = this.figure();
  }

  /** The mark over the head of a guest who has waited too long: drawn once, and shown over whoever it is. */
  private fume: THREE.Sprite | null = null;
  private readonly moods = new Map<string, THREE.SpriteMaterial>();
  private moodOf(stars: number) { return this.badge(MOODS[stars] ?? MOODS[0]); }
  /** A round white badge with `glyph` on it, as a sprite: a mood, a temper, stars, a nap. */
  private badge(glyph: string, ring = '#263F35') {
    let material = this.moods.get(glyph);
    if (!material) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = ring; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(64, 60, 50, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.font = '64px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, 64, 64);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
      this.moods.set(glyph, material);
    }
    const sprite = new THREE.Sprite(material); sprite.scale.setScalar(0.34); sprite.renderOrder = 3;
    this.group.add(sprite);
    return sprite;
  }
  private fumeOf() {
    if (this.fume) return this.fume;
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = '#E0572F'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    // Four corners bent in toward the middle, the way a comic draws a temper.
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const turn = Math.atan2(-sy, -sx); ctx.beginPath(); ctx.arc(48 + sx * 32, 48 + sy * 32, 22, turn - 0.75, turn + 0.75); ctx.stroke(); }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    this.fume = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    this.fume.scale.setScalar(0.3); this.fume.visible = false; this.group.add(this.fume);
    return this.fume;
  }

  /** The day's light on everyone. */
  light(color: string) { this.tint.set(color); if (this.material) this.material.color.copy(this.tint); }

  clear() {
    for (const walker of this.walkers) this.release(walker);
    this.walkers = [];
  }

  private release(walker: Walker) {
    const { figure } = walker;
    if (!figure) return;
    this.group.remove(figure.mesh, figure.blob); figure.mesh.geometry.dispose();
    walker.figure = null;
    if (walker.mood) { this.group.remove(walker.mood); walker.mood = null; }
  }

  line(queued: readonly Queued[]) {
    queued.forEach((guest, place) => {
      const at = places[place] ?? { x: ENTRY.x, z: ENTRY.z };
      const walker = this.walkers.find(other => other.key === guest.key && !other.leaving);
      if (walker) { walker.tx = at.x; walker.tz = at.z; walker.late = guest.late; walker.pest = guest.pest; walker.dazed = guest.dazed; return; }
      const made: Walker = { key: guest.key, look: guest.look, figure: null, x: ENTRY.x, z: ENTRY.z, tx: at.x, tz: at.z, pose: 'stand', later: null, leaving: false, since: this.now, gone: false, go: 0, late: guest.late, cheered: 0, mood: null, moodAt: 0, sips: false, pest: guest.pest, dazed: guest.dazed, bonked: 0 };
      this.attach(made);
      this.walkers.push(made);
    });
    // Anyone who was in the line and is not any more has given up, and goes off the way the served do.
    for (const walker of this.walkers) {
      if (walker.leaving || queued.some(guest => guest.key === walker.key)) continue;
      walker.leaving = true; walker.tx = EXIT.x; walker.tz = EXIT.z; walker.go = Math.max(walker.go, this.now);
    }
  }

  /** The front guest takes their cup, and their face changes as it reaches them. They stand there until they are out of the line, and no sooner than the cup is in their hand. */
  served(key: string, stars: number, now: number) {
    const walker = this.walkers.find(other => other.key === key && !other.leaving);
    if (!walker) return;
    walker.go = now + 700;
    walker.later = { pose: stars === 3 ? 'cheer' : stars === 0 ? 'hurt' : 'stand', at: now + 600 };
    // Their face says it over their head as the cup reaches them, and a cup they like they sip on the way.
    if (walker.mood) this.group.remove(walker.mood);
    walker.mood = this.moodOf(stars); walker.mood.visible = false; walker.moodAt = now + 600; walker.sips = stars >= 2;
  }

  /** The squeaky hammer comes down on the guest `key`: they go flat for a moment, then stand up seeing stars. */
  bonk(key: string, now: number) {
    const walker = this.walkers.find(other => other.key === key);
    if (!walker) return;
    walker.bonked = now; walker.pose = 'splat'; walker.later = { pose: 'stand', at: now + SPLAT_MS };
  }

  /** The residents behind the counter, beans first. */
  crew(workers: readonly Worker[], now: number) {
    workers.forEach((worker, at) => {
      const spot = CREW_SPOTS[at];
      if (!spot) return;
      let hand = this.hands[at];
      if (!hand) { hand = this.hands[at] = { figure: null, worker, x: spot.x, z: spot.z, since: now, back: 0, badge: null, glyph: '' }; if (this.material) hand.figure = this.figure(); }
      if (hand.worker.doing === 'fetching' && worker.doing === 'ready') hand.back = now;
      if (hand.worker.doing !== worker.doing) hand.since = now;
      hand.worker = worker;
    });
  }
  private readonly hands: Hand[] = [];
  private hammer: THREE.Sprite | null = null;

  private spot(walker: Walker | undefined, height: number, out: THREE.Vector3) {
    if (!walker || !walker.figure || walker.x < HIDDEN) return false;
    out.set(walker.x, height, walker.z);
    return true;
  }
  /** The head of the guest at the window, once they have stepped up to it. */
  front(out: THREE.Vector3) {
    const walker = this.walkers.find(other => !other.leaving);
    return !!walker && Math.abs(walker.x - places[0].x) < 0.05 && Math.abs(walker.z - places[0].z) < 0.05 && this.spot(walker, TALL + 0.12, out);
  }
  /** The head of the guest who is leaving. */
  leaver(out: THREE.Vector3) { return this.spot(this.walkers.find(other => other.leaving), TALL + 0.12, out); }
  /** Where the cup of the guest `key` is held, if they are still in sight. */
  hand(key: string, out: THREE.Vector3) {
    const walker = this.walkers.find(other => other.key === key && other.leaving) ?? this.walkers.find(other => other.key === key);
    if (!walker || walker.x > 3.3) return false;
    // A guest who liked it lifts the cup to sip now and then as they walk off.
    const sip = walker.leaving && walker.sips && !this.calm && this.now > walker.go + 400 ? Math.max(0, Math.sin((this.now - walker.go) / 520)) ** 4 : 0;
    out.set(walker.x + 0.3 - sip * 0.12, 1.04 + sip * 0.42 + (walker.figure ? walker.figure.mesh.position.y : 0), walker.z + 0.3);
    return true;
  }

  private calm = false;
  update(now: number, dt: number, calm: boolean) {
    this.now = now; this.calm = calm;
    const step = Math.min(dt, 100) / 1000;
    // The next guest does not step into the window while the last one is still in front of it.
    const blocked = this.walkers.some(walker => walker.leaving && walker.x < places[0].x + 0.8);
    let fumed = false;
    for (const walker of this.walkers) {
      const hold = !walker.leaving && blocked && walker.tx === places[0].x, tx = hold ? places[1].x : walker.tx, tz = hold ? places[1].z : walker.tz;
      const speed = (walker.leaving ? now >= walker.go ? LEAVING : 0 : SPEED) * step, gap = Math.hypot(tx - walker.x, tz - walker.z);
      if (gap <= speed) { walker.x = tx; walker.z = tz; } else { walker.x += (tx - walker.x) / gap * speed; walker.z += (tz - walker.z) / gap * speed; }
      if (walker.leaving && walker.x >= EXIT.x - 0.01) walker.gone = true;
      if (walker.later && now >= walker.later.at) { walker.pose = walker.later.pose; walker.later = null; if (walker.pose === 'cheer') walker.cheered = now; }
      const { figure } = walker;
      if (!figure) continue;
      figure.show(walker.look, walker.pose, this.sheet);
      const moving = gap > 0.02 && speed > 0, phase = walker.since % 1000, waiting = !moving && !walker.leaving, fuming = waiting && walker.late;
      let hop = 0, lean = 0, breath = 1, aside = 0;
      if (!calm) {
        if (moving) { hop = Math.abs(Math.sin(now / 95 + phase)) * 0.05; lean = Math.sin(now / 95 + phase) * 0.035; }
        else if (now - walker.cheered < 720 && walker.cheered) hop = Math.abs(Math.sin((now - walker.cheered) / 720 * Math.PI * 2)) * 0.2;
        else if (fuming) { hop = Math.max(0, Math.sin(now / 150)) ** 6 * 0.07; lean = Math.sin(now / 70) * 0.03; }
        else if (waiting) {
          // Everyone breathes; those behind the front lean out now and then to see how the line is doing, each in their own time.
          breath = 1 + Math.sin(now / 620 + phase) * 0.012;
          const turn = ((now + phase * 7) % 5200) / 5200, peek = walker.tx === places[0].x ? 0 : Math.max(0, Math.sin(Math.min(1, turn * 4) * Math.PI));
          lean = Math.sin(now / 900 + phase) * 0.012 - peek * 0.09; aside = peek * 0.14;
        }
      }
      figure.at(walker.x + aside, hop, walker.z, lean, breath);
      figure.mesh.visible = figure.blob.visible = walker.x > HIDDEN;
      if (walker.mood) {
        const k = (now - walker.moodAt) / MOOD_MS;
        walker.mood.visible = k >= 0 && k < 1 && walker.x > HIDDEN;
        if (walker.mood.visible) {
          const rise = calm ? 0 : Math.min(1, k * 3);
          walker.mood.position.set(walker.x + aside - 0.42, TALL - 0.3 + rise * 0.2, walker.z + 0.05);
          walker.mood.scale.setScalar(0.34 * (calm ? 1 : Math.min(1, k * 8) * (1 + 0.15 * Math.sin(k * 20))));
          walker.mood.material.opacity = k > 0.75 ? (1 - k) / 0.25 : 1;
        }
      }
      this.temper(walker, now, calm, aside);
      if (fuming && !calm) { fumed = true; const fume = this.fumeOf(); fume.position.set(walker.x + 0.3, TALL + 0.12 + Math.sin(now / 110) * 0.02, walker.z + 0.02); fume.scale.setScalar(0.26 + Math.sin(now / 110) * 0.04); }
    }
    if (this.fume) this.fume.visible = fumed;
    this.swing(now, calm);
    this.work(now, step, calm);
    if (this.walkers.some(walker => walker.gone)) {
      for (const walker of this.walkers) if (walker.gone) this.release(walker);
      this.walkers = this.walkers.filter(walker => !walker.gone);
    }
    // Strangers go by on the far pavement, at their own pace. Nothing crosses for a visitor who asked for calm.
    for (const other of this.outsiders) {
      const x = ((other.start + now / 1000 * other.speed) % 64 + 64) % 64 - 32;
      other.figure.show(other.look, 'stand', this.sheet);
      other.figure.at(x, calm ? 0 : Math.abs(Math.sin(now / 260 + other.start)) * 0.04, other.z);
      other.figure.mesh.visible = other.figure.blob.visible = !calm;
    }
  }

  /** The mark over a pest who has not been bonked, and the stars over one who has. */
  private temper(walker: Walker, now: number, calm: boolean, aside: number) {
    const glyph = walker.leaving ? '' : walker.pest ? '💢' : walker.dazed && now >= walker.bonked + SPLAT_MS * 0.6 ? '💫' : '';
    const badge = (walker as Walker & { badge?: THREE.Sprite }).badge;
    if (!glyph) { if (badge) badge.visible = false; return; }
    let sprite = badge;
    if (!sprite || (sprite.userData.glyph as string) !== glyph) {
      if (sprite) this.group.remove(sprite);
      sprite = this.badge(glyph, glyph === '💢' ? '#E0572F' : '#7A5CC8'); sprite.userData.glyph = glyph;
      (walker as Walker & { badge?: THREE.Sprite }).badge = sprite;
    }
    sprite.visible = walker.x > HIDDEN && !!walker.figure;
    const bob = calm ? 0 : Math.sin(now / (glyph === '💢' ? 120 : 260)) * 0.03;
    sprite.position.set(walker.x + aside + 0.34, TALL + 0.05 + bob, walker.z + 0.04);
    sprite.scale.setScalar(0.3 * (glyph === '💫' && !calm ? 1 + Math.sin(now / 180) * 0.08 : 1));
  }

  /** The hammer over the head of the guest who was just bonked: up, down, gone. */
  private swing(now: number, calm: boolean) {
    const walker = this.walkers.find(other => other.bonked && now - other.bonked < HAMMER_MS);
    if (!walker) { if (this.hammer) this.hammer.visible = false; return; }
    if (!this.hammer) { const own = this.badge('🔨', '#FFC83D'); this.group.remove(own); this.hammer = new THREE.Sprite(own.material.clone()); this.hammer.renderOrder = 4; this.group.add(this.hammer); }
    const k = (now - walker.bonked) / HAMMER_MS, down = calm ? 1 : Math.min(1, k * 2.4);
    this.hammer.visible = true;
    this.hammer.position.set(walker.x + 0.45 - down * 0.3, TALL + 0.55 - down * 0.4, walker.z + 0.1);
    this.hammer.material.rotation = 0.9 - down * 1.6;
    this.hammer.scale.setScalar(0.46);
  }

  /** The residents behind the counter: standing by, off through the back door to fetch more, or nodding off. */
  private work(now: number, step: number, calm: boolean) {
    this.hands.forEach((hand, at) => {
      const { figure } = hand, spot = CREW_SPOTS[at], door = CREW_DOOR[at];
      if (!figure || !spot || !door) return;
      const { doing, look } = hand.worker, away = doing === 'fetching' && now - hand.since > 400;
      const tx = away ? door.x : spot.x, tz = away ? door.z : spot.z, gap = Math.hypot(tx - hand.x, tz - hand.z), pace = 1.6 * step;
      if (gap <= pace || calm) { hand.x = tx; hand.z = tz; } else { hand.x += (tx - hand.x) / gap * pace; hand.z += (tz - hand.z) / gap * pace; }
      const moving = gap > 0.02 && !calm, gone = away && !moving;
      const pose: Pose = doing === 'fetching' ? 'help' : doing !== 'napping' && now - hand.back < 900 ? 'cheer' : 'stand';
      figure.show(look, pose, this.sheet);
      let hop = 0, lean = 0, breath = 1;
      if (!calm) {
        if (moving) hop = Math.abs(Math.sin(now / 95 + at)) * 0.05;
        else if (doing === 'napping') { lean = 0.2 + Math.sin(now / 900) * 0.04; breath = 1 + Math.sin(now / 700) * 0.02; }
        else if (now - hand.back < 900) hop = Math.abs(Math.sin((now - hand.back) / 900 * Math.PI * 2)) * 0.2;
        else breath = 1 + Math.sin(now / 640 + at * 2) * 0.012;
      } else if (doing === 'napping') lean = 0.2;
      figure.at(hand.x, hop, hand.z, at ? -lean : lean, breath);
      // They face the barista, who stands at the counter.
      figure.mesh.rotation.y = Math.atan2(0 - hand.x, 0.75 - hand.z);
      figure.mesh.visible = figure.blob.visible = !gone;
      const glyph = doing === 'napping' ? '💤' : '';
      if (glyph !== hand.glyph) { if (hand.badge) this.group.remove(hand.badge); hand.badge = glyph ? this.badge(glyph, '#5BA7E0') : null; hand.glyph = glyph; }
      if (hand.badge) {
        hand.badge.visible = !gone;
        hand.badge.position.set(hand.x - Math.sign(hand.x) * 0.3, TALL + 0.02 + (calm ? 0 : Math.sin(now / 500) * 0.05), hand.z - 0.15);
        hand.badge.scale.setScalar(0.3);
      }
    });
  }

  dispose() {
    this.clear();
    for (const hand of this.hands) hand?.figure?.mesh.geometry.dispose();
    if (this.hammer) { this.hammer.material.dispose(); }
    for (const other of this.outsiders) other.figure.mesh.geometry.dispose();
    if (this.fume) { this.fume.material.map?.dispose(); this.fume.material.dispose(); }
    for (const material of this.moods.values()) { material.map?.dispose(); material.dispose(); }
    this.blob.dispose(); this.shade.dispose(); this.material?.dispose(); this.texture?.dispose();
  }
}
