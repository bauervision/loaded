/**
 * Unit and repository tests for starting and ending planned workouts:
 * snapshots, timing from timestamps, duplicate/conflict protection,
 * legacy coexistence, storage failure & retry, and history immutability.
 */
import { describe, expect, it } from "vitest";
import { mondayExample } from "./fixtures";
import {
  newPlanBlock,
  newPlannedWorkout,
  type CircuitBlock,
  type PlannedWorkout,
} from "./plan";
import {
  adjustPlannedBlockRounds,
  blockElapsedMs,
  blockRounds,
  endPlannedSession,
  formatDurationSentence,
  formatDurationWords,
  isPlannedSessionRecord,
  itemTimerElapsedMs,
  plannedElapsedMs,
  resetPlannedItemTimer,
  setPlannedBlockIndex,
  startPlannedItemTimer,
  startPlannedSession,
  stopPlannedItemTimer,
  type PlannedSession,
} from "./plannedSession";
import { isPlannedSession } from "./planSchema";
import { WorkoutRepository } from "./repository";
import { KEYS, memoryStore, type KeyValueStore } from "./storage";
import { newDraft } from "./templates";
import { formatElapsed } from "./timer";

function setup(store: KeyValueStore = memoryStore(), start = 10_000) {
  let now = start;
  let n = 0;
  const make = () =>
    new WorkoutRepository(store, {
      now: () => now,
      id: (p) => `${p}_${++n}`,
    });
  return {
    store,
    repo: make(),
    reopen: make,
    now: () => now,
    tick: (ms: number) => (now += ms),
  };
}

function savePlanned(
  repo: WorkoutRepository,
  draft: PlannedWorkout = { ...mondayExample(), id: "" },
) {
  const res = repo.savePlanned(draft);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.workout;
}

