import { afterEach, expect, it, vi } from 'vitest';
import { startHop } from '../rules.ts';
import { HopView, type HopFrame, type HopOver } from './view.ts';

vi.mock('./scenery.ts', () => ({ Scenery: class { dark() { return false; } } }));
afterEach(() => { vi.unstubAllGlobals(); });

const result: HopOver = { meters: 789, record: true, reason: 'Fell off the screen', hops: 120, tosses: 4, rockets: 2, cups: 1 };

function render(width: number, height: number, phase: HopFrame['phase'], now = 801, touch = false, failed = false) {
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => 'sans-serif' }));
  const labels = new Map<string, { x: number; y: number; width: number; size: number }>();
  const ctx = new Proxy({
    font: '', textAlign: 'left',
    fillText(text: string, x: number, y: number, maxWidth = Infinity) {
      const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 12);
      const w = Math.min(maxWidth, size * text.length * .56);
      labels.set(text, { x: x - (this.textAlign === 'center' ? w / 2 : this.textAlign === 'right' ? w : 0), y, width: w, size });
    },
    measureText: (value: string) => ({ width: value.length * 8 }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) });
  const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width, height }) } as unknown as HTMLCanvasElement;
  const view = new HopView(canvas);
  view.bare = true;
  view.resize();
  view.draw({ run: startHop(7), look: 'muse', now, best: 9000, lean: 0, phase, touch, over: phase === 'over' ? result : null, poseStatus: failed ? 'error' : 'ready' });
  return { labels, view };
}

it.each([[484, 226], [651, 216], [304, 356], [284, 219], [450, 730]])('fits start and replay instructions on a %i by %i canvas', (width, height) => {
  for (const now of [0, 801]) {
    for (const [phase, names] of [
      ['ready', ['BARISTA HOP!!', 'Tap or press Enter to start']],
      ['over', [result.reason, '789 m', 'New record!', 'Hops', 'Cups drunk', 'Tap or press Enter to replay']],
    ] as const) {
      const { labels } = render(width, height, phase, now);
      for (const name of names) {
        const item = labels.get(name)!;
        expect(item, name).toBeDefined();
        expect(item.y - item.size / 2, name).toBeGreaterThanOrEqual(0);
        expect(item.y + item.size / 2, name).toBeLessThanOrEqual(height);
        expect(item.x, name).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width, name).toBeLessThanOrEqual(width);
      }
    }
  }
});

it.each([[484, 226], [651, 216], [304, 356]])('keeps the score and best away from the pause control on a %i by %i canvas', (width, height) => {
  const { labels, view } = render(width, height, 'climbing');
  const pause = view.pauseButton();
  for (const text of ['0 m', 'Best 9000 m']) {
    const label = labels.get(text)!;
    expect(label, text).toBeDefined();
    expect(label.x + label.width).toBeLessThan(pause.x - pause.r);
  }
});

it('shows the retry target separately from the title, start prompt and touch cup', () => {
  const { view, labels } = render(484, 226, 'ready', 801, true, true);
  const retry = view.retryButton('error')!;
  const hint = labels.get('Tap or press Enter to start')!;
  expect(hint.y + hint.size / 2).toBeLessThan(retry.y);
  const climbing = render(484, 226, 'climbing', 801, true, true).view;
  const cup = climbing.cupButton();
  expect(cup.y + cup.r).toBeLessThan(climbing.retryButton('error')!.y);
});
