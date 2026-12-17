// Optional browser-only resilience helpers for mini-game pages: WebGL context loss/recovery, tab visibility
// pausing/muting with hidden-time tracking, and bounded exponential-backoff asset retries.
// Kept under games/kit/page/ so headless game rules, replay logs, and receipts stay completely DOM/WebGL-free.

export interface WebGLContextOptions<T extends { dispose(): void }> {
  /** Creates or opens the 3D renderer. Returning null signals 3D is unavailable. */
  open: () => T | null | Promise<T | null>;
  /** Called with the mounted renderer on open/restore, or null on context loss / release / dispose. */
  onChange: (renderer: T | null) => void;
  /** Called when opening fails while the handle is still active and context is not lost. */
  onError?: (error: unknown) => void;
  /** Called when `webglcontextlost` fires on the canvas. */
  onLost?: () => void;
  /** Called when `webglcontextrestored` fires on the canvas. */
  onRestored?: () => void;
  /** Optional gate checked before opening or restoring (e.g. respecting a 2D saver preference). */
  canOpen?: () => boolean;
}

export interface WebGLContextHandle<T extends { dispose(): void }> {
  current(): T | null;
  isLost(): boolean;
  /** Attempts to open the renderer if not lost, not mounted, and allowed by `canOpen`. */
  open(): void;
  /** Disposes any active or in-flight renderer without removing context listeners (e.g. switching to 2D). */
  release(): void;
  /** Permanently detaches listeners and disposes any active or in-flight renderer. */
  dispose(): void;
}

/**
 * Manages a WebGL canvas lifecycle: calls `preventDefault()` on `webglcontextlost`, disposes active or in-flight
 * renderers so stale async loads never mount after loss/disposal, invokes fallback via `onChange(null)`, re-opens on
 * `webglcontextrestored` (subject to `canOpen`), and removes all listeners on `dispose()`.
 */
