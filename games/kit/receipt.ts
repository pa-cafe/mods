// The receipt every game shares the same way: a game says what goes on it, and this draws it as one picture the size
// every chat and feed shows whole. A game whose card has `score.share` hands its page a Receipt when a game ends; the
// page that carries it decides where the picture goes. BARISTA BLAST!! draws a bill of its own instead.
import cheers from '../barista-blast/art/cheers.json';

/** What goes on a receipt, already in the player's language. */
export interface Receipt {
  /** The game's card id: the cafe sends a friend to the game's own page from it. */
  game: string;
  title: string;
  /** The score's name, and the score as the game writes it. */
  label: string;
  headline: string;
  /** A short ribbon under the score, such as a new best. */
  badge?: string;
  /** Up to four lines of what the game counted, label then value. */
  rows: readonly (readonly [string, string])[];
  /** Who stands at the side of the picture: ids in barista-blast/art/cheers.json. */
  faces: readonly string[];
  /** The wash behind the paper, top-left to bottom-right, as #rrggbb. */
  tint: readonly [string, string];
  /** The cafe the game was played for, and the address written in the corner, when the page has them. */
  cafe?: string;
  address?: string;
}

export const RECEIPT_WIDTH = 1600, RECEIPT_HEIGHT = 900, RECEIPT_ROWS = 4;
const INK = '#263F35', CREAM = '#FFF8E7', BEAN = '#8A5A3C', ESPRESSO = '#3B2418', GOLD = '#FFC83D';

/** Where the picture is drawn and where the faces come from. The page loads the faces, and gives up on a slow one itself. */
export interface ReceiptPainter {
  art(file: string): string;
  image(src: string): Promise<CanvasImageSource & { naturalWidth: number; naturalHeight: number } | null>;
  canvas?(width: number, height: number): HTMLCanvasElement;
  font?: string;
}

const makeCanvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
const pageFont = () => getComputedStyle(document.documentElement).getPropertyValue('--house-font').trim() || 'sans-serif';

/** The receipt as a PNG, or null where the browser cannot make one. A face that does not load is left out. */
export async function drawReceipt(receipt: Receipt, painter: ReceiptPainter): Promise<Blob | null> {
  const faces = await Promise.all(receipt.faces.map(id => {
    const face = (cheers as Record<string, { file: string } | undefined>)[id];
    return face ? painter.image(painter.art(face.file)) : Promise.resolve(null);
  }));
  const W = RECEIPT_WIDTH, H = RECEIPT_HEIGHT, image = (painter.canvas ?? makeCanvas)(W, H), ctx = image.getContext('2d');
  if (!ctx) return null;
  const font = painter.font ?? pageFont();
  const text = (value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 900, max = 820) => {
    ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(value, x, y, max);
  };

  const wash = ctx.createLinearGradient(0, 0, W, H);
  wash.addColorStop(0, receipt.tint[0]); wash.addColorStop(1, receipt.tint[1]);
  ctx.fillStyle = wash; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(120, 90); ctx.rotate(-0.02);
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 16;
  ctx.fillStyle = CREAM; ctx.beginPath(); ctx.roundRect(0, 0, 900, 720, 28); ctx.fill();
  ctx.restore();

  text(receipt.title, 180, 170, 52, ESPRESSO);
  if (receipt.cafe) text(receipt.cafe, 180, 230, 34, BEAN, 'left', 700);
  text(receipt.label, 180, 320, 34, BEAN, 'left', 700);
  text(receipt.headline, 180, 400, 104, INK);
  if (receipt.badge) {
    ctx.font = `900 30px ${font}`;
    const wide = Math.min(520, ctx.measureText(receipt.badge).width + 64);
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.roundRect(180, 470, wide, 56, 28); ctx.fill();
    text(receipt.badge, 180 + wide / 2, 499, 30, ESPRESSO, 'center', 900, wide - 32);
  }
  ctx.strokeStyle = 'rgba(59,36,24,0.25)'; ctx.setLineDash([10, 10]); ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(180, 560); ctx.lineTo(960, 560); ctx.stroke(); ctx.setLineDash([]);
  receipt.rows.slice(0, RECEIPT_ROWS).forEach(([label, value], index) => {
    const y = 600 + index * 52;
    text(label, 180, y, 30, BEAN, 'left', 700, 560);
    text(value, 960, y, 34, INK, 'right', 900, 240);
  });

  const faceBottom = H - (receipt.address ? 100 : 40);
  faces.forEach((face, index) => {
    if (!face) return;
    const tall = 560, wide = tall * face.naturalWidth / Math.max(1, face.naturalHeight);
    ctx.drawImage(face, 1180 + index * 230 - wide / 2, faceBottom - tall - index * 30, wide, tall);
  });
  if (receipt.address) text(receipt.address, W - 60, H - 50, 30, CREAM, 'right', 700, 600);

  return new Promise(done => image.toBlob(blob => done(blob), 'image/png'));
}