describe("plannedSession pure model and formatting", () => {
  it("snapshots blocks deeply and allows outlined workouts with incomplete targets", () => {
    const outline: PlannedWorkout = {
      ...newPlannedWorkout(1_000),
      id: "pw_outline",
      name: "Quick Outline",
      blocks: [newPlanBlock("circuit", (p) => `${p}_1`)],
    };
    const session = startPlannedSession(outline, 5_000, "pses_1");
    expect(session).toMatchObject({
      id: "pses_1",
      format: "planned",
      plannedWorkoutId: "pw_outline",
      name: "Quick Outline",
      status: "active",
      startedAt: 5_000,
    });
    expect(session.finishedAt).toBeUndefined();
    expect(isPlannedSession(session)).toBe(true);
    // Mutating the source outline never mutates the session snapshot.
    outline.name = "Changed";
    outline.blocks[0].name = "Mutated";
    expect(session.name).toBe("Quick Outline");
    expect(session.blocks[0].name).toBe("Circuit");
  });

  it("derives elapsed time from persisted timestamps and freezes on end", () => {
    const session = startPlannedSession(mondayExample(), 10_000, "pses_1");
    expect(plannedElapsedMs(session, 10_000)).toBe(0);
    expect(plannedElapsedMs(session, 5_000)).toBe(0); // clock skew clamped
    expect(plannedElapsedMs(session, 10_000 + 2_292_000)).toBe(2_292_000);
    expect(formatElapsed(plannedElapsedMs(session, 10_000 + 2_292_000))).toBe(
      "38:12",
    );
    expect(formatElapsed(plannedElapsedMs(session, 10_000 + 3_725_000))).toBe(
      "1:02:05",
    );

    const ended = endPlannedSession(session, 10_000 + 2_292_000);
    expect(ended.status).toBe("ended");
    expect(ended.finishedAt).toBe(2_302_000);
    // Calling end again or checking much later preserves the exact recorded end timestamp.
    expect(endPlannedSession(ended, 9_999_999)).toBe(ended);
    expect(plannedElapsedMs(ended, 9_999_999)).toBe(2_292_000);
  });

  it("formats duration sentences cleanly across seconds, minutes, and hours", () => {
    expect(formatDurationWords(0)).toBe("0 seconds");
    expect(formatDurationWords(1_000)).toBe("1 second");
    expect(formatDurationWords(45_900)).toBe("45 seconds");
    expect(formatDurationWords(60_000)).toBe("1 minute");
    expect(formatDurationSentence(38 * 60_000 + 12_000)).toBe(
      "You worked out for 38 minutes, 12 seconds.",
    );
    expect(formatDurationSentence(3_600_000)).toBe(
      "You worked out for 1 hour.",
    );
    expect(formatDurationSentence(3_661_000)).toBe(
      "You worked out for 1 hour, 1 minute, 1 second.",
    );
    expect(formatDurationSentence(2 * 3_600_000 + 5_000)).toBe(
      "You worked out for 2 hours, 0 minutes, 5 seconds.",
    );
  });

  it("validates planned sessions defensively in planSchema", () => {
    const active = startPlannedSession(mondayExample(), 1_000, "pses_1");
    expect(isPlannedSession(active)).toBe(true);
    expect(isPlannedSession(endPlannedSession(active, 5_000))).toBe(true);
    // Active with finishedAt is invalid; ended without finishedAt is invalid.
    expect(isPlannedSession({ ...active, finishedAt: 2_000 })).toBe(false);
    expect(isPlannedSession({ ...active, status: "ended" })).toBe(false);
    expect(isPlannedSession({ ...active, name: "   " })).toBe(false);
    // Legacy planned session without blockStats stays valid.
    const legacy = { ...active };
    delete legacy.blockStats;
    expect(isPlannedSession(legacy)).toBe(true);
  });

  it("tracks independent per-circuit timers and rounds across switches, revisits, and end", () => {
    const workout = mondayExample(); // 4 blocks
    const s0 = startPlannedSession(workout, 10_000, "pses_1");
    expect(s0.blockStats).toHaveLength(4);
    expect(blockElapsedMs(s0, 0, 10_000 + 300_000)).toBe(300_000);
    expect(blockElapsedMs(s0, 1, 10_000 + 300_000)).toBe(0);

    // Log 3 rounds in Circuit 1, then advance to Circuit 2 at +5m.
    let s = adjustPlannedBlockRounds(s0, 0, 1);
    s = adjustPlannedBlockRounds(s, 0, 2);
    expect(blockRounds(s, 0)).toBe(3);
    // Decrement clamps at 0.
    expect(blockRounds(adjustPlannedBlockRounds(s, 1, -1), 1)).toBe(0);

    const t1 = 10_000 + 5 * 60_000;
    s = setPlannedBlockIndex(s, 1, t1);
    expect(s.currentBlockIndex).toBe(1);
    expect(blockElapsedMs(s, 0, t1 + 120_000)).toBe(5 * 60_000);
    expect(blockElapsedMs(s, 1, t1 + 120_000)).toBe(2 * 60_000);

    // Log 4 rounds on Circuit 2, step back to Circuit 1 at +2m, spend +1m, then end.
    s = adjustPlannedBlockRounds(s, 1, 4);
    const t2 = t1 + 2 * 60_000;
    s = setPlannedBlockIndex(s, 0, t2);
    const tEnd = t2 + 1 * 60_000;
    const ended = endPlannedSession(s, tEnd);

    expect(blockElapsedMs(ended, 0, tEnd + 999_999)).toBe(6 * 60_000);
    expect(blockElapsedMs(ended, 1, tEnd + 999_999)).toBe(2 * 60_000);
    expect(blockElapsedMs(ended, 2, tEnd + 999_999)).toBe(0);
    expect(blockRounds(ended, 0)).toBe(3);
    expect(blockRounds(ended, 1)).toBe(4);
    expect(plannedElapsedMs(ended, tEnd + 999_999)).toBe(8 * 60_000);
    expect(ended.blockStats?.every((t) => t.activeSince === null)).toBe(true);
    expect(isPlannedSession(ended)).toBe(true);
  });
});

