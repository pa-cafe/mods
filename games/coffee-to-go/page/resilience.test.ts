// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playTogo } from './game.ts';
import type { Picture } from './picture.ts';

function fakePicture(): Picture & { disposed: boolean } {
  const spot = () => ({ x: 100, y: 100, on: true });
  return {
    disposed: false,
    calm: false,
    heads: { front: spot(), leaving: spot() },
    resize() {},
    start() {},
    daylight() {},
    line() {},
    bench() {},
    served() {},
    kept() {},
    shelf() {},
    takings() {},
    turn() {},
    crew() {},
    bonk() {},
    draw() {},
    dispose() { this.disposed = true; },
  };
}

describe('Coffee To Go resilience', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('shows fallback notice on openScene failure, retries on click, and recovers from webglcontextlost/restored', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const first = fakePicture();
    const second = fakePicture();
    const open = vi.fn<() => Promise<Picture | null>>()
      .mockRejectedValueOnce(new Error('no gl'))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const game = playTogo(root, { seed: () => 1, picture: open });
    await Promise.resolve();
    await Promise.resolve();

    const notice = root.querySelector<HTMLElement>('.ctg-notice')!;
    const retry = root.querySelector<HTMLButtonElement>('.ctg-notice-retry')!;
    expect(notice.hidden).toBe(false);
    expect(retry.hidden).toBe(false);
    expect(notice.closest('[role="dialog"]')).toBe(root.querySelector('.ctg-card'));
    expect(root.querySelector<HTMLElement>('.ctg-window')!.inert).toBe(true);
    retry.focus();
    retry.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(notice.hidden).toBe(true);
    expect(open).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(root.querySelector('.ctg-go'));
    root.querySelector<HTMLButtonElement>('.ctg-go')!.click();
    expect(notice.closest('.ctg-service')).toBeTruthy();
    expect(root.querySelector<HTMLElement>('.ctg-window')!.inert).toBe(false);

    const canvas = root.querySelector<HTMLCanvasElement>('.ctg-view')!;
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(first.disposed).toBe(true);
    expect(notice.hidden).toBe(false);

    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await Promise.resolve();
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(3);
    expect(notice.hidden).toBe(true);

    game.dispose();
    expect(second.disposed).toBe(true);
    root.remove();
  });

  it('keeps the fallback available across unsuccessful retries until the window can render', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const open = vi.fn<() => Picture | null>().mockReturnValueOnce(null).mockReturnValueOnce(null).mockReturnValue(fakePicture());
    const game = playTogo(root, { seed: () => 1, picture: open });
    await Promise.resolve();
    const retry = root.querySelector<HTMLButtonElement>('.ctg-notice-retry')!;
    const notice = root.querySelector<HTMLElement>('.ctg-notice')!;
    root.querySelector<HTMLButtonElement>('.ctg-go')!.click();
    retry.click();
    await Promise.resolve();
    expect(notice.hidden).toBe(false);
    expect(retry.hidden).toBe(false);
    expect(root.querySelector('.ctg')?.hasAttribute('data-flat')).toBe(true);
    retry.click();
    expect(retry.hidden).toBe(true);
    expect(notice.hidden).toBe(false);
    await Promise.resolve();
    expect(notice.hidden).toBe(true);
    expect(open).toHaveBeenCalledTimes(3);
    expect(root.querySelector('.ctg')?.getAttribute('data-stage')).toBe('serving');
    expect(root.querySelector('.ctg')?.hasAttribute('data-flat')).toBe(false);
    game.dispose();
    root.remove();
  });

  it('freezes the day while the tab is hidden', () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    document.body.append(root);
    const game = playTogo(root, { seed: () => 1, picture: () => fakePicture() });
    try {
      root.querySelector<HTMLButtonElement>('.ctg-go')!.click();
      vi.advanceTimersByTime(2000);
      expect(root.querySelector('.ctg')!.getAttribute('data-stage')).toBe('serving');
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(600_000);
      expect(root.querySelector('.ctg')!.getAttribute('data-stage')).toBe('serving');
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      game.dispose();
      root.remove();
    }
  });
});
