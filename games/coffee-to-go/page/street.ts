// The window diorama: the street seen from the pavement, with the takeaway shop in front of it. It paints everything on
// one canvas from what the page tells it, and keeps only what makes it pretty: where each guest is walking, which clip
// the barista is in, the cup on its way across the counter.
import { CREAM, hash, INK, PINK, round, UNIT, drawStamp, type Stamp } from '../../barista-blast/page/art.ts';
import { cloudArt, farShape, paintBody, rowArt, scenes, type Scene } from '../../barista-blast/page/scenes.ts';
import type { Weather } from '../days.ts';
import type { Cup } from '../rules.ts';
import { drawCup, CUP_BOX } from './cup.ts';
import { drawBarista, drawGuest, clipMs, type BaristaAction, type Look, type Pose } from './sprites.ts';

const BEAN = '#8A5A3C', ESPRESSO = '#3B2418', GOLD = '#FFC83D';
/** The picture is composed in these units and fitted to the canvas, anchored at the bottom and centred; the street carries on to either side. */
const W = 390, H = 330, GROUND = 262;
const SHOP = { x: 96, right: 388, top: 12 };
const OPENING = { x: 198, y: 84, w: 172, h: 90 };
const BARISTA = { x: 284, feet: 198, tall: 112 };
const COUNTER = OPENING.y + OPENING.h;

const rain: Scene = {
  ...scenes[0], sky: ['#8695A8', '#A4B0BD', '#C3CBD2', '#DDE1E3'], glow: '#E9EEF2', body: 'none', cloud: '#B8C1CA',
  far: { color: '#8E9AA8', alpha: 0.65, shape: 'roofs' },
  walls: ['#D8CFC2', '#BFCBC9', '#DDD2BC', '#CDBFC9', '#D6C9A6'], window: '#FFE9A8',
  walk: '#BDB4AA', walkEdge: '#968C82', road: '#4D505C', lane: '#CFCFC8',
};
/** The two sunsets of BARISTA BLAST!!, borrowed for the evening: its sky and sun, its warm walls, its pavement and road. */
const dusk: Scene = {
  ...scenes[0], sky: scenes[1].sky, glow: scenes[1].glow, body: 'sun', bodyAt: scenes[1].bodyAt, cloud: scenes[1].cloud,
  far: { color: '#A8563A', alpha: 0.6, shape: 'roofs' },
  walls: scenes[1].walls, trim: scenes[1].trim, window: scenes[1].window, walk: scenes[1].walk, walkEdge: scenes[1].walkEdge, road: scenes[1].road, lane: scenes[1].lane,
};
const places: Record<Weather, Scene> = { sunny: scenes[0], rain, dusk };

/** Where a guest stands by their place in the line, and how big they are there: the near ones are bigger. */
const slots = [{ x: 150, feet: 298, tall: 118 }, { x: 72, feet: 290, tall: 104 }, { x: -2, feet: 284, tall: 90 }] as const;
const OFFSTAGE = -80;
const WALK_SPEED = 130;

type Walker = { key: string; look: Look; x: number; target: number; pose: Pose; thanks: string; leaving: boolean; gone: boolean; since: number };
/** The guest at the front of the line, as far as the picture needs. `ratio` is the patience left: 1 when they arrive, 0 when it has run out. */
export type Front = { key: string; says: string; ratio: number; here: boolean };
export type Queued = { key: string; look: Look; thanks: string };
export type Verdict = { key: string; stars: 0 | 1 | 2 | 3 };

function font() { return getComputedStyle(document.documentElement).getPropertyValue('--house-font').trim() || 'system-ui, sans-serif'; }

