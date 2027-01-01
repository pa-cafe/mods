// BARISTA HOP!! in the browser: one canvas, the keyboard and the pointer. It plays the rules at their own pace, keeps
// what the player did, and hands the finished run to the page that carries it. The page decides what a run is worth:
// this file only remembers this browser's best.
import { HOP_HZ, HOP_VERSION, hopLooks, hopMeters, startHop, stepHop, type HopEnd, type HopInputs, type HopLook, type HopRun, type HopSteer } from '../rules.ts';
import { HOP_STEER_MAX, HOP_TAPS_MAX } from '../versions.ts';
import type { Receipt } from '../../kit/receipt.ts';
import { createAssetLoader, watchVisibility, type AssetStatus } from '../../kit/page/resilience.ts';
import type { TextKey } from './i18n.ts';
import { hopReceipt } from './receipt.ts';
import { attachBackdrop } from './backdrop.ts';
import type { Shaft3d } from './shaft3d.ts';
import { HopView, loadPoses, type HopOver } from './view.ts';

const BEST = 'barista-hop-best';
const STEP_MS = 1000 / HOP_HZ;
/** A finished run's card takes no tap for this long, so the tap that was meant for the game does not dismiss it. */
const CARD_MS = 700;

/**
 * One finished run. `inputs` replays it under `version` on `seed` (rules.ts `replayHop`); it is null for a run with
 * more changes of lean or more taps than a record may hold, which was played and cannot be scored again. `receipt` is
 * the climb as the picture every game shares.
 */
export type HopResult = { meters: number; record: boolean; seed: number; version: number; inputs: HopInputs | null; end: HopEnd; seconds: number; receipt: Receipt };
export type HopOptions = {
  /** Who hops: the cafe's barista. Dots when left out. */
  look?: HopLook;
  /** The shaft of the next run. A new one every run when left out. */
  seed?(): number;
  started?(): void;
  ended?(result: HopResult): void;
  /**
   * A second canvas lying exactly under the game's, for the shaft in 3D. The game draws its flat shaft until the 3D one
   * has loaded, and for good where there is no WebGL or none is given.
   */
  backdrop?: HTMLCanvasElement | null;
  /** A recorded run to play back as the page opens, before the player's own first run. It is not reported to `ended` and sets no best. */
  watch?: { seed: number; inputs: HopInputs; /** How many times faster than it was played. 1 when left out. */ rate?: number };
};
export type HopGame = {
  /** Starts over, on a new shaft. */
  again(): void;
  /** Holds the climb still while the page asks something, and lets it go on after. */
  pause(on: boolean): void;
  recast(look: HopLook): void;
  /** Takes the game off the canvas and lets go of everything it listens to. */
  dispose(): void;
};

function read(key: string) { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } }
function write(key: string, value: number) { try { localStorage.setItem(key, String(value)); } catch { } }
const reasons: Record<HopEnd, TextKey> = { fell: 'Fell off the screen', limited: 'Hit a rate-limit cloud', timeout: 'Out of time' };

