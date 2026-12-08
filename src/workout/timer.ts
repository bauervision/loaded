import type { TimerState } from "./types";

/**
 * Elapsed time derives from persisted timestamps, never from interval ticks,
 * so sleep, reload and PWA reopen recover correctly.
 */
export function elapsedMs(timer: TimerState, now: number): number {
  const running =
    timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince);
  return timer.accumulatedMs + running;
}

export const startTimer = (now: number, visible: boolean): TimerState => ({
  visible,
  accumulatedMs: 0,
  runningSince: now,
});

export function pauseTimer(timer: TimerState, now: number): TimerState {
  if (timer.runningSince === null) return timer;
  return { ...timer, accumulatedMs: elapsedMs(timer, now), runningSince: null };
}

export function resumeTimer(timer: TimerState, now: number): TimerState {
  if (timer.runningSince !== null) return timer;
  return { ...timer, runningSince: now };
}

export const setTimerVisible = (
  timer: TimerState,
  visible: boolean,
): TimerState => (timer.visible === visible ? timer : { ...timer, visible });

export function formatElapsed(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
