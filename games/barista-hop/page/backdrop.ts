import { attachWebGLContext } from '../../kit/page/resilience.ts';

/** Manages the 3D backdrop lifecycle: prevents stale in-flight mounts, falls back on loss, and restores on recovery. */
export function attachBackdrop<T extends { dispose(): void }>(
  canvas: EventTarget,
  open: () => Promise<T>,
  show: (renderer: T | null) => void,
  failed: (error: unknown) => void,
) {
  const handle = attachWebGLContext(canvas, {
    open,
    onChange: show,
    onError: failed,
  });
  return () => handle.dispose();
}
