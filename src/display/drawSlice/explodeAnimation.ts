// The active view mode's animation: its timing, and the frame loop that runs
// it. Shared by the slice views (drawSlice.ts) and Combo View (comboView.ts).

// One cycle, in ms: hold the closed cube, expand into the open row, hold it,
// contract back into the cube; then again. The selected slab's halo fades in
// over the last ACTIVE_HALO_FADE of the expansion, and out over the
// contraction.
export const ACTIVE_HOLD_CLOSED = 800;
export const ACTIVE_EXPAND = 1200;
export const ACTIVE_HOLD_OPEN = 5000;
export const ACTIVE_CONTRACT = 300;
export const ACTIVE_HALO_FADE = 300;
export const ACTIVE_CYCLE = ACTIVE_HOLD_CLOSED + ACTIVE_EXPAND + ACTIVE_HOLD_OPEN + ACTIVE_CONTRACT;

// Where the slabs are: the animation's phase ('static' when not animating),
// the explode fraction f (0: closed, the slabs touching; 1: open) and the
// selected slab's halo opacity.
export interface ExplodePose {
  phase: 'static' | 'closed' | 'expand' | 'open' | 'contract';
  f: number;
  halo: number;
}

const easeInOut = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;

// The pose `ms` after the animation started.
export const explodeAt = (ms: number): ExplodePose => {
  let t = ms % ACTIVE_CYCLE;
  if (t < ACTIVE_HOLD_CLOSED) return { phase: 'closed', f: 0, halo: 0 };
  t -= ACTIVE_HOLD_CLOSED;
  if (t < ACTIVE_EXPAND) {
    const fade = Math.min(ACTIVE_HALO_FADE, ACTIVE_EXPAND);
    return { phase: 'expand', f: easeInOut(t / ACTIVE_EXPAND), halo: Math.max(0, (t - (ACTIVE_EXPAND - fade)) / fade) };
  }
  t -= ACTIVE_EXPAND;
  if (t < ACTIVE_HOLD_OPEN) return { phase: 'open', f: 1, halo: 1 };
  t -= ACTIVE_HOLD_OPEN;
  const u = t / ACTIVE_CONTRACT;
  return { phase: 'contract', f: 1 - easeInOut(u), halo: 1 - u };
};

export interface AnimationLoop {
  // Starts the loop from 0 (if it isn't running already) or stops it.
  sync(running: boolean): void;
  // The ms since the loop started, or null when it isn't running.
  elapsed(): number | null;
}

// A requestAnimationFrame loop calling onFrame(ms since it started).
export const createAnimationLoop = (onFrame: (ms: number) => void): AnimationLoop => {
  let startedAt: number | null = null;
  let rafId = 0;
  const elapsed = () => (startedAt === null ? null : performance.now() - startedAt);
  const step = () => {
    const ms = elapsed();
    if (ms === null) return;
    onFrame(ms);
    rafId = requestAnimationFrame(step);
  };
  const sync = (running: boolean) => {
    if (running === (startedAt !== null)) return;
    if (running) {
      startedAt = performance.now();
      rafId = requestAnimationFrame(step);
    } else {
      cancelAnimationFrame(rafId);
      startedAt = null;
    }
  };
  return { sync, elapsed };
};
