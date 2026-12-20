// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachWebGLContext, createAssetLoader, watchVisibility, type AssetState } from './resilience.ts';

describe('attachWebGLContext', () => {
  it('calls preventDefault on webglcontextlost, falls back, and restores 3D on webglcontextrestored', async () => {
    const canvas = new EventTarget();
    const first = { id: 1, dispose: vi.fn() };
    const second = { id: 2, dispose: vi.fn() };
    const open = vi.fn<() => Promise<{ id: number; dispose: ReturnType<typeof vi.fn> }>>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const onChange = vi.fn();
    const onLost = vi.fn();
    const onRestored = vi.fn();

    const handle = attachWebGLContext(canvas, { open, onChange, onLost, onRestored });
    await Promise.resolve();
    expect(handle.current()).toBe(first);
    expect(onChange).toHaveBeenLastCalledWith(first);

    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(handle.isLost()).toBe(true);
    expect(handle.current()).toBeNull();
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(onLost).toHaveBeenCalledOnce();

    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await Promise.resolve();
    expect(handle.isLost()).toBe(false);
    expect(onRestored).toHaveBeenCalledOnce();
    expect(handle.current()).toBe(second);
    expect(onChange).toHaveBeenLastCalledWith(second);

    handle.dispose();
    expect(second.dispose).toHaveBeenCalledOnce();
    expect(handle.current()).toBeNull();

    // Listeners are removed on dispose: further events do nothing.
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('reports each fresh unavailable result without repeating it on release', async () => {
    const canvas = new EventTarget();
    const onChange = vi.fn();
    const handle = attachWebGLContext(canvas, { open: () => null, onChange });
    await Promise.resolve();
    handle.open();
    await Promise.resolve();
    expect(onChange.mock.calls).toEqual([[null], [null]]);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await Promise.resolve();
    handle.release();
    handle.dispose();
    expect(onChange.mock.calls).toEqual([[null], [null], [null]]);
  });

  it('disposes an in-flight renderer if context is lost or handle is disposed before open resolves', async () => {
    for (const reason of ['lost', 'disposed'] as const) {
      const canvas = new EventTarget();
      const renderer = { dispose: vi.fn() };
      let finish!: (value: typeof renderer) => void;
      const onChange = vi.fn();
      const onError = vi.fn();
      const handle = attachWebGLContext(canvas, {
        open: () => new Promise<typeof renderer>(resolve => { finish = resolve; }),
        onChange,
        onError,
      });

      if (reason === 'lost') canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      else handle.dispose();

      finish(renderer);
      await Promise.resolve();
      expect(renderer.dispose).toHaveBeenCalledOnce();
      expect(onChange.mock.calls).toEqual([[null]]);
      expect(onError).not.toHaveBeenCalled();

      handle.dispose();
      expect(renderer.dispose).toHaveBeenCalledOnce();
    }
  });

  it('respects canOpen gate on webglcontextrestored (e.g. saver 2D preference)', async () => {
    const canvas = new EventTarget();
    let allow3d = true;
    const first = { dispose: vi.fn() };
    const open = vi.fn(async () => first);
    const onChange = vi.fn();

    const handle = attachWebGLContext(canvas, {
      open,
      onChange,
      canOpen: () => allow3d,
    });
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);

    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    allow3d = false;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
    expect(handle.current()).toBeNull();

    handle.dispose();
  });
});

describe('watchVisibility', () => {
  it('tracks hidden time offsets, mutes audio, handles blur, and cleans up listeners', () => {
    const docTarget = new EventTarget();
    let hidden = false;
    const doc = {
      get hidden() { return hidden; },
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    };
    const win = new EventTarget();
    let wall = 1000;
    const onHiddenChange = vi.fn();
    const onMute = vi.fn();
    const onBlur = vi.fn();

    const handle = watchVisibility({
      doc,
      win,
      now: () => wall,
      pauseOnBlur: true,
      onHiddenChange,
      onMute,
      onBlur,
    });

    expect(handle.gameTime(1000)).toBe(1000);

    // Tab becomes hidden at t=1500
    wall = 1500;
    hidden = true;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(onMute).toHaveBeenLastCalledWith(true);
    expect(onHiddenChange).toHaveBeenLastCalledWith(true, 0);

    // While hidden at t=4500, gameTime remains frozen at 1500
    wall = 4500;
    expect(handle.hiddenMs(wall)).toBe(3000);
    expect(handle.gameTime(wall)).toBe(1500);

    // Tab returns at t=4500
    hidden = false;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(onMute).toHaveBeenLastCalledWith(false);
    expect(onHiddenChange).toHaveBeenLastCalledWith(false, 3000);
    expect(handle.hiddenMs(5000)).toBe(3000);
    expect(handle.gameTime(5000)).toBe(2000);

    // Window blur triggers onBlur
    win.dispatchEvent(new Event('blur'));
    expect(onBlur).toHaveBeenCalledOnce();

    // Dispose removes all listeners
    handle.dispose();
    hidden = true;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('blur'));
    expect(onHiddenChange).toHaveBeenCalledTimes(2);
    expect(onBlur).toHaveBeenCalledOnce();
  });
});

describe('createAssetLoader', () => {
  afterEach(() => vi.useRealTimers());

  it('retries with bounded exponential backoff, reports error after maxAttempts, and supports manual retry', async () => {
    vi.useFakeTimers();
    const states: AssetState[] = [];
    const onSuccess = vi.fn();
    let calls = 0;
    const load = vi.fn(async () => {
      calls++;
      if (calls <= 3) throw new Error(`fail ${calls}`);
      return 'loaded-asset';
    });

    const loader = createAssetLoader(load, {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 250,
      onSuccess,
      onState: state => states.push(state),
    });

    loader.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(loader.state().status).toBe('loading');

    // Backoff 1: 100ms
    vi.advanceTimersByTime(100);
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);

    // Backoff 2: 200ms
    vi.advanceTimersByTime(200);
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(3);
    expect(loader.state().status).toBe('error');
    expect(onSuccess).not.toHaveBeenCalled();

    // No further automatic retries
    vi.advanceTimersByTime(10_000);
    expect(load).toHaveBeenCalledTimes(3);

    // Manual retry succeeds on 4th call
    loader.retry();
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(4);
    expect(loader.state().status).toBe('ready');
    expect(onSuccess).toHaveBeenCalledWith('loaded-asset');
    expect(states.some(s => s.status === 'error')).toBe(true);
  });

  it('cancels scheduled retries and ignores in-flight results on dispose', async () => {
    vi.useFakeTimers();
    const onSuccess = vi.fn();
    let rejectFirst!: (reason: Error) => void;
    const load = vi.fn(() => new Promise<string>((_, reject) => { rejectFirst = reject; }));

    const loader = createAssetLoader(load, {
      maxAttempts: 4,
      baseDelayMs: 100,
      onSuccess,
    });

    loader.start();
    rejectFirst(new Error('network down'));
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);

    // Dispose before the retry timer fires
    loader.dispose();
    vi.advanceTimersByTime(5000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
