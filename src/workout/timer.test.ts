import { describe, expect, it } from "vitest";
import {
  elapsedMs,
  formatElapsed,
  pauseTimer,
  resumeTimer,
  setTimerVisible,
  startTimer,
} from "./timer";
import { parseReps, parseWeight } from "./validation";

describe("timer", () => {
  it("derives elapsed time from timestamps", () => {
    const t = startTimer(10_000, true);
    expect(elapsedMs(t, 10_000)).toBe(0);
    expect(elapsedMs(t, 75_000)).toBe(65_000);
    expect(elapsedMs(t, 5_000)).toBe(0); // clock moved backwards
  });
  it("pauses and resumes without losing time", () => {
    let t = startTimer(0, true);
    t = pauseTimer(t, 30_000);
    expect(elapsedMs(t, 999_999)).toBe(30_000);
    expect(pauseTimer(t, 40_000)).toBe(t);
    t = resumeTimer(t, 100_000);
    expect(resumeTimer(t, 110_000)).toBe(t);
    expect(elapsedMs(t, 160_000)).toBe(90_000);
  });
  it("recovers after a serialized reload (phone sleep / PWA reopen)", () => {
    const stored = JSON.parse(JSON.stringify(startTimer(1_000, true)));
    expect(elapsedMs(stored, 1_000 + 3_600_000 + 61_000)).toBe(3_661_000);
  });
  it("keeps tracking while hidden", () => {
    const t = setTimerVisible(startTimer(0, true), false);
    expect(t.visible).toBe(false);
    expect(elapsedMs(t, 5_000)).toBe(5_000);
  });
  it("formats mm:ss and h:mm:ss", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(65_900)).toBe("01:05");
    expect(formatElapsed(3_661_000)).toBe("1:01:01");
  });
});

describe("direct numeric input", () => {
  it("accepts whole non-negative reps including zero", () => {
    expect(parseReps("0")).toEqual({ ok: true, value: 0 });
    expect(parseReps(" 12 ")).toEqual({ ok: true, value: 12 });
    for (const bad of ["", "-1", "1.5", "abc", "1e3", "1001"])
      expect(parseReps(bad).ok).toBe(false);
  });
  it("accepts non-negative pounds without a low maximum", () => {
    expect(parseWeight("0")).toEqual({ ok: true, value: 0 });
    expect(parseWeight("2.5")).toEqual({ ok: true, value: 2.5 });
    expect(parseWeight("1205")).toEqual({ ok: true, value: 1205 });
    for (const bad of ["", "-5", "abc", "1.234", "Infinity", "NaN", "100001"])
      expect(parseWeight(bad).ok).toBe(false);
  });
});
