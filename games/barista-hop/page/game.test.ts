// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playHop, type HopGame } from './game.ts';

const draw = vi.hoisted(() => vi.fn());
vi.mock('./view.ts', () => ({
  HopView: class {
    draw = draw;
    reset() {}
    resize() {}
    feel() {}
  },
  loadPoses: async () => {},
}));

const started = vi.fn();
const key = (target: EventTarget, code: string) => {
  const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('HOP keyboard input', () => {
  let game: HopGame, canvas: HTMLCanvasElement, root: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    draw.mockClear();
    root = document.createElement('main');
    root.innerHTML = '<button><span>Leaderboard</span></button><canvas tabindex="0"></canvas><button>Share this run</button>';
    document.body.append(root);
    canvas = root.querySelector('canvas')!;
    game = playHop(canvas, { seed: () => 1, started: started.mockClear() });
  });
  afterEach(() => {
    game.dispose();
    root.remove();
    vi.useRealTimers();
  });

  it('leaves Enter and Space to the leaderboard and share controls', () => {
    for (const button of root.querySelectorAll('button')) {
      button.focus();
      expect(key(button.firstElementChild ?? button, 'Enter')).toBe(false);
      expect(key(button, 'Space')).toBe(false);
    }
    vi.advanceTimersByTime(32);
    expect(draw).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'ready' }));
  });

  it('keeps keyboard play when the page or the canvas has focus', () => {
    expect(started).not.toHaveBeenCalled();
    expect(key(document.body, 'Enter')).toBe(true);
    canvas.focus();
    expect(key(canvas, 'ArrowLeft')).toBe(true);
    expect(key(canvas, 'Space')).toBe(true);
    expect(started).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(64);
    expect(draw).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'climbing', lean: -1 }));
  });

  it('returns focus to the canvas when clicked after using a page control', () => {
    root.querySelector('button')!.focus();
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(canvas);
  });
});
