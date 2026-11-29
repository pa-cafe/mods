// Draws a cup as it stands on the bench: the liquid in its layers, the ice, the printed fill lines, and then the lid,
// the sleeve and the sticker as they go on. The same painter draws the small cup that is handed out of the window.
import { CREAM, INK, PINK } from '../../barista-blast/page/art.ts';
import { drinks } from '../drinks.ts';
import { spilled, togoTuning as T, type Cup } from '../rules.ts';
import type { Sticker } from '../types.ts';

/** The painter's box, in its own units. A cup is drawn into it and the whole box is scaled to fit. */
export const CUP_BOX = { width: 140, height: 150 } as const;
const CENTER = 58, RIM = 34, BOTTOM = 138, TOP_HALF = 34, BOTTOM_HALF = 24;
const GOLD = '#FFC83D', CARDBOARD = '#B07A4C', ICE = 'rgba(214,242,255,0.82)';
/** Ice cubes, from the bottom of the cup: across, up, and a turn. The first ones sit lowest, so light ice is the lowest three. */
const cubes = [[-12, 14, 0.2], [11, 12, -0.3], [-2, 33, 0.5], [-14, 47, -0.2], [13, 45, 0.35]] as const;
const cubesFor = (ice: number) => [0, 3, 5][ice];

const left = (y: number) => CENTER - TOP_HALF + (y - RIM) * (TOP_HALF - BOTTOM_HALF) / (BOTTOM - RIM);
const right = (y: number) => 2 * CENTER - left(y);
const heightOf = (fill: number) => BOTTOM - (BOTTOM - RIM) * Math.min(fill, T.full) / T.full;

function body(ctx: CanvasRenderingContext2D, from: number, to: number, grow = 0) {
  ctx.beginPath(); ctx.moveTo(left(from) - grow, from); ctx.lineTo(right(from) + grow, from); ctx.lineTo(right(to) + grow, to); ctx.lineTo(left(to) - grow, to); ctx.closePath();
}