describe("planned workout sessions in WorkoutRepository", () => {
  it("starts a planned workout, leaves template & schedule untouched, and survives reload", () => {
    const store = memoryStore();
    const { repo, reopen, tick } = setup(store, 100_000);
    const workout = savePlanned(repo);
    repo.setDay("mon", { status: "active", workoutId: workout.id });
    const plannedBefore = store.data[KEYS.planned];
    const scheduleBefore = store.data[KEYS.schedule];

    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.session.id).toBeTruthy();
    expect(started.session.startedAt).toBe(100_000);
    expect(store.data[KEYS.planned]).toBe(plannedBefore);
    expect(store.data[KEYS.schedule]).toBe(scheduleBefore);

    // Simulated reload after 15m 30s away.
    tick(15 * 60_000 + 30_000);
    const reloaded = reopen();
    const active = reloaded.getState().active;
    expect(active && isPlannedSessionRecord(active)).toBe(true);
    if (!active || !isPlannedSessionRecord(active)) return;
    expect(active.id).toBe(started.session.id);
    expect(plannedElapsedMs(active, 100_000 + 15 * 60_000 + 30_000)).toBe(
      930_000,
    );
  });

  it("allows starting an outlined workout with zero blocks or unset targets", () => {
    const { repo } = setup();
    const outline = savePlanned(repo, {
      ...newPlannedWorkout(0),
      id: "",
      name: "Empty Outline",
      blocks: [],
    });
    const res = repo.startPlannedWorkout(outline.id);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.session.blocks).toEqual([]);
  });

  it("prevents duplicate sessions on repeated Start taps and competing starts", () => {
    const store = memoryStore();
    const { repo } = setup(store);
    const first = savePlanned(repo, { ...mondayExample(), id: "", name: "A" });
    const second = savePlanned(repo, { ...mondayExample(), id: "", name: "B" });

    const r1 = repo.startPlannedWorkout(first.id);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const rawActive = store.data[KEYS.active];

    // Duplicate tap on same workout returns existing active session without rewriting storage.
    const r2 = repo.startPlannedWorkout(first.id);
    expect(r2).toEqual({ ok: false, reason: "active", existing: r1.session });
    expect(store.data[KEYS.active]).toBe(rawActive);

    // Starting a second planned workout returns existing active session.
    const r3 = repo.startPlannedWorkout(second.id);
    expect(r3).toEqual({ ok: false, reason: "active", existing: r1.session });

    // Starting a legacy template while a planned workout is active is blocked.
    const tplRes = repo.saveTemplate(
      { ...newDraft("superset", repo.getState().exercises), name: "Legacy" },
      "new",
    );
    if (!("template" in tplRes)) throw new Error("template save failed");
    expect(repo.startWorkout(tplRes.template.id)).toMatch(/active workout/);
  });

  it("prevents starting a planned workout while a legacy session is active", () => {
    const { repo } = setup();
    const planned = savePlanned(repo);
    const tplRes = repo.saveTemplate(
      { ...newDraft("superset", repo.getState().exercises), name: "Legacy" },
      "new",
    );
    if (!("template" in tplRes)) throw new Error("template save failed");
    expect(repo.startWorkout(tplRes.template.id)).toBeNull();

    const res = repo.startPlannedWorkout(planned.id);
    expect(res.ok).toBe(false);
    if (res.ok || res.reason !== "active") throw new Error("expected active");
    expect(isPlannedSessionRecord(res.existing)).toBe(false);
    expect(res.existing.name).toBe("Legacy");
  });

  it("ends once, records exact duration, clears active slot, and survives reload", () => {
    const { repo, reopen, tick } = setup(memoryStore(), 50_000);
    const workout = savePlanned(repo);
    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    tick(38 * 60_000 + 12_000);
    const ended = repo.endPlannedWorkout();
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(ended.session.finishedAt).toBe(50_000 + 38 * 60_000 + 12_000);
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().history).toHaveLength(1);

    // Second end call is a no-op; never creates a second history entry.
    tick(60_000);
    expect(repo.endPlannedWorkout()).toEqual({ ok: false, reason: "none" });
    expect(repo.getState().history).toHaveLength(1);

    // Reloading never resurrects the active workout and keeps history intact.
    const afterReload = reopen().getState();
    expect(afterReload.active).toBeNull();
    expect(afterReload.history).toHaveLength(1);
    const saved = afterReload.history[0];
    expect(isPlannedSessionRecord(saved)).toBe(true);
    if (isPlannedSessionRecord(saved)) {
      expect(plannedElapsedMs(saved, 999_999_999)).toBe(38 * 60_000 + 12_000);
      // Legacy prefill lookup ignores planned sessions (no fabricated sets).
      expect(reopen().sessions()).toEqual([]);
    }
  });

  it("does not appear started when Start persistence fails", () => {
    const base = memoryStore();
    let failWrites = false;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failWrites && k === KEYS.active) {
          const e = new Error("full");
          e.name = "QuotaExceededError";
          throw e;
        }
        base.setItem(k, v);
      },
    };
    const { repo } = setup(store);
    const workout = savePlanned(repo);
    failWrites = true;
    const res = repo.startPlannedWorkout(workout.id);
    expect(res.ok).toBe(false);
    expect(res.ok || res.reason).toBe("failed");
    expect(repo.getState().active).toBeNull();
    expect(base.data[KEYS.active]).toBeUndefined();
    expect(repo.getState().notices.at(-1)?.kind).toBe("error");
  });

  it("preserves original end timestamp on failed history write and completes cleanly on Retry", () => {
    const base = memoryStore();
    let failKey: string | null = null;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failKey && k === failKey) throw new Error("disk full");
        base.setItem(k, v);
      },
    };
    const { repo, reopen, tick } = setup(store, 1_000);
    const workout = savePlanned(repo);
    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);

    // End at +120s while history write fails.
    tick(120_000);
    failKey = KEYS.history;
    const failedEnd = repo.endPlannedWorkout();
    expect(failedEnd.ok).toBe(false);
    if (failedEnd.ok || failedEnd.reason !== "failed")
      throw new Error("expected failed");
    expect(failedEnd.session.finishedAt).toBe(121_000);
    // Not claimed completed in history yet.
    expect(repo.getState().history).toHaveLength(0);
    expect(repo.getState().active?.status).toBe("ended");

    // Clock advances 5 more minutes before Retry; original end timestamp must stay 121_000.
    tick(300_000);
    failKey = null;
    const retried = repo.endPlannedWorkout();
    expect(retried.ok).toBe(true);
    if (!retried.ok) return;
    expect(retried.session.finishedAt).toBe(121_000);
    expect(plannedElapsedMs(retried.session, 999_999)).toBe(120_000);
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().history).toHaveLength(1);

    const reloaded = reopen().getState();
    expect(reloaded.active).toBeNull();
    expect(reloaded.history).toHaveLength(1);
    expect(reloaded.history[0].finishedAt).toBe(121_000);
  });

  it("does not duplicate history if clearing active fails and Retry runs later", () => {
    const base = memoryStore();
    let failActiveClear = false;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failActiveClear && k === KEYS.active) throw new Error("disk full");
        base.setItem(k, v);
      },
    };
    const { repo, reopen, tick } = setup(store, 1_000);
    const workout = savePlanned(repo);
    expect(repo.startPlannedWorkout(workout.id).ok).toBe(true);

    tick(90_000);
    failActiveClear = true;
    const first = repo.endPlannedWorkout();
    expect(first.ok).toBe(false);
    // History already has 1 entry; active still held for retry.
    expect(repo.getState().history).toHaveLength(1);
    expect(repo.getState().active?.status).toBe("ended");

    // Retry via retryUnsaved after another 10 minutes: no duplicate history, same end time!
    tick(600_000);
    failActiveClear = false;
    expect(repo.retryUnsaved()).toBe("ok");
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().history).toHaveLength(1);
    expect(repo.getState().history[0].finishedAt).toBe(91_000);
    expect(reopen().getState().active).toBeNull();
  });

  it("enforces cross-tab start and end consistency without duplicate sessions", () => {
    const store = memoryStore();
    const tabA = setup(store, 1_000);
    const workoutA = savePlanned(tabA.repo, {
      ...mondayExample(),
      id: "",
      name: "Monday Strength",
    });
    const workoutB = savePlanned(tabA.repo, {
      ...mondayExample(),
      id: "",
      name: "Tuesday Cardio",
    });
    const tabB = setup(store, 2_000);

    // Tab B starts workoutA first; Tab A (stale revision) tries to start workoutB.
    const bStart = tabB.repo.startPlannedWorkout(workoutA.id);
    expect(bStart.ok).toBe(true);
    if (!bStart.ok) return;

    const aStart = tabA.repo.startPlannedWorkout(workoutB.id);
    expect(aStart).toEqual({
      ok: false,
      reason: "active",
      existing: bStart.session,
    });
    expect(tabA.repo.getState().active?.id).toBe(bStart.session.id);

    // Now both tabs know about bStart.session. Tab B ends it at +60s; Tab A tries to end at +120s.
    tabB.tick(60_000);
    const bEnd = tabB.repo.endPlannedWorkout();
    expect(bEnd.ok).toBe(true);
    if (!bEnd.ok) return;

    tabA.tick(120_000);
    const aEnd = tabA.repo.endPlannedWorkout();
    expect(aEnd.ok).toBe(true);
    if (!aEnd.ok) return;
    expect(aEnd.fromOtherTab).toBe(true);
    expect(aEnd.session.finishedAt).toBe(bEnd.session.finishedAt);
    expect(tabA.repo.getState().active).toBeNull();
    expect(tabA.repo.getState().history).toHaveLength(1);
    expect(JSON.parse(store.data[KEYS.history]).data).toHaveLength(1);
  });

  it("keeps active and completed snapshots immutable across workout edits and exercise renames", () => {
    const { repo, reopen, tick } = setup(memoryStore(), 10_000);
    const workout = savePlanned(repo);
    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);

    // Rename exercise in library and edit the reusable workout while session is active.
    const press = repo
      .getState()
      .exercises.find((e) => e.id === "seed_6_overhead-press")!;
    repo.updateExercise(press.id, {
      name: "Strict Overhead Press",
      equipment: press.equipment,
      category: press.category,
    });
    repo.savePlanned({
      ...workout,
      name: "Renamed Strength Plan",
      blocks: [],
    });

    // Active session keeps original workout name, blocks, and exercise name.
    const active = repo.getState().active as PlannedSession;
    expect(active.name).toBe("Strength Training");
    expect(active.blocks).toHaveLength(4);
    expect((active.blocks[0] as CircuitBlock).items[0].exercise.name).toBe(
      "Military Press",
    );

    // End workout, then rename another exercise and delete the planned workout.
    tick(45_000);
    const ended = repo.endPlannedWorkout();
    expect(ended.ok).toBe(true);
    const bench = repo
      .getState()
      .exercises.find((e) => e.id === "seed_1_bench-press")!;
    repo.updateExercise(bench.id, {
      name: "Flat Barbell Bench",
      equipment: bench.equipment,
      category: bench.category,
    });
    repo.deletePlanned(workout.id);

    // Completed history snapshot survives reload completely unchanged.
    const saved = reopen().getState().history[0] as PlannedSession;
    expect(saved.name).toBe("Strength Training");
    expect(saved.blocks).toHaveLength(4);
    expect(
      (saved.blocks[0] as CircuitBlock).items.map((x) => x.exercise.name),
    ).toEqual([
      "Military Press",
      "Bench Press",
      "Bent-over Row",
      "Tricep Pull Down",
    ]);
  });

  it("persists per-circuit timers and rounds across reload in WorkoutRepository", () => {
    const store = memoryStore();
    const { repo, reopen, tick } = setup(store, 20_000);
    const workout = savePlanned(repo);
    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);

    tick(6 * 60_000);
    repo.adjustPlannedRounds(0, 1);
    repo.adjustPlannedRounds(0, 1);
    repo.setPlannedBlock(1);
    tick(4 * 60_000);
    repo.adjustPlannedRounds(1, 1);

    const reloaded = reopen();
    const active = reloaded.getState().active as PlannedSession;
    expect(active.currentBlockIndex).toBe(1);
    expect(blockElapsedMs(active, 0, 20_000 + 10 * 60_000)).toBe(6 * 60_000);
    expect(blockElapsedMs(active, 1, 20_000 + 10 * 60_000)).toBe(4 * 60_000);
    expect(blockRounds(active, 0)).toBe(2);
    expect(blockRounds(active, 1)).toBe(1);

    const ended = reloaded.endPlannedWorkout();
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(blockElapsedMs(ended.session, 0, 999_999)).toBe(6 * 60_000);
    expect(blockElapsedMs(ended.session, 1, 999_999)).toBe(4 * 60_000);
  });

  it("tracks optional per-exercise timers across start, reload, stop, reset, and session end", () => {
    const store = memoryStore();
    const { repo, reopen, tick } = setup(store, 50_000);
    const base = mondayExample();
    const cardioBlock = base.blocks[2];
    if (cardioBlock.kind !== "cardio") throw new Error("expected cardio block");
    cardioBlock.items[0] = {
      ...cardioBlock.items[0],
      target: { kind: "reps", reps: 120 },
      trackTime: true,
    };
    const workout = savePlanned(repo, { ...base, id: "" });

    const started = repo.startPlannedWorkout(workout.id);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.session.itemTimers).toHaveLength(1);
    const itemId = started.session.itemTimers![0].itemId;
    expect(started.session.itemTimers![0].goalLabel).toBe("120 reps");

    // Start exercise timer, advance 12m, reload, stop at 15m.
    repo.startItemTimer(itemId);
    tick(12 * 60_000);
    const reloaded = reopen();
    const active = reloaded.getState().active as PlannedSession;
    expect(
      itemTimerElapsedMs(active.itemTimers![0], active, 50_000 + 12 * 60_000),
    ).toBe(12 * 60_000);

    tick(3 * 60_000);
    reloaded.stopItemTimer(itemId);
    const stopped = reloaded.getState().active as PlannedSession;
    expect(stopped.itemTimers![0].status).toBe("done");
    expect(
      itemTimerElapsedMs(stopped.itemTimers![0], stopped, 999_999_999),
    ).toBe(15 * 60_000);

    // Pure reset returns to idle 00:00, and ending a running timer freezes it cleanly.
    const reset = resetPlannedItemTimer(stopped, itemId);
    expect(reset.itemTimers![0]).toMatchObject({
      status: "idle",
      accumulatedMs: 0,
      runningSince: null,
    });
    const runningAgain = startPlannedItemTimer(reset, itemId, 1_000_000);
    const endedRunning = endPlannedSession(runningAgain, 1_000_000 + 45_000);
    expect(endedRunning.itemTimers![0]).toMatchObject({
      status: "done",
      accumulatedMs: 45_000,
      runningSince: null,
    });
    expect(isPlannedSession(endedRunning)).toBe(true);
    expect(
      stopPlannedItemTimer(runningAgain, itemId, 1_000_000 + 30_000)
        .itemTimers![0].accumulatedMs,
    ).toBe(30_000);
  });
});
