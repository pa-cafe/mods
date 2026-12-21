import { describe, expect, it } from 'vitest';
import { drawReceipt, RECEIPT_HEIGHT, RECEIPT_WIDTH, type Receipt } from './receipt.ts';

/** A canvas that writes down what is drawn on it. */
function paper() {
  const written: string[] = [], drawn: string[] = [], size: number[] = [];
  const textCenters = new Map<string, number>(), faceBottoms: number[] = [];
  const ctx = new Proxy({}, {
    get: (_, key) => key === 'fillText' ? (value: string, _x: number, y: number) => { written.push(value); textCenters.set(value, y); }
      : key === 'drawImage' ? (image: { src: string }, _x: number, y: number, _width: number, height: number) => { drawn.push(image.src); faceBottoms.push(y + height); }
      : key === 'measureText' ? (value: string) => ({ width: value.length * 20 })
      : key === 'createLinearGradient' ? () => ({ addColorStop() {} })
      : () => undefined,
    set: () => true,
  });
  const canvas = (width: number, height: number) => { size.push(width, height); return { getContext: () => ctx, toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'], { type: 'image/png' })) } as unknown as HTMLCanvasElement; };
  return { written, drawn, size, canvas, textCenters, faceBottoms };
}
const receipt: Receipt = {
  game: 'coffee-to-go', title: '☕ Coffee To Go', label: 'Season takings', headline: '2,839 coins', badge: 'New best!',
  rows: [['Days that made the goal', '4 of 5'], ['Cups handed out', '61'], ['Perfect cups', '23'], ['Best season', '2,839'], ['Fifth', 'never shown']],
  faces: ['muse', 'claude'], tint: ['#c98b5a', '#3b2418'], cafe: 'Sunbeam', address: 'pa.cafe/play/coffee-to-go',
};

describe('the receipt every game shares', () => {
  it('writes what the game counted on one picture the size a feed shows whole, with its faces at the side', async () => {
    const page = paper();
    const blob = await drawReceipt(receipt, { art: file => `/art/blast/${file}`, canvas: page.canvas, image: async src => ({ src, naturalWidth: 400, naturalHeight: 500 }) as never, font: 'sans-serif' });
    expect(blob?.type).toBe('image/png');
    expect(page.size).toEqual([RECEIPT_WIDTH, RECEIPT_HEIGHT]);
    expect(page.written).toEqual(['☕ Coffee To Go', 'Sunbeam', 'Season takings', '2,839 coins', 'New best!', 'Days that made the goal', '4 of 5', 'Cups handed out', '61', 'Perfect cups', '23', 'Best season', '2,839', 'pa.cafe/play/coffee-to-go']);
    expect(page.drawn).toEqual([expect.stringMatching(/^\/art\/blast\/cheers\/muse\./), expect.stringMatching(/^\/art\/blast\/cheers\/claude\./)]);
    expect(Math.max(...page.faceBottoms)).toBeLessThan(page.textCenters.get(receipt.address!)! - 15);
  });

  it('leaves out what it was not given, a face it does not know and a face that did not load', async () => {
    const page = paper();
    await drawReceipt({ ...receipt, badge: undefined, cafe: undefined, address: undefined, faces: ['muse', 'nobody', 'claude'] }, { art: file => file, canvas: page.canvas, image: async src => src.includes('claude') ? null : ({ src, naturalWidth: 1, naturalHeight: 1 }) as never, font: 'x' });
    expect(page.written).not.toContain('New best!');
    expect(page.written).not.toContain('Sunbeam');
    expect(page.drawn).toHaveLength(1);
  });
});