export function playHop(canvas: HTMLCanvasElement, options: HopOptions = {}): HopGame {
  const view = new HopView(canvas);
  let look: HopLook = options.look && hopLooks.includes(options.look) ? options.look : 'dots';
  let seed = 0, run: HopRun = startHop(0), phase: 'ready' | 'climbing' | 'over' = 'ready';
  let steer: [number, HopSteer][] = [], taps: number[] = [], lean: HopSteer = 0, tap = false, whole = true;
  let cupPressedAt = -1;
  let over: HopOver | null = null, overAt = 0, best = read(BEST);
  let last = 0, owed = 0, paused = false, frame = 0, disposed = false, touch = matchMedia('(pointer: coarse)').matches;
  let poseStatus: AssetStatus = 'idle';
  const keys = new Set<string>(), pointers = new Map<number, number>();
  /** The run being played back, and how far into its two lists the playback is. */
  let watching = options.watch ?? null, turn = 0, sip = 0;

  function fresh() {
    seed = (options.seed?.() ?? Math.floor(Math.random() * 4_294_967_296)) >>> 0;
    run = startHop(seed); phase = 'ready'; steer = []; taps = []; lean = 0; tap = false; whole = true; cupPressedAt = -1; over = null; owed = 0;
    view.reset();
    if (watching) { seed = watching.seed >>> 0; run = startHop(seed); phase = 'climbing'; turn = 0; sip = 0; }
  }

  /** Where the player is leaning now: the keys, or failing them the side of the screen a finger rests on. */
  function leaning(): HopSteer {
    const keyed = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
    if (keyed) return keyed as HopSteer;
    let side = 0;
    for (const x of pointers.values()) side = x < canvas.getBoundingClientRect().width / 2 ? -1 : 1;
    return side as HopSteer;
  }

  function finish() {
    if (watching) {
      phase = 'over'; overAt = performance.now();
      over = { meters: hopMeters(run), record: false, reason: reasons[run.end!], hops: run.hops, tosses: run.tosses, rockets: run.rockets, cups: run.cupsDrunk };
      watching = null;
      return;
    }
    const meters = hopMeters(run), record = meters > best;
    if (record) { best = meters; write(BEST, best); }
    phase = 'over'; overAt = performance.now();
    over = { meters, record, reason: reasons[run.end!], hops: run.hops, tosses: run.tosses, rockets: run.rockets, cups: run.cupsDrunk };
    const receipt = hopReceipt({ meters, hops: run.hops, rockets: run.rockets, cups: run.cupsDrunk }, best, record);
    options.ended?.({ meters, record, seed, version: HOP_VERSION, inputs: whole ? { steer, taps } : null, end: run.end!, seconds: run.step / HOP_HZ, receipt });
  }

  function step(now: number) {
    if (watching) {
      const { steer: turns, taps: sips } = watching.inputs;
      while (turn < turns.length && turns[turn][0] <= run.step) lean = turns[turn++][1];
      while (sip < sips.length && sips[sip] < run.step) sip++;
      stepHop(run, lean, sip < sips.length && sips[sip] === run.step);
      view.feel(run, now);
      if (run.end) finish();
      return;
    }
    const want = leaning();
    if (want !== lean) { lean = want; if (steer.length < HOP_STEER_MAX) steer.push([run.step, lean]); else whole = false; }
    const drunk = run.cupsDrunk;
    if (tap) cupPressedAt = run.step;
    stepHop(run, lean, tap);
    tap = false;
    // Keep the press that the rules actually drank, not an expired press or the later sip step.
    if (run.cupsDrunk > drunk) {
      if (taps.length < HOP_TAPS_MAX) taps.push(cupPressedAt); else whole = false;
    }
    view.feel(run, now);
    if (run.end) finish();
  }

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const passed = Math.min(100, now - (last || now));
    last = now;
    if (phase === 'climbing' && !paused) {
      owed += passed * (watching?.rate ?? 1);
      while (owed >= STEP_MS && phase === 'climbing') { owed -= STEP_MS; step(now); }
    }
    view.draw({ run, look, lean, now, best, phase, touch: touch && !watching, over, paused, poseStatus });
    shaft?.draw({ run, ...view.lens(), now });
  }

  function setPaused(on: boolean) {
    paused = on;
    if (on) { keys.clear(); pointers.clear(); }
    else last = 0;
  }

  /** Any press: starts a run that is waiting, or leaves a finished run's card. Says whether the press was used up. */
  function press() {
    if (phase === 'ready') { phase = 'climbing'; options.started?.(); return true; }
    if (phase === 'over') { if (performance.now() - overAt > CARD_MS) fresh(); return true; }
    return false;
  }

  const sideOf = (code: string) => code === 'ArrowLeft' || code === 'KeyA' ? 'left' : code === 'ArrowRight' || code === 'KeyD' ? 'right' : null;
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    // Keep the page shortcuts when nothing is focused, but don't steal native button or link activation.
    const target = event.target;
    if (target !== canvas && target !== document.body && target !== document.documentElement && target !== document && target !== window) return;
    if ((event.code === 'Escape' || event.code === 'KeyP') && phase === 'climbing') {
      event.preventDefault();
      if (!event.repeat) setPaused(!paused);
      return;
    }
    if (paused) return;
    const side = sideOf(event.code), cup = event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW';
    if (!side && !cup && event.code !== 'Enter') return;
    event.preventDefault();
    touch = false;
    if (side) keys.add(side);
    if (event.repeat) return;
    if (!press() && cup) tap = true;
  }
  function keyup(event: KeyboardEvent) { const side = sideOf(event.code); if (side) keys.delete(side); }
  function pointerdown(event: PointerEvent) {
    if (event.pointerType === 'touch') touch = true;
    if (event.pointerType === 'mouse') canvas.focus({ preventScroll: true });
    event.preventDefault();
    const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    const retry = view.retryButton?.(poseStatus);
    if (retry && x >= retry.x && x <= retry.x + retry.w && y >= retry.y && y <= retry.y + retry.h) {
      posesLoader.retry();
      return;
    }
    if (phase === 'climbing') {
      const pauseBtn = view.pauseButton?.();
      if (pauseBtn && (x - pauseBtn.x) ** 2 + (y - pauseBtn.y) ** 2 <= (pauseBtn.r * 1.25) ** 2) {
        setPaused(!paused);
        return;
      }
      if (paused) {
        const resumeBtn = view.resumeButton?.();
        if (resumeBtn && x >= resumeBtn.x && x <= resumeBtn.x + resumeBtn.w && y >= resumeBtn.y && y <= resumeBtn.y + resumeBtn.h) {
          setPaused(false);
        }
        return;
      }
    }
    if (paused) return;
    if (press()) return;
    const button = view.cupButton?.();
    if (touch && button && (x - button.x) ** 2 + (y - button.y) ** 2 <= (button.r * 1.25) ** 2) { tap = true; return; }
    // A mouse has no side to rest on: its click is a cup, and the keys lean.
    if (event.pointerType === 'mouse') { tap = true; return; }
    pointers.set(event.pointerId, x);
    canvas.setPointerCapture?.(event.pointerId);
  }
  function pointermove(event: PointerEvent) { if (pointers.has(event.pointerId)) pointers.set(event.pointerId, event.clientX - canvas.getBoundingClientRect().left); }
  function pointerup(event: PointerEvent) { pointers.delete(event.pointerId); }
  function resize() {
    view.resize();
    const box = canvas.getBoundingClientRect();
    shaft?.resize(Math.max(1, box.width), Math.max(1, box.height), Math.min(2, window.devicePixelRatio || 1));
  }

  // The 3D shaft is its own download. If the browser takes its graphics away mid-climb, the flat shaft comes back and 3D restores on recovery.
  const backdrop = 'WebGL2RenderingContext' in window ? options.backdrop ?? null : null;
  let shaft: Shaft3d | null = null;
  const closeBackdrop = backdrop && attachBackdrop(backdrop, async () => {
    const { Shaft3d } = await import('./shaft3d.ts');
    return Shaft3d.open(backdrop);
  }, renderer => {
    shaft = renderer;
    view.bare = renderer !== null;
    if (renderer) resize();
  }, error => console.warn(error));

  const visibility = watchVisibility({
    pauseOnBlur: true,
    onHiddenChange: hidden => {
      if (hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        keys.clear();
        pointers.clear();
        if (phase === 'climbing') paused = true;
        return;
      }
      last = 0;
      if (!disposed && !frame) frame = requestAnimationFrame(tick);
    },
    onBlur: () => {
      keys.clear();
      pointers.clear();
      if (phase === 'climbing') paused = true;
    },
  });

  const posesLoader = createAssetLoader(() => loadPoses(), {
    onState: state => { poseStatus = state.status; },
  });
  posesLoader.start();

  canvas.style.touchAction = 'none';
  window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup); window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', pointerdown); canvas.addEventListener('pointermove', pointermove); canvas.addEventListener('pointerup', pointerup); canvas.addEventListener('pointercancel', pointerup);
  const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  watcher?.observe(canvas);
  fresh(); view.resize();
  if (!visibility.isHidden()) frame = requestAnimationFrame(tick);

  return {
    again: fresh,
    pause: setPaused,
    recast(next) { look = next; },
    dispose() {
      disposed = true;
      closeBackdrop?.();
      visibility.dispose();
      posesLoader.dispose();
      cancelAnimationFrame(frame); frame = 0; watcher?.disconnect();
      window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', pointerdown); canvas.removeEventListener('pointermove', pointermove); canvas.removeEventListener('pointerup', pointerup); canvas.removeEventListener('pointercancel', pointerup);
    },
  };
}


