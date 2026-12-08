import { describe, expect, it } from "vitest";
import {
  completeOccurrence,
  completeRound,
  currentOccurrence,
  currentRound,
  endSession,
  nextOccurrence,
  performanceRecords,
  prefill,
  progress,
  roundKeyOf,
  skipBlock,
  startSession,
  summarize,
} from "./engine";
import { block, ex, template } from "./fixtures";
import type { WorkoutSession } from "./types";

const bench = ex("bench", "Bench Press");
const fly = ex("fly", "Dumbbell Fly");
const push = ex("push", "Push-up");
const squat = ex("squat", "Squat");

const chestDay = () =>
  startSession(
    template([
      block("s1", 3, [
        [bench, 8, 135],
        [fly, 12, 25],
        [push, 15, null],
      ]),
      block("s2", 2, [squat, bench]),
    ]),
    1000,
    "ses1",
  );

const order = (s: WorkoutSession) =>
  s.occurrences.map((o) => `${o.blockId}.${o.round}.${o.exercise.id}`);

const done = (s: WorkoutSession, reps = 10, weight = 100, t = 2000) =>
  completeOccurrence(s, currentOccurrence(s)!.id, { reps, weight }, t);

describe("occurrence generation", () => {
  it("orders supersets round by round, then the next block", () => {
    expect(order(chestDay())).toEqual([
      "s1.1.bench",
      "s1.1.fly",
      "s1.1.push",
      "s1.2.bench",
      "s1.2.fly",
      "s1.2.push",
      "s1.3.bench",
      "s1.3.fly",
      "s1.3.push",
      "s2.1.squat",
      "s2.1.bench",
      "s2.2.squat",
      "s2.2.bench",
    ]);
  });
  it("repeats a standard-set exercise for every set before advancing", () => {
    const s = startSession(
      template([block("a", 3, [squat]), block("b", 2, [bench])], "sets"),
      0,
      "x",
    );
    expect(order(s)).toEqual([
      "a.1.squat",
      "a.2.squat",
      "a.3.squat",
      "b.1.bench",
      "b.2.bench",
    ]);
  });
  it("keeps targets and snapshots per occurrence", () => {
    const first = chestDay().occurrences[0];
    expect(first).toMatchObject({
      targetReps: 8,
      targetWeight: 135,
      status: "pending",
      round: 1,
    });
    expect(first.exercise.name).toBe("Bench Press");
  });
  it("is independent of later template edits", () => {
    const t = template([block("s1", 1, [bench, fly])]);
    const s = startSession(t, 0, "x");
    t.blocks[0].exercises[0].exercise.name = "Renamed";
    t.blocks[0].rounds = 5;
    expect(s.occurrences).toHaveLength(2);
    expect(s.blocks[0].exercises[0].exercise.name).toBe("Bench Press");
  });
});

describe("set completed", () => {
  it("records actuals and advances exercise → round → block", () => {
    let s = chestDay();
    s = done(s, 8, 135);
    expect(s.occurrences[0]).toMatchObject({
      status: "completed",
      actualReps: 8,
      actualWeight: 135,
      completedAt: 2000,
    });
    expect(currentOccurrence(s)!.exercise.id).toBe("fly");
    expect(nextOccurrence(s)!.exercise.id).toBe("push");
    s = done(done(s));
    expect(currentOccurrence(s)).toMatchObject({
      round: 2,
      exercise: { id: "bench" },
    });
    for (let i = 0; i < 6; i++) s = done(s);
    expect(currentOccurrence(s)).toMatchObject({ blockId: "s2", round: 1 });
  });
  it("ignores repeated taps for an already completed occurrence", () => {
    let s = chestDay();
    const id = currentOccurrence(s)!.id;
    s = completeOccurrence(s, id, { reps: 8, weight: 135 }, 2000);
    const again = completeOccurrence(s, id, { reps: 1, weight: 1 }, 2001);
    expect(again).toBe(s);
    expect(s.occurrences.filter((o) => o.status === "completed")).toHaveLength(
      1,
    );
  });
  it("rejects invalid performance and non-current occurrences", () => {
    const s = chestDay();
    expect(done(s, -1)).toBe(s);
    expect(done(s, 1.5)).toBe(s);
    expect(done(s, 5, Number.NaN)).toBe(s);
    expect(
      completeOccurrence(s, s.occurrences[4].id, { reps: 1, weight: 1 }, 1),
    ).toBe(s);
  });
  it("permits zero reps and zero weight", () => {
    const s = done(chestDay(), 0, 0);
    expect(s.occurrences[0]).toMatchObject({
      actualReps: 0,
      actualWeight: 0,
      status: "completed",
    });
  });
  it("completes the workout after the last block and stops the timer", () => {
    let s = chestDay();
    for (let i = 0; i < 13; i++) s = done(s, 10, 50, 5000);
    expect(s.status).toBe("completed");
    expect(s.finishedAt).toBe(5000);
    expect(s.timer.runningSince).toBeNull();
    expect(s.timer.accumulatedMs).toBe(4000);
    expect(currentOccurrence(s)).toBeUndefined();
    const last = s.occurrences.at(-1)!.id;
    expect(completeOccurrence(s, last, { reps: 1, weight: 1 }, 6000)).toBe(s);
  });
});

