// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { hopMeters, replayHop, type HopRun } from '../rules.ts';
import { playHop, type HopResult } from './game.ts';

const draw = vi.hoisted(() => vi.fn<(frame: { run: HopRun }) => void>());
vi.mock('./view.ts', () => ({
  HopView: class {
    draw = draw;
    reset() {}
    resize() {}
    feel() {}
  },
  loadPoses: async () => {},
}));

afterEach(() => vi.useRealTimers());

it('drinks a cup tapped just before the apex and replays that same press', () => {
  vi.useFakeTimers();
  draw.mockClear();
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const ended = vi.fn<(result: HopResult) => void>();
  const game = playHop(canvas, { seed: () => 1, ended });
  const press = (code: string) => canvas.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
  const frame = () => draw.mock.lastCall?.[0].run;
  try {
    press('Enter');
    vi.advanceTimersByTime(32);
    press('Space'); // Too early to survive until the apex.
    for (let i = 0; i < 100 && (frame()?.vy ?? 99) > 2; i++) vi.advanceTimersByTime(16);
    expect(frame()?.vy).toBeGreaterThan(0);
    expect(frame()?.vy).toBeLessThanOrEqual(2);
    const pressedAt = frame()!.step;
    press('Space');
    vi.advanceTimersByTime(160);
    expect(frame()?.cupsDrunk).toBe(1);
    press('ArrowLeft');
    for (let i = 0; i < 3100 && !ended.mock.calls.length; i++) vi.advanceTimersByTime(100);
    const result = ended.mock.lastCall?.[0];
    expect(result?.inputs?.taps).toEqual([pressedAt]);
    const replay = replayHop(result!.seed, result!.inputs!);
    expect(replay.cupsDrunk).toBe(1);
    expect(hopMeters(replay)).toBe(result!.meters);
    expect(replay.end).toBe(result!.end);
  } finally {
    game.dispose();
    canvas.remove();
  }
});