export function attachWebGLContext<T extends { dispose(): void }>(
  canvas: EventTarget,
  options: WebGLContextOptions<T>,
): WebGLContextHandle<T> {
  let disposed = false;
  let lost = false;
  let epoch = 0;
  let mounted: T | null = null;
  let notifiedNull = false;

  const allowed = () => !options.canOpen || options.canOpen();

  const clearMounted = (notify: boolean) => {
    const active = mounted;
    mounted = null;
    active?.dispose();
    if (notify && !notifiedNull) {
      notifiedNull = true;
      options.onChange(null);
    }
  };

  const startOpen = () => {
    if (disposed || lost || mounted || !allowed()) return;
    const mine = ++epoch;
    let pending: Promise<T | null>;
    try {
      pending = Promise.resolve(options.open());
    } catch (error) {
      pending = Promise.reject(error);
    }
    void pending.then(
      renderer => {
        if (disposed || lost || mine !== epoch || !allowed()) {
          renderer?.dispose();
          return;
        }
        if (renderer) {
          mounted = renderer;
          notifiedNull = false;
          options.onChange(renderer);
        } else if (!notifiedNull) {
          notifiedNull = true;
          options.onChange(null);
        }
      },
      error => {
        if (!disposed && !lost && mine === epoch) options.onError?.(error);
      },
    );
  };

  const onContextLost = (event: Event) => {
    if (disposed) return;
    event.preventDefault();
    lost = true;
    epoch++;
    clearMounted(true);
    options.onLost?.();
  };

  const onContextRestored = () => {
    if (disposed) return;
    lost = false;
    options.onRestored?.();
    startOpen();
  };

  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  startOpen();

  return {
    current: () => mounted,
    isLost: () => lost,
    open: startOpen,
    release() {
      if (disposed) return;
      epoch++;
      clearMounted(true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      epoch++;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      clearMounted(true);
    },
  };
}

export interface VisibilityOptions {
  /** Document target for `visibilitychange` (defaults to global `document`). */
  doc?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
  /** Window target for `blur` when `pauseOnBlur` or `onBlur` is used (defaults to global `window`). */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** Wall clock in ms (defaults to `() => performance.now()`). */
  now?: () => number;
  /** When true, listens to window `blur` and invokes `onBlur`. */
  pauseOnBlur?: boolean;
  /** Called on `visibilitychange`. `hiddenDelta` is ms spent hidden on resume (0 when hiding). */
  onHiddenChange?: (hidden: boolean, hiddenDelta: number) => void;
  /** Called when audio should be muted (`true`) or unmuted (`false`). */
  onMute?: (muted: boolean) => void;
  /** Called when window `blur` fires (requires `pauseOnBlur: true` or explicit `onBlur`). */
  onBlur?: () => void;
}

export interface VisibilityHandle {
  isHidden(): boolean;
  /** Total accumulated hidden milliseconds up to `wallNow`. */
  hiddenMs(wallNow?: number): number;
  /** Wall-clock timestamp minus accumulated hidden time. */
  gameTime(wallNow?: number): number;
  dispose(): void;
}

/**
 * Watches `visibilitychange` (and optionally window `blur`) to pause loops, mute audio, and accumulate hidden
 * wall-clock time so timers freeze cleanly while a tab is in the background.
 */
export function watchVisibility(options: VisibilityOptions = {}): VisibilityHandle {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const win = options.win ?? (typeof window !== 'undefined' ? window : undefined);
  const clock = options.now ?? (() => performance.now());

  let disposed = false;
  let totalHidden = 0;
  let hiddenAt: number | null = doc?.hidden ? clock() : null;

  const onVisibilityChange = () => {
    if (disposed || !doc) return;
    const wall = clock();
    if (doc.hidden) {
      if (hiddenAt === null) hiddenAt = wall;
      options.onMute?.(true);
      options.onHiddenChange?.(true, 0);
      return;
    }
    let delta = 0;
    if (hiddenAt !== null) {
      delta = Math.max(0, wall - hiddenAt);
      totalHidden += delta;
      hiddenAt = null;
    }
    options.onMute?.(false);
    options.onHiddenChange?.(false, delta);
  };

  const watchBlur = Boolean(options.pauseOnBlur || options.onBlur);
  const onBlur = () => {
    if (disposed) return;
    options.onBlur?.();
  };

  doc?.addEventListener('visibilitychange', onVisibilityChange);
  if (watchBlur) win?.addEventListener('blur', onBlur);

  const hiddenMs = (wallNow = clock()) => totalHidden + (hiddenAt !== null ? Math.max(0, wallNow - hiddenAt) : 0);

  return {
    isHidden: () => Boolean(doc?.hidden),
    hiddenMs,
    gameTime: (wallNow = clock()) => wallNow - hiddenMs(wallNow),
    dispose() {
      if (disposed) return;
      disposed = true;
      doc?.removeEventListener('visibilitychange', onVisibilityChange);
      if (watchBlur) win?.removeEventListener('blur', onBlur);
    },
  };
}

export type AssetStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AssetState {
  status: AssetStatus;
  attempt: number;
  maxAttempts: number;
  error: unknown;
}

export interface AssetLoaderOptions<T> {
  /** Maximum automatic attempts before entering `error` state. Default 4. */
  maxAttempts?: number;
  /** Initial backoff delay in ms. Default 500. */
  baseDelayMs?: number;
  /** Maximum backoff delay in ms. Default 8000. */
  maxDelayMs?: number;
  onSuccess?: (value: T) => void;
  onState?: (state: AssetState) => void;
  setTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface AssetLoader {
  state(): AssetState;
  /** Starts loading if currently `idle` or `error`. */
  start(): void;
  /** Resets attempts and retries immediately (for manual player retry controls). */
  retry(): void;
  /** Cancels any pending retry timer and ignores in-flight completions. */
  dispose(): void;
}

/**
 * Loads an async asset with bounded exponential backoff, UI status notifications, manual retry, and disposal
 * cancellation.
 */
export function createAssetLoader<T>(
  load: () => Promise<T>,
  options: AssetLoaderOptions<T> = {},
): AssetLoader {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 500);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 8000);
  const setTimer = options.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer = options.clearTimeout ?? (id => globalThis.clearTimeout(id));

  let disposed = false;
  let runId = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let current: AssetState = { status: 'idle', attempt: 0, maxAttempts, error: null };

  const emit = (next: AssetState) => {
    current = next;
    options.onState?.(next);
  };

  const clearPending = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  const runAttempt = (attempt: number) => {
    if (disposed) return;
    clearPending();
    const mine = ++runId;
    emit({ status: 'loading', attempt, maxAttempts, error: null });
    let pending: Promise<T>;
    try {
      pending = Promise.resolve(load());
    } catch (error) {
      pending = Promise.reject(error);
    }
    void pending.then(
      value => {
        if (disposed || mine !== runId) return;
        emit({ status: 'ready', attempt, maxAttempts, error: null });
        options.onSuccess?.(value);
      },
      error => {
        if (disposed || mine !== runId) return;
        if (attempt < maxAttempts) {
          const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
          emit({ status: 'loading', attempt, maxAttempts, error });
          timer = setTimer(() => {
            timer = null;
            if (!disposed && mine === runId) runAttempt(attempt + 1);
          }, delay);
        } else {
          emit({ status: 'error', attempt, maxAttempts, error });
        }
      },
    );
  };

  return {
    state: () => ({ ...current }),
    start() {
      if (disposed || current.status === 'loading' || current.status === 'ready') return;
      runAttempt(1);
    },
    retry() {
      if (disposed || current.status === 'ready') return;
      runAttempt(1);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      runId++;
      clearPending();
    },
  };
}