describe("complete round", () => {
  const entries = (s: WorkoutSession, reps = 9, weight = 60) =>
    Object.fromEntries(currentRound(s).map((o) => [o.id, { reps, weight }]));

  it("records every exercise in the round and advances one round", () => {
    const s0 = chestDay();
    const s = completeRound(
      s0,
      roundKeyOf(currentOccurrence(s0)!),
      entries(s0),
      3000,
    );
    expect(
      s.occurrences
        .slice(0, 3)
        .every((o) => o.status === "completed" && o.actualReps === 9),
    ).toBe(true);
    expect(currentOccurrence(s)).toMatchObject({
      round: 2,
      exercise: { id: "bench" },
    });
  });
  it("preserves individually completed exercises in a partial round", () => {
    let s = done(chestDay(), 8, 135, 1500);
    const key = roundKeyOf(currentOccurrence(s)!);
    s = completeRound(s, key, entries(s, 3, 3), 3000);
    expect(s.occurrences[0]).toMatchObject({
      actualReps: 8,
      actualWeight: 135,
      completedAt: 1500,
    });
    expect(s.occurrences[1]).toMatchObject({
      actualReps: 3,
      completedAt: 3000,
    });
    expect(s.occurrences.filter((o) => o.status === "completed")).toHaveLength(
      3,
    );
  });
  it("is a no-op when repeated or stale (no duplicate records)", () => {
    const s0 = chestDay();
    const key = roundKeyOf(currentOccurrence(s0)!);
    const s1 = completeRound(s0, key, entries(s0), 3000);
    expect(completeRound(s1, key, entries(s0), 3001)).toBe(s1);
    expect(s1.occurrences.filter((o) => o.status === "completed")).toHaveLength(
      3,
    );
  });
  it("requires valid values for every remaining exercise", () => {
    const s0 = chestDay();
    const e = entries(s0);
    delete e[s0.occurrences[2].id];
    expect(completeRound(s0, roundKeyOf(s0.occurrences[0]), e, 1)).toBe(s0);
  });
  it("advances to the next block after the final round and finishes at the end", () => {
    let s = chestDay();
    for (let r = 0; r < 3; r++)
      s = completeRound(s, roundKeyOf(currentOccurrence(s)!), entries(s), 3000);
    expect(currentOccurrence(s)).toMatchObject({ blockId: "s2", round: 1 });
    for (let r = 0; r < 2; r++)
      s = completeRound(s, roundKeyOf(currentOccurrence(s)!), entries(s), 4000);
    expect(s.status).toBe("completed");
  });
});

describe("skip block", () => {
  it("marks remaining occurrences skipped, keeps records, advances", () => {
    let s = done(chestDay(), 8, 135);
    s = skipBlock(s, "s1", 2500);
    const s1 = s.occurrences.filter((o) => o.blockId === "s1");
    expect(s1[0]).toMatchObject({ status: "completed", actualReps: 8 });
    expect(
      s1
        .slice(1)
        .every((o) => o.status === "skipped" && o.actualReps === undefined),
    ).toBe(true);
    expect(currentOccurrence(s)!.blockId).toBe("s2");
    expect(skipBlock(s, "s1", 2600)).toBe(s);
  });
  it("completes the workout when skipping the last block", () => {
    let s = skipBlock(chestDay(), "s1", 2000);
    s = skipBlock(s, "s2", 2100);
    expect(s.status).toBe("completed");
    expect(summarize(s)).toEqual({ completed: 0, skipped: 13, totalReps: 0 });
  });
});

describe("records, prefill and summary", () => {
  it("tracks repeated occurrences of the same exercise separately", () => {
    let s = chestDay();
    for (let i = 0; i < 13; i++) s = done(s, i, 10 * i, 2000 + i);
    const benchRecords = performanceRecords(s).filter(
      (r) => r.exerciseId === "bench",
    );
    expect(benchRecords).toHaveLength(5);
    expect(
      new Set(benchRecords.map((r) => `${r.blockId}:${r.round}`)).size,
    ).toBe(5);
    expect(benchRecords[0]).toMatchObject({
      sessionId: "ses1",
      targetReps: 8,
      actualReps: 0,
      status: "completed",
    });
  });
  it("prefills from the latest completed occurrence, else targets", () => {
    let s = chestDay();
    expect(prefill([s], currentOccurrence(s)!)).toEqual({
      reps: 8,
      weight: 135,
    });
    expect(prefill([s], s.occurrences[2])).toEqual({ reps: 15, weight: 0 });
    s = done(s, 6, 140, 2000);
    const older = done(chestDay(), 5, 120, 1500);
    expect(prefill([older, s], s.occurrences[3])).toEqual({
      reps: 6,
      weight: 140,
    });
  });
  it("ends early with remaining work skipped and nothing fabricated", () => {
    let s = done(chestDay(), 8, 135, 2000);
    s = endSession(s, 9000);
    expect(s.status).toBe("ended");
    expect(summarize(s)).toEqual({ completed: 1, skipped: 12, totalReps: 8 });
    expect(
      performanceRecords(s)
        .filter((r) => r.status === "skipped")
        .every((r) => r.actualReps === null),
    ).toBe(true);
    expect(progress(s)).toEqual({ done: 13, total: 13 });
  });
});