/** A sticker with its middle at (x, y), `r` across from the middle to the edge. */
export function drawSticker(ctx: CanvasRenderingContext2D, sticker: Sticker, x: number, y: number, r: number) {
  ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1.5, r * 0.16); ctx.strokeStyle = INK;
  if (sticker === 'smile') {
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(side * r * 0.36, -r * 0.2, r * 0.11, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.arc(0, r * 0.05, r * 0.5, 0.2, Math.PI - 0.2); ctx.stroke();
  } else if (sticker === 'heart') {
    ctx.fillStyle = PINK; ctx.beginPath();
    ctx.moveTo(0, r * 0.95); ctx.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.7, -r * 1.05, 0, -r * 0.4); ctx.bezierCurveTo(r * 0.7, -r * 1.05, r * 1.5, -r * 0.1, 0, r * 0.95);
    ctx.fill(); ctx.stroke();
  } else {
    ctx.fillStyle = GOLD; ctx.beginPath();
    for (let point = 0; point < 10; point++) { const radius = point % 2 ? r * 0.45 : r * 1.1, angle = -Math.PI / 2 + point * Math.PI / 5; ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

export type CupView = {
  /** Draw the printed fill lines, with the line for this cup's ice picked out. Off for a cup that is already poured and going out. */
  guide?: boolean;
  /** Coffee is running into it now. */
  pouring?: boolean;
  now?: number;
  /** Hold the flicker of the stream still. */
  calm?: boolean;
};

/** The cup, with its box's top-left corner at (x, y) and the box `scale` times its own units. */
export function drawCup(ctx: CanvasRenderingContext2D, cup: Cup, x: number, y: number, scale: number, view: CupView = {}) {
  const layers = drinks[cup.drink].layers, level = Math.min(cup.fill, T.full), top = heightOf(level);
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  if (view.guide) {
    for (const line of [0, 1, 2] as const) {
      const mark = heightOf(T.lines[line]), chosen = line === cup.ice, tone = chosen ? PINK : 'rgba(38,63,53,0.45)';
      if (chosen) { ctx.fillStyle = 'rgba(255,92,138,0.2)'; ctx.fillRect(left(mark) + 2, heightOf(T.lines[line] + T.band), right(mark) - left(mark) - 4, heightOf(T.lines[line] - T.band) - heightOf(T.lines[line] + T.band)); }
      ctx.strokeStyle = tone; ctx.lineWidth = chosen ? 3 : 1.6;
      ctx.beginPath(); ctx.moveTo(right(mark) - 7, mark); ctx.lineTo(right(mark) + 10, mark); ctx.stroke();
      // Beside each line, the ice it is for: none, one cube, two.
      ctx.lineWidth = 1.5;
      if (!line) { ctx.beginPath(); ctx.moveTo(right(mark) + 14, mark - 5); ctx.lineTo(right(mark) + 23, mark + 4); ctx.moveTo(right(mark) + 23, mark - 5); ctx.lineTo(right(mark) + 14, mark + 4); ctx.stroke(); }
      for (let at = 0; at < line; at++) { ctx.fillStyle = ICE; ctx.beginPath(); ctx.roundRect(right(mark) + 14 + at * 12, mark - 5, 9, 9, 2); ctx.fill(); ctx.stroke(); }
    }
  }

  if (spilled(cup)) {
    const spill = (cup.fill - T.full) / (T.spillCap - T.full);
    ctx.fillStyle = layers[layers.length - 1]; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(CENTER, BOTTOM + 3, 34 + spill * 26, 6 + spill * 4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // The glass, then what is in it: ice, then the layers of the drink, then ice that floats up through them.
  body(ctx, RIM, BOTTOM); ctx.fillStyle = 'rgba(255,248,231,0.55)'; ctx.fill();
  ctx.save(); body(ctx, RIM, BOTTOM); ctx.clip();
  const ice = cup.temp === 'iced' ? cubesFor(cup.ice) : 0;
  if (level > 0) {
    layers.forEach((color, index) => {
      const from = BOTTOM - (BOTTOM - top) * index / layers.length, to = BOTTOM - (BOTTOM - top) * (index + 1) / layers.length;
      ctx.fillStyle = color; ctx.globalAlpha = 0.94; body(ctx, to, from + 1); ctx.fill();
    });
    ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(left(top), top, right(top) - left(top), 2);
  }
  for (const [dx, up, turn] of cubes.slice(0, ice)) {
    ctx.save(); ctx.translate(CENTER + dx, BOTTOM - up); ctx.rotate(turn);
    ctx.fillStyle = ICE; ctx.strokeStyle = 'rgba(38,63,53,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(-7, -7, 14, 14, 3); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.moveTo(left(RIM + 6) + 5, RIM + 6); ctx.lineTo(left(RIM + 6) + 10, RIM + 6); ctx.lineTo(left(BOTTOM - 14) + 10, BOTTOM - 14); ctx.lineTo(left(BOTTOM - 14) + 5, BOTTOM - 14); ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.strokeStyle = INK; ctx.lineWidth = 3; body(ctx, RIM, BOTTOM); ctx.stroke();

  if (cup.sleeve) {
    body(ctx, 70, 108, 2.5); ctx.fillStyle = CARDBOARD; ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(38,63,53,0.3)'; ctx.lineWidth = 1.5;
    for (let line = 78; line < 108; line += 9) { ctx.beginPath(); ctx.moveTo(left(line) - 1, line); ctx.lineTo(right(line) + 1, line); ctx.stroke(); }
  }
  if (cup.sticker) drawSticker(ctx, cup.sticker, CENTER, 124, 10);

  // The rim: an open mouth, or a lid with a dome and a sip hole.
  if (cup.lid) {
    ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(left(RIM) - 4, RIM - 9, right(RIM) - left(RIM) + 8, 11, 5); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(CENTER - 20, RIM - 18, 40, 11, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(CENTER + 8, RIM - 12.5, 6, 2, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(CENTER, RIM, TOP_HALF, 5, 0, 0, Math.PI * 2); ctx.stroke();
  }

  if (view.pouring && !cup.lid && !spilled(cup)) {
    // The stream, in the colour of the layer that is filling.
    const filling = Math.min(layers.length - 1, Math.floor(level / T.full * layers.length));
    const wobble = view.calm ? 0 : Math.sin((view.now ?? 0) / 45) * 0.8;
    ctx.fillStyle = layers[filling]; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(CENTER - 3 + wobble, -4, 6, Math.max(8, top + 4), 3); ctx.fill(); ctx.stroke();
  }

  if (spilled(cup)) {
    // Over the top: it runs down both sides of the cup.
    const reach = 30 + (cup.fill - T.full) / (T.spillCap - T.full) * 70;
    ctx.fillStyle = layers[layers.length - 1]; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? left : right;
      ctx.beginPath(); ctx.moveTo(edge(RIM), RIM); ctx.lineTo(edge(RIM + reach) + side * 5, RIM + reach); ctx.lineTo(edge(RIM + reach) + side, RIM + reach); ctx.lineTo(edge(RIM) - side * 2, RIM); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