/** Breaks text into lines no wider than `max`: at spaces, and between characters of a language that has none. */
export function wrap(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, max: number): string[] {
  const wide = /[\u3000-\u9fff\uff00-\uffef]/, tokens: string[] = [];
  for (const char of text) {
    const last = tokens.length - 1;
    if (wide.test(char)) {
      // A closing mark never begins a line: it stays with the character before it.
      if ('，。、！？；：）」』”’…'.includes(char) && last >= 0) tokens[last] += char; else tokens.push(char);
    } else if (/\s/.test(char)) tokens.push(' ');
    else if (last >= 0 && tokens[last] !== ' ' && !wide.test(tokens[last].slice(-1))) tokens[last] += char;
    else tokens.push(char);
  }
  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    if (line && ctx.measureText(line + token).width > max) { lines.push(line.trimEnd()); line = token === ' ' ? '' : token; } else line += token;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

export class Street {
  private readonly ctx: CanvasRenderingContext2D | null;
  private width = 1; private height = 1; private ratio = 1; private fit = 1; private ox = 0; private oy = 0;
  private weather: Weather = 'sunny';
  private walkers: Walker[] = [];
  private front: Front | null = null;
  private baristaAction: BaristaAction = 'idle'; private baristaSince = 0;
  /** The cup on its way from the barista's hand to the guest's, and the guest it goes to. */
  private handed: { cup: Cup; key: string; since: number } | null = null;
  private stamps = new Map<string, Stamp>(); private res = 0;
  private clouds = new Map<Weather, HTMLCanvasElement[]>();
  /** Set by the page from the user's choice of calm: no rain streaks falling, no hopping, no flicker. */
  calm = false;

  constructor(private readonly canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d'); }

  resize() {
    const box = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, box.width); this.height = Math.max(1, box.height);
    this.canvas.width = Math.round(this.width * this.ratio); this.canvas.height = Math.round(this.height * this.ratio);
    this.fit = Math.min(this.width / W, this.height / H);
    this.ox = (this.width - W * this.fit) / 2; this.oy = this.height - H * this.fit;
  }

  setWeather(weather: Weather) { this.weather = weather; this.stamps.clear(); }

  /** Starts a new day: nobody is in the street. */
  clear() { this.walkers = []; this.front = null; this.handed = null; this.baristaAction = 'idle'; }

  /** Tells the street who is in the line, front first. Newcomers walk in from the left; the ones already here step along. */
  line(queued: readonly Queued[], front: Front | null, now: number) {
    this.front = front;
    queued.forEach((guest, place) => {
      const target = place < slots.length ? slots[place].x : OFFSTAGE;
      const walker = this.walkers.find(other => other.key === guest.key && !other.leaving);
      if (walker) walker.target = target;
      else this.walkers.push({ key: guest.key, look: guest.look, x: OFFSTAGE, target, pose: 'stand', thanks: guest.thanks, leaving: false, gone: false, since: now });
    });
  }

  /** The front guest took their cup: it crosses the counter, and they head off along the pavement with the face their stars earned. */
  served(verdict: Verdict, cup: Cup, now: number) {
    const walker = this.walkers.find(other => other.key === verdict.key && !other.leaving);
    this.act('serve', now);
    this.handed = { cup, key: verdict.key, since: now };
    if (!walker) return;
    walker.leaving = true; walker.target = W + 120; walker.since = now;
    walker.pose = verdict.stars === 3 ? 'cheer' : verdict.stars === 0 ? 'hurt' : 'stand';
    if (verdict.stars < 3) walker.thanks = '';
  }

  /** Starts one of the barista's clips. Asking for the one she is already in leaves it running, except when it has finished. */
  act(action: BaristaAction, now: number) {
    if (action === this.baristaAction && (action === 'idle' || now - this.baristaSince < clipMs(action))) return;
    this.baristaAction = action; this.baristaSince = now;
  }
  barista() { return this.baristaAction; }
  /** How long the current clip has run. */
  clipAge(now: number) { return now - this.baristaSince; }

  draw(now: number, dt: number) {
    const { ctx } = this;
    if (!ctx) return;
    const scene = places[this.weather];
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.translate(this.ox, this.oy); ctx.scale(this.fit, this.fit);
    const area = { left: -this.ox / this.fit, right: (this.width - this.ox) / this.fit, top: -this.oy / this.fit };
    this.sky(ctx, scene, area, now);
    this.skyline(ctx, scene, area);
    this.neighbours(ctx, scene, area);
    this.shop(ctx, scene, now);
    this.pavement(ctx, scene, area, now);
    this.crowd(ctx, now, dt);
    this.weatherOver(ctx, area, now);
    ctx.restore();
  }

  private sky(ctx: CanvasRenderingContext2D, scene: Scene, area: { left: number; right: number; top: number }, now: number) {
    const wash = ctx.createLinearGradient(0, area.top, 0, GROUND);
    scene.sky.forEach((color, at) => wash.addColorStop(at / (scene.sky.length - 1), color));
    ctx.fillStyle = wash; ctx.fillRect(area.left - 2, area.top - 2, area.right - area.left + 4, GROUND - area.top + 4);
    if (scene.body !== 'none') {
      const x = 62, y = scene.body === 'sun' && this.weather === 'dusk' ? 150 : 58;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 120);
      glow.addColorStop(0, scene.glow); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.75; ctx.fillStyle = glow; ctx.fillRect(x - 120, y - 120, 240, 240); ctx.globalAlpha = 1;
      paintBody(ctx, scene, x, y, this.weather === 'dusk' ? 30 : 22);
    }
    let art = this.clouds.get(this.weather);
    if (!art) { art = cloudArt(scene); this.clouds.set(this.weather, art); }
    const span = area.right - area.left + 260, count = this.weather === 'rain' ? 6 : 4;
    for (let cloud = 0; cloud < count; cloud++) {
      const image = art[cloud % art.length], k = 0.42 + hash(cloud, 41) * 0.3, drift = this.calm ? 0 : now * 0.006 * (0.5 + hash(cloud, 42));
      const x = (hash(cloud, 43) * span + drift) % span - 200 + area.left, y = area.top + 6 + hash(cloud, 44) * 80;
      ctx.globalAlpha = this.weather === 'rain' ? 0.95 : 0.7; ctx.drawImage(image, x, y, image.width * k, image.height * k);
    }
    ctx.globalAlpha = 1;
  }

  private skyline(ctx: CanvasRenderingContext2D, scene: Scene, area: { left: number; right: number }) {
    ctx.save(); ctx.globalAlpha = scene.far.alpha; ctx.fillStyle = scene.far.color; ctx.beginPath();
    for (let at = Math.floor(area.left / 62) - 1; at * 62 < area.right; at++) farShape(ctx, scene.far.shape, at + 40, at * 62, GROUND - 6, 46);
    ctx.fill(); ctx.restore();
  }

  /** The shops either side, from BARISTA BLAST!!'s own street. */
  private neighbours(ctx: CanvasRenderingContext2D, scene: Scene, area: { left: number; right: number }) {
    const s = 38, slot = 112, res = Math.max(0.5, Math.round(s * this.fit * this.ratio / UNIT * 4) / 4);
    if (res !== this.res) { this.stamps.clear(); this.res = res; }
    const draw = (slotAt: number, x: number) => {
      const kind = Math.floor(hash(slotAt + 7, 61) * scene.row.length), key = `${this.weather}/${kind}`;
      let art = this.stamps.get(key);
      if (!art) { art = rowArt(scene, kind, res); this.stamps.set(key, art); }
      drawStamp(ctx, art, x, GROUND, s);
    };
    for (let at = 0, x = SHOP.x + 12 - slot; x + slot > area.left; at++, x -= slot) draw(at, x);
    for (let at = 0, x = SHOP.right + 8; x < area.right; at++, x += slot) draw(at + 20, x);
  }

  /** The takeaway shop: sign, awning, the room behind the window, the counter. The barista stands in the room. */
  private shop(ctx: CanvasRenderingContext2D, scene: Scene, now: number) {
    const lit = this.weather !== 'sunny', width = SHOP.right - SHOP.x;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // The front of the building, and the cornice on top of it.
    round(ctx, SHOP.x, SHOP.top, width, GROUND - SHOP.top, 6); ctx.fillStyle = scene.walls[2]; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = scene.trim; ctx.fillRect(SHOP.x - 5, SHOP.top - 4, width + 10, 12); ctx.strokeRect(SHOP.x - 5, SHOP.top - 4, width + 10, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.10)'; ctx.fillRect(SHOP.x + 1.5, GROUND - 30, width - 3, 28);

    // A small window with a plant, and the chalkboard, on the wall to the left of the opening.
    round(ctx, 108, 34, 68, 52, 5); ctx.fillStyle = scene.window; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4F9D69'; for (const [x, y, r] of [[128, 78, 9], [140, 72, 11], [152, 78, 9]] as const) { ctx.beginPath(); ctx.arc(x, y, r, Math.PI, 0); ctx.fill(); }
    ctx.fillStyle = BEAN; ctx.fillRect(122, 78, 38, 8);
    round(ctx, 112, 100, 60, 58, 5); ctx.fillStyle = '#2E3F38'; ctx.fill(); ctx.strokeStyle = BEAN; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,248,231,0.75)'; ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      const y = 114 + row * 16;
      ctx.beginPath(); ctx.arc(124, y, 4.5, 0, Math.PI * 2); ctx.moveTo(135, y); ctx.lineTo(158, y); ctx.stroke();
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 3;

    // The sign.
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    for (const x of [222, 354]) { ctx.beginPath(); ctx.moveTo(x, SHOP.top + 8); ctx.lineTo(x, 22); ctx.stroke(); }
    round(ctx, 206, 22, 164, 32, 8); ctx.fillStyle = ESPRESSO; ctx.fill(); ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = CREAM; ctx.font = `800 15px ${font()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('COFFEE TO GO', 288, 39);
    for (const x of [220, 356]) drawCup(ctx, { drink: 'americano', temp: 'hot', sweet: 0, ice: 0, fill: 70, lid: true, sleeve: false, sticker: null }, x - 8, 26, 0.1, {});

    // The room behind the window: lit, with a shelf of cups and the machine.
    ctx.save(); ctx.beginPath(); ctx.rect(OPENING.x, OPENING.y, OPENING.w, OPENING.h); ctx.clip();
    const room = ctx.createLinearGradient(0, OPENING.y, 0, COUNTER);
    room.addColorStop(0, lit ? '#8A5B3C' : '#7A5036'); room.addColorStop(1, lit ? '#C98F58' : '#9C6A45');
    ctx.fillStyle = room; ctx.fillRect(OPENING.x, OPENING.y, OPENING.w, OPENING.h);
    ctx.fillStyle = 'rgba(255,224,160,0.35)'; ctx.beginPath(); ctx.ellipse(OPENING.x + OPENING.w / 2, OPENING.y + 6, 80, 40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = BEAN; ctx.fillRect(OPENING.x, OPENING.y + 34, 92, 6);
    ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    for (let cup = 0; cup < 7; cup++) { ctx.beginPath(); ctx.roundRect(OPENING.x + 6 + cup * 12.5, OPENING.y + 22, 9, 12, 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#2E3F38'; ctx.beginPath(); ctx.roundRect(OPENING.x + 128, OPENING.y + 28, 38, 62, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#C9D3D8'; ctx.beginPath(); ctx.roundRect(OPENING.x + 134, OPENING.y + 36, 26, 12, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PINK; ctx.beginPath(); ctx.arc(OPENING.x + 140, OPENING.y + 60, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(OPENING.x + 152, OPENING.y + 60, 3.5, 0, Math.PI * 2); ctx.fill();
    drawBarista(ctx, this.baristaAction, now - this.baristaSince, this.calm, BARISTA.x, BARISTA.feet, BARISTA.tall);
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.strokeRect(OPENING.x, OPENING.y, OPENING.w, OPENING.h);

    // The counter in front of her, with a wooden top the cups cross.
    ctx.fillStyle = BEAN; ctx.fillRect(OPENING.x - 8, COUNTER + 6, OPENING.w + 16, 28); ctx.strokeRect(OPENING.x - 8, COUNTER + 6, OPENING.w + 16, 28);
    ctx.fillStyle = ESPRESSO; ctx.fillRect(OPENING.x - 8, COUNTER + 22, OPENING.w + 16, 12);
    ctx.fillStyle = '#D9A877'; ctx.fillRect(OPENING.x - 12, COUNTER - 2, OPENING.w + 24, 10); ctx.strokeRect(OPENING.x - 12, COUNTER - 2, OPENING.w + 24, 10);

    // The awning, scalloped, with lights along its edge once the sun has gone.
    const stripes = 9, stripe = (OPENING.w + 20) / stripes;
    for (let at = 0; at < stripes; at++) {
      const x = OPENING.x - 10 + at * stripe;
      ctx.beginPath(); ctx.moveTo(x, 58); ctx.lineTo(x + stripe, 58); ctx.lineTo(x + stripe, 76); ctx.arc(x + stripe / 2, 76, stripe / 2, 0, Math.PI); ctx.closePath();
      ctx.fillStyle = at % 2 ? CREAM : PINK; ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke();
    }
    if (lit) for (let at = 0; at < stripes; at++) { ctx.fillStyle = this.calm || Math.floor(now / 500 + at) % 3 ? '#FFE7A0' : '#FFD86B'; ctx.beginPath(); ctx.arc(OPENING.x - 10 + (at + 0.5) * stripe, 83, 2.6, 0, Math.PI * 2); ctx.fill(); }
  }

  private pavement(ctx: CanvasRenderingContext2D, scene: Scene, area: { left: number; right: number }, now: number) {
    const left = area.left - 2, width = area.right - area.left + 4, bottom = H + 400;
    ctx.fillStyle = scene.walk; ctx.fillRect(left, GROUND, width, 46);
    ctx.fillStyle = scene.walkEdge; ctx.fillRect(left, GROUND, width, 3); ctx.fillRect(left, GROUND + 46, width, 6);
    ctx.fillStyle = 'rgba(38,63,53,0.1)';
    for (let x = Math.floor(left / 58) * 58; x < area.right; x += 58) ctx.fillRect(x, GROUND + 3, 2, 43);
    ctx.fillStyle = scene.road; ctx.fillRect(left, GROUND + 52, width, bottom);
    ctx.fillStyle = scene.lane; ctx.globalAlpha = 0.9;
    for (let x = Math.floor(left / 70) * 70; x < area.right; x += 70) ctx.fillRect(x, GROUND + 78, 38, 5);
    ctx.globalAlpha = 1;
    if (this.weather === 'rain') {
      ctx.fillStyle = 'rgba(214,226,238,0.55)';
      for (const [x, y, w] of [[40, GROUND + 28, 34], [196, GROUND + 36, 40], [300, GROUND + 24, 30], [-40, GROUND + 34, 30]] as const) {
        ctx.beginPath(); ctx.ellipse(x, y, w, 4, 0, 0, Math.PI * 2); ctx.fill();
        if (!this.calm) { const ring = (now / 900 + x) % 1; ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - ring)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(x, y, w * ring, 4 * ring, 0, 0, Math.PI * 2); ctx.stroke(); }
      }
    }
    if (this.weather === 'dusk') {
      const glow = ctx.createRadialGradient(284, GROUND + 6, 0, 284, GROUND + 6, 150);
      glow.addColorStop(0, 'rgba(255,214,140,0.45)'); glow.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = glow; ctx.fillRect(130, GROUND, 300, 56);
    }
  }

  /** Everyone on the pavement: the guests who are leaving, then the line from the back to the front, then the cup and the words. */
  private crowd(ctx: CanvasRenderingContext2D, now: number, dt: number) {
    const pace = WALK_SPEED * Math.min(dt, 100) / 1000;
    for (const walker of this.walkers) {
      const gap = walker.target - walker.x;
      walker.x += Math.abs(gap) <= pace ? gap : Math.sign(gap) * pace;
      if (walker.leaving && walker.x >= W + 100) walker.gone = true;
    }
    this.walkers = this.walkers.filter(walker => !walker.gone);
    const slotOf = (walker: Walker) => { const index = slots.findIndex(slot => slot.x === walker.target); return walker.leaving ? slots[0] : slots[index < 0 ? 2 : index]; };
    const hop = (walker: Walker) => this.calm || Math.abs(walker.target - walker.x) < 1 ? 0 : Math.abs(Math.sin(now / 95 + walker.since)) * 7;
    const stand = (walker: Walker) => {
      const slot = slotOf(walker), up = hop(walker);
      ctx.fillStyle = 'rgba(38,63,53,0.18)'; ctx.beginPath(); ctx.ellipse(walker.x, slot.feet, slot.tall * 0.3, 5, 0, 0, Math.PI * 2); ctx.fill();
      drawGuest(ctx, walker.look, walker.pose, walker.x, slot.feet - up, slot.tall);
    };
    const leavers = this.walkers.filter(walker => walker.leaving), waiting = this.walkers.filter(walker => !walker.leaving);
    for (const walker of leavers) stand(walker);
    for (const walker of [...waiting].reverse()) stand(walker);

    // The cup crosses the counter, and then goes with the guest it was for.
    const handed = this.handed, age = handed ? now - handed.since : 0;
    if (handed && age >= 500) {
      const walker = this.walkers.find(other => other.key === handed.key), scale = 0.2;
      let at: { x: number; y: number } | null = null;
      if (age < 1100) {
        const k = (age - 500) / 600, ease = k * k * (3 - 2 * k), from = { x: BARISTA.x - 30, y: COUNTER - 44 }, to = { x: slots[0].x + 34, y: COUNTER - 18 };
        at = { x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease - Math.sin(k * Math.PI) * 14 };
      } else if (walker) at = { x: walker.x + 34, y: slots[0].feet - slots[0].tall * 0.52 - hop(walker) };
      else this.handed = null;
      if (at) drawCup(ctx, handed.cup, at.x - CUP_BOX.width * scale / 2, at.y - CUP_BOX.height * scale / 2, scale);
    }

    const front = this.front, there = front && waiting.find(other => other.key === front.key);
    if (front?.here && there && Math.abs(there.x - slots[0].x) < 3) this.bubble(ctx, front.says, slots[0].x, slots[0].feet - slots[0].tall - 4, front.ratio, now);
    for (const leaver of leavers) if (leaver.thanks && leaver.x < W + 20) this.bubble(ctx, leaver.thanks, leaver.x, slots[0].feet - slots[0].tall - 4, null, now, 150);
  }

  /** A speech bubble over a head at (x, y), with the patience ring on its corner when there is patience left to show. */
  private bubble(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ratio: number | null, now: number, wide = 176) {
    ctx.font = `700 13px ${font()}`; ctx.textBaseline = 'alphabetic';
    const lines = wrap(ctx, text, wide - 20), tall = lines.length * 16 + 14;
    const left = Math.min(Math.max(x - wide / 2, 6 - this.ox / this.fit), W + this.ox / this.fit - wide - 6), top = y - tall - 12;
    ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    round(ctx, left, top, wide, tall, 12); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 7, top + tall - 1); ctx.lineTo(x, top + tall + 10); ctx.lineTo(x + 7, top + tall - 1); ctx.fillStyle = CREAM; ctx.fill(); ctx.stroke();
    ctx.fillStyle = CREAM; ctx.fillRect(x - 6, top + tall - 3, 12, 4);
    ctx.fillStyle = INK; ctx.textAlign = 'left';
    lines.forEach((line, row) => ctx.fillText(line, left + 10, top + 19 + row * 16));
    if (ratio === null) return;
    const cx = left + wide - 2, cy = top + 2, late = ratio <= 0;
    const tone = late ? '#E0572F' : ratio > 0.5 ? '#2FA36B' : ratio > 0.25 ? GOLD : '#E0572F';
    const pulse = late && !this.calm ? 1 + Math.sin(now / 120) * 0.12 : 1;
    ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(cx, cy, 13 * pulse, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = tone; ctx.lineWidth = 5; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(cx, cy, 7.5 * pulse, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, late ? 1 : ratio)); ctx.stroke();
    ctx.lineCap = 'round';
  }

  private weatherOver(ctx: CanvasRenderingContext2D, area: { left: number; right: number; top: number }, now: number) {
    if (this.weather === 'rain') {
      const span = area.right - area.left, tall = H - area.top + 20;
      ctx.strokeStyle = 'rgba(232,240,247,0.55)'; ctx.lineWidth = 1.3; ctx.beginPath();
      for (let drop = 0; drop < 110; drop++) {
        const fall = this.calm ? 0 : now * (0.28 + hash(drop, 3) * 0.2), x = area.left + hash(drop, 1) * span, y = area.top + (hash(drop, 2) * tall + fall) % tall;
        ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 11);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(70,86,104,0.12)'; ctx.fillRect(area.left, area.top, span, H - area.top + 40);
    } else if (this.weather === 'dusk') {
      ctx.fillStyle = 'rgba(120,50,70,0.10)'; ctx.fillRect(area.left, area.top, area.right - area.left, H - area.top + 40);
    }
  }
}
