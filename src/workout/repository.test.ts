import { describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../calculator";
import { currentOccurrence, currentRound, roundKeyOf } from "./engine";
import { WorkoutRepository } from "./repository";
import { KEYS, memoryStore, type KeyValueStore } from "./storage";
import { newDraft } from "./templates";
import type { WorkoutSession } from "./types";

function setup(store = memoryStore(), start = 1_000) {
  let now = start;
  let n = 0;
  const repo = new WorkoutRepository(store, {
    now: () => now,
    id: (p) => `${p}_${++n}`,
  });
  return {
    store,
    repo,
    tick: (ms: number) => (now += ms),
    reopen: () =>
      new WorkoutRepository(store, {
        now: () => now,
        id: (p) => `${p}_r${++n}`,
      }),
  };
}

function withWorkout(env = setup()) {
  const draft = {
    ...newDraft("superset", env.repo.getState().exercises),
    name: "Push",
  };
  const saved = env.repo.saveTemplate(draft, "new");
  if (!("template" in saved)) throw new Error("save failed");
  expect(env.repo.startWorkout(saved.template.id)).toBeNull();
  return { ...env, template: saved.template };
}

const active = (repo: WorkoutRepository) =>
  repo.getState().active as WorkoutSession;

describe("seeding and library persistence", () => {
  it("seeds once and never re-seeds after edits or deletion", () => {
    const { repo, store, reopen } = setup();
    expect(repo.getState().exercises).toHaveLength(34);
    repo.getState().exercises.forEach((e) => repo.removeExercise(e.id));
    expect(repo.getState().exercises).toHaveLength(0);
    expect(reopen().getState().exercises).toHaveLength(0);
    expect(JSON.parse(store.data[KEYS.exercises]).data).toEqual([]);
  });
  it("persists created and edited exercises", () => {
    const { repo, reopen } = setup();
    expect(
      repo.addExercise({ name: "Face Pull", equipment: "Other" }),
    ).toBeNull();
    expect(repo.addExercise({ name: "face pull", equipment: "Other" })).toMatch(
      /exists/,
    );
    const id = repo.getState().exercises.at(-1)!.id;
    repo.editExercise(id, {
      name: "Cable Face Pull",
      equipment: "Other",
      notes: "rope",
    });
    expect(reopen().getState().exercises.at(-1)).toMatchObject({
      name: "Cable Face Pull",
      notes: "rope",
    });
  });
  it("restores missing starter exercises only on request", () => {
    const { repo } = setup();
    repo.removeExercise(repo.getState().exercises[0].id);
    repo.restoreStarterExercises();
    expect(repo.getState().exercises).toHaveLength(34);
  });
  it("leaves calculator preferences untouched", () => {
    const store = memoryStore({
      [STORAGE_KEY]: '{"barEnabled":false,"plateMode":"singles"}',
    });
    withWorkout(setup(store));
    expect(store.data[STORAGE_KEY]).toBe(
      '{"barEnabled":false,"plateMode":"singles"}',
    );
  });
});

describe("templates and sessions", () => {
  it("rejects starting a second workout while one is active", () => {
    const { repo, template } = withWorkout();
    expect(repo.startWorkout(template.id)).toMatch(/active workout/);
  });
  it("recovers the active session and its progress after reload", () => {
    const { repo, reopen, tick } = withWorkout();
    const first = currentOccurrence(active(repo))!;
    tick(30_000);
    repo.completeOccurrence(first.id, { reps: 7, weight: 95 });
    tick(60_000);
    const again = reopen();
    const s = active(again);
    expect(s.occurrences[0]).toMatchObject({
      status: "completed",
      actualReps: 7,
      actualWeight: 95,
    });
    expect(currentOccurrence(s)!.id).not.toBe(first.id);
    expect(s.timer.runningSince).toBe(1_000);
  });
  it("persists timer pause/resume and visibility", () => {
    const { repo, reopen, tick } = withWorkout();
    tick(10_000);
    repo.pauseTimer();
    repo.setTimerVisible(false);
    const s = active(reopen());
    expect(s.timer).toEqual({
      visible: false,
      accumulatedMs: 10_000,
      runningSince: null,
    });
  });
  it("ignores rapid repeated completion taps", () => {
    const { repo, store } = withWorkout();
    const id = currentOccurrence(active(repo))!.id;
    const results = Array.from({ length: 5 }, () =>
      repo.completeOccurrence(id, { reps: 5, weight: 5 }),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    const saved = JSON.parse(store.data[KEYS.active]).data;
    expect(
      saved.occurrences.filter(
        (o: { status: string }) => o.status === "completed",
      ),
    ).toHaveLength(1);
    const key = roundKeyOf(currentOccurrence(active(repo))!);
    const entries = Object.fromEntries(
      currentRound(active(repo)).map((o) => [o.id, { reps: 1, weight: 1 }]),
    );
    expect(repo.completeRound(key, entries)).not.toBeNull();
    expect(repo.completeRound(key, entries)).toBeNull();
  });
  it("archives completed sessions to history and clears the active slot", () => {
    const { repo, reopen } = withWorkout();
    let s = active(repo);
    while (s && s.status === "active") {
      repo.skipBlock(currentOccurrence(s)!.blockId);
      s = active(repo);
    }
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().history).toHaveLength(1);
    expect(reopen().getState().history[0].status).toBe("completed");
  });
  it("ends early with confirmation-level action, keeping the record", () => {
    const { repo } = withWorkout();
    const result = repo.endWorkout();
    expect(result?.status).toBe("ended");
    expect(repo.getState().history[0].id).toBe(result!.id);
  });
});

describe("storage robustness", () => {
  it("backs up corrupt data, keeps valid items and reports it", () => {
    const store = memoryStore({
      [KEYS.templates]: JSON.stringify({
        schema: 1,
        revision: 4,
        savedAt: 1,
        data: [{ bogus: true }],
      }),
      [KEYS.active]: "{not json",
    });
    const { repo } = setup(store);
    expect(repo.getState().templates).toEqual([]);
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().notices.length).toBe(2);
    expect(
      Object.keys(store.data).filter((k) => k.includes(".corrupt.")),
    ).toHaveLength(2);
    expect(store.data[KEYS.active]).toBe("{not json"); // not silently erased
  });
  it("does not re-seed a corrupt library", () => {
    const { repo } = setup(memoryStore({ [KEYS.exercises]: "garbage" }));
    expect(repo.getState().exercises).toEqual([]);
  });
  it("surfaces write failures and keeps changes on screen", () => {
    const base = memoryStore();
    let failing = false;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failing) {
          const e = new Error("full");
          e.name = "QuotaExceededError";
          throw e;
        }
        base.setItem(k, v);
      },
    };
    const { repo } = setup(store as never);
    failing = true;
    expect(
      repo.addExercise({ name: "Sled Push", equipment: "Other" }),
    ).toBeNull();
    expect(repo.getState().exercises.at(-1)!.name).toBe("Sled Push");
    expect(repo.getState().notices.at(-1)).toMatchObject({
      kind: "error",
      text: expect.stringMatching(/storage is full/),
    });
  });
  it("never overwrites newer data written by another tab", () => {
    const store = memoryStore();
    const a = setup(store).repo;
    const b = setup(store).repo;
    b.addExercise({ name: "From Tab B", equipment: "Other" });
    a.addExercise({ name: "From Tab A", equipment: "Other" });
    const names = a.getState().exercises.map((e) => e.name);
    expect(names).toContain("From Tab B");
    expect(names).not.toContain("From Tab A");
    expect(a.getState().notices.at(-1)!.kind).toBe("info");
    expect(
      JSON.parse(store.data[KEYS.exercises]).data.map(
        (e: { name: string }) => e.name,
      ),
    ).toContain("From Tab B");
  });
  it("finishes archiving a completed session left in the active slot", () => {
    const { repo, store, reopen } = withWorkout();
    const ended = { ...active(repo), status: "ended" as const, finishedAt: 5 };
    store.data[KEYS.active] = JSON.stringify({
      schema: 1,
      revision: 99,
      savedAt: 1,
      data: ended,
    });
    const r = reopen();
    expect(r.getState().active).toBeNull();
    expect(r.getState().history.map((s) => s.id)).toEqual([ended.id]);
  });
});
