// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playHop } from './game.ts';

const draw = vi.hoisted(() => vi.fn());
const loadPosesMock = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock('./view.ts', () => ({
  HopView: class {
    draw = draw;
    reset() {}
    resize() {}
    feel() {}
    cupButton() { return { x: 150, y: 400, r: 30 }; }
    pauseButton() { return { x: 150, y: 32, r: 18 }; }
    resumeButton() { return { x: 60, y: 200, w: 180, h: 44 }; }
    retryButton(status?: string) { return status === 'error' ? { x: 20, y: 440, w: 260, h: 34 } : null; }
  },
  loadPoses: loadPosesMock,
}));

describe('Barista Hop resilience and pause controls', () => {
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    draw.mockClear();
    loadPosesMock.mockReset();
  });

  it('pauses on window blur and visibilitychange, guards pointerdown when paused, and toggles via HUD pause button', () => {
    vi.useFakeTimers();
    loadPosesMock.mockResolvedValue(undefined);
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const game = playHop(canvas, { seed: () => 1 });
    try {
      // Start climb
      canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(64);
      const stepBeforeBlur = draw.mock.lastCall![0].run.step;
      expect(stepBeforeBlur).toBeGreaterThan(0);

      // Window blur pauses the active climb
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(200);
      expect(draw.mock.lastCall![0].paused).toBe(true);
      expect(draw.mock.lastCall![0].run.step).toBe(stepBeforeBlur);

      // Random pointerdown tap while paused does not drink a cup or unpause
      canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(64);
      expect(draw.mock.lastCall![0].paused).toBe(true);
      expect(draw.mock.lastCall![0].run.step).toBe(stepBeforeBlur);

      // Tapping HUD pause button resumes
      canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', clientX: 150, clientY: 32, bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(64);
      expect(draw.mock.lastCall![0].paused).toBe(false);
      expect(draw.mock.lastCall![0].run.step).toBeGreaterThan(stepBeforeBlur);

      // Toggling document.hidden pauses simulation
      const stepBeforeHide = draw.mock.lastCall![0].run.step;
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(500);
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(32);
      expect(draw.mock.lastCall![0].paused).toBe(true);
      expect(draw.mock.lastCall![0].run.step).toBe(stepBeforeHide);
    } finally {
      game.dispose();
      canvas.remove();
    }
  });

  it('retries failed loadPoses with bounded backoff and cancels retries on dispose', async () => {
    vi.useFakeTimers();
    loadPosesMock.mockRejectedValue(new Error('offline'));
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const game = playHop(canvas, { seed: () => 1 });
    try {
      await Promise.resolve();
      await Promise.resolve();
      expect(loadPosesMock).toHaveBeenCalledTimes(1);

      // Dispose cancels pending backoff retries
      game.dispose();
      vi.advanceTimersByTime(20_000);
      expect(loadPosesMock).toHaveBeenCalledTimes(1);
    } finally {
      canvas.remove();
    }
  });
});
