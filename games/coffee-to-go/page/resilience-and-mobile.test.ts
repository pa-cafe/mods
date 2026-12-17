// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playTogo } from './game.ts';
import type { Picture } from './picture.ts';
import { buildUi, setTicket, showVerdict } from './ui.ts';
import type { Step } from './ticket.ts';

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
    turn() {},
    crew() {},
    bonk() {},
    draw() {},
    dispose() { this.disposed = true; },
  };
}

describe('Coffee To Go docked mobile guidance bar & resilience', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('places .ctg-foot as a direct child of .ctg between .ctg-window and .ctg-bench and toggles data-verdict', () => {
    const root = document.createElement('div');
    const ui = buildUi(root);
    const children = [...ui.frame.children].map(el => el.className);
    expect(children.slice(0, 3)).toEqual(['ctg-window', 'ctg-foot', 'ctg-bench']);
    expect(ui.frame.hasAttribute('data-verdict')).toBe(false);

    showVerdict(ui, { stars: 3, tip: 10, marks: [], art: true, streak: 2 });
    expect(ui.frame.hasAttribute('data-verdict')).toBe(true);

    showVerdict(ui, null);
    expect(ui.frame.hasAttribute('data-verdict')).toBe(false);
  });

  it('auto-scrolls the mobile ticket strip to the first wrong chip, or else first todo chip', () => {
    const root = document.createElement('div');
    const ui = buildUi(root);
    const steps: Step[] = [
      { kind: 'cup', temp: 'hot', state: 'done' },
      { kind: 'shots', want: 2, have: 2, state: 'done' },
      { kind: 'pour', liquid: 'milk', want: 1, have: 0, state: 'todo' },
      { kind: 'extra', what: 'water', state: 'wrong' },
    ];
    const scrolled: Element[] = [];
    const origScroll = Element.prototype.scrollIntoView;
    const origMatchMedia = window.matchMedia;
    Element.prototype.scrollIntoView = function () { scrolled.push(this); };
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      setTicket(ui, steps, '', 'en');
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0].classList.contains('wrong')).toBe(true);

      scrolled.length = 0;
      setTicket(ui, steps.slice(0, 3), '', 'en');
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0].classList.contains('todo')).toBe(true);
    } finally {
      Element.prototype.scrollIntoView = origScroll;
      window.matchMedia = origMatchMedia;
    }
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

    retry.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(notice.hidden).toBe(true);
    expect(open).toHaveBeenCalledTimes(2);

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

  it('freezes wall-clock timers while hidden and keeps ticket visible when assist is turned off', () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    document.body.append(root);
    const game = playTogo(root, { seed: () => 1, picture: () => fakePicture() });
    try {
      // Open the window to enter serving stage
      root.querySelector<HTMLButtonElement>('.ctg-go')!.click();
      // Advance until a guest arrives at the window
      vi.advanceTimersByTime(2000);
      const hint = root.querySelector<HTMLElement>('.ctg-hint')!;
      const ticket = root.querySelector<HTMLElement>('.ctg-ticket')!;
      expect(ticket.children.length).toBeGreaterThan(0);

      // Turn assist off via recipes dialog
      root.querySelector<HTMLButtonElement>('.ctg-hud-right button')!.click();
      root.querySelector<HTMLButtonElement>('.ctg-assist')!.click();
      root.querySelector<HTMLButtonElement>('.ctg-x')!.click();
      expect(hint.hidden).toBe(true);
      expect(ticket.children.length).toBeGreaterThan(0);

      // Hide tab for 10 seconds: simulation should stay frozen while hidden
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(10_000);
      // Day clock should not have expired while hidden
      expect(root.querySelector('.ctg')!.getAttribute('data-stage')).toBe('serving');

      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      game.dispose();
      root.remove();
    }
  });
});
