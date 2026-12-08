/**
 * Renaming exercises: same identity and metadata, current names in reusable
 * workout views, captured names in sessions, no duplicate built-ins.
 */
import { describe, expect, it } from "vitest";
import { startSession } from "./engine";
import { block, ex, mondayExample, template } from "./fixtures";
import { missingSeeds, seedLibrary } from "./library";
import { migrateLibrary } from "./migrations";
import { currentPlannedNames, currentTemplateNames, nameIndex } from "./names";
import type { CardioBlock, PlannedWorkout, StrengthItem } from "./plan";
import { WorkoutRepository } from "./repository";
import { KEYS, META_KEY, memoryStore, type KeyValueStore } from "./storage";
import type { Exercise, WorkoutSession } from "./types";

const envelope = (data: unknown, revision = 3) =>
  JSON.stringify({ schema: 1, revision, savedAt: 1, data });

function setup<S extends KeyValueStore = ReturnType<typeof memoryStore>>(
  store: S = memoryStore() as unknown as S,
) {
  let n = 0;
  let now = 5_000;
  const make = () =>
    new WorkoutRepository(store, {
      now: () => (now += 10),
      id: (p) => `${p}_${++n}`,
    });
  return { store, repo: make(), reopen: make };
}

const find = (repo: WorkoutRepository, id: string) =>
  repo.getState().exercises.find((e) => e.id === id)!;

function rename(repo: WorkoutRepository, id: string, name: string) {
  const e = find(repo, id);
  return repo.updateExercise(id, {
    name,
    equipment: e.equipment,
    category: e.category,
    notes: e.notes,
  });
}

/** A finished session as stored in history. */
function completedSession(name: string): WorkoutSession {
  const s = startSession(
    template([block("b1", 1, [ex("seed_1_bench-press", name)])]),
    100,
    "ses_old",
  );
  return {
    ...s,
    status: "completed",
    finishedAt: 200,
    occurrences: s.occurrences.map((o) => ({
      ...o,
      status: "completed",
      actualReps: 8,
      actualWeight: 185,
      completedAt: 150,
    })),
  };
}

describe("renaming exercises", () => {
  it.each([
    ["built-in Strength", "seed_1_bench-press", "Flat Bench"],
    ["built-in Cardio", "seed_22_kicks-on-pads", "Pad Kicks"],
    ["built-in Mobility", "seed_34_calf-stretch", "Wall Calf Stretch"],
  ])("renames a %s exercise in place", (_, id, name) => {
    const { repo, reopen } = setup();
    const before = find(repo, id);
    expect(rename(repo, id, `  ${name}  `)).toEqual({ saved: "ok" });
    const after = find(reopen(), id);
    expect(after).toEqual({
      ...before,
      name,
      updatedAt: after.updatedAt,
    });
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
    expect(reopen().getState().exercises).toHaveLength(34);
  });

  it("renames custom exercises in every category, keeping metadata", () => {
    const { repo, reopen } = setup();
    for (const category of ["Strength", "Cardio", "Mobility"] as const) {
      const r = repo.createExercise({
        name: `My ${category}`,
        category,
        equipment: "Other",
        notes: "keep me",
      });
      if ("error" in r) throw new Error(r.error);
      rename(repo, r.exercise.id, `Renamed ${category}`);
      expect(find(reopen(), r.exercise.id)).toMatchObject({
        id: r.exercise.id,
        name: `Renamed ${category}`,
        category,
        equipment: "Other",
        notes: "keep me",
        createdAt: r.exercise.createdAt,
      });
    }
  });

  it("keeps a legacy exercise's missing category missing", () => {
    const legacy: Exercise = {
      id: "ex_old",
      name: "Sled Push",
      equipment: "Other",
      createdAt: 1,
      updatedAt: 1,
    };
    const { repo, reopen } = setup(
      memoryStore({
        [KEYS.exercises]: envelope([legacy]),
        [META_KEY]: envelope({ libraryVersion: 3 }, 1),
      }),
    );
    // A name-only edit passes no category.
    repo.updateExercise("ex_old", { name: "Heavy Sled", equipment: "Other" });
    const after = find(reopen(), "ex_old");
    expect(after.name).toBe("Heavy Sled");
    expect("category" in after).toBe(false);
  });

  it("rejects blank or clashing names without changing anything", () => {
    const { repo, store } = setup();
    const saved = store.data[KEYS.exercises];
    expect(rename(repo, "seed_1_bench-press", "   ")).toEqual({
      error: "Name is required",
    });
    expect(rename(repo, "seed_1_bench-press", "squat")).toEqual({
      error: '"Squat" already exists',
    });
    expect(rename(repo, "seed_1_bench-press", "x".repeat(61))).toEqual({
      error: "Keep names under 60 characters",
    });
    expect(store.data[KEYS.exercises]).toBe(saved);
    expect(find(repo, "seed_1_bench-press").name).toBe("Bench Press");
  });

  it("keeps a failed rename on screen and saves it on retry", () => {
    const base = memoryStore();
    let failing = false;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failing && k === KEYS.exercises) throw new Error("disk");
        base.setItem(k, v);
      },
    };
    const { repo, reopen } = setup(store);
    failing = true;
    expect(rename(repo, "seed_30_cat-cow", "Cat Camel")).toEqual({
      saved: "failed",
    });
    expect(find(repo, "seed_30_cat-cow").name).toBe("Cat Camel");
    expect(repo.getState().notices.at(-1)).toMatchObject({
      kind: "error",
      retry: true,
    });
    failing = false;
    expect(repo.retryUnsaved()).toBe("ok");
    expect(find(reopen(), "seed_30_cat-cow").name).toBe("Cat Camel");
  });

  it("never brings back a renamed built-in under its original name", () => {
    const { repo, reopen, store } = setup();
    rename(repo, "seed_17_tricep-pull-down", "Rope Pushdown");
    rename(repo, "seed_22_kicks-on-pads", "Pad Kicks");
    // Restore, reloads and even re-running migrations add nothing.
    repo.restoreStarterExercises();
    expect(missingSeeds(repo.getState().exercises)).toEqual([]);
    const lib = reopen().getState().exercises;
    expect(migrateLibrary(lib, 1, 9)).toBe(lib);
    store.data[META_KEY] = envelope({ libraryVersion: 1 }, 99);
    const again = reopen().getState().exercises;
    const names = again.map((e) => e.name);
    expect(names).not.toContain("Tricep Pull Down");
    expect(names).not.toContain("Kicks on Pads");
    expect(again).toHaveLength(34);
    expect(new Set(again.map((e) => e.id)).size).toBe(34);
  });

  it("refuses to edit an exercise that no longer exists", () => {
    const { repo } = setup();
    repo.removeExercise("seed_3_squat");
    expect(
      repo.updateExercise("seed_3_squat", {
        name: "Back Squat",
        equipment: "Barbell",
      }),
    ).toEqual({ error: "This exercise is no longer in the library." });
  });
});

describe("names in workouts and sessions", () => {
  it("shows current names in planned workouts without rewriting them", () => {
    const { repo, store } = setup();
    const r = repo.savePlanned({ ...mondayExample(), id: "", name: "Mon" });
    if (!r.ok) throw new Error(r.errors.join());
    const kicks = find(repo, "seed_22_kicks-on-pads");
    // Link a cardio entry to the library alongside the free-text one.
    const linked: PlannedWorkout = structuredClone(r.workout);
    const cardio = linked.blocks[2] as CardioBlock;
    cardio.items.push({
      id: "item_kicks",
      kind: "cardio",
      exercise: { id: kicks.id, name: kicks.name, equipment: kicks.equipment },
      name: kicks.name,
      target: { kind: "reps", reps: 50 },
      notes: "",
    });
    const saved = repo.savePlanned(linked);
    if (!saved.ok) throw new Error(saved.errors.join());
    const stored = store.data[KEYS.planned];

    rename(repo, "seed_6_overhead-press", "Strict Press");
    rename(repo, "seed_22_kicks-on-pads", "Pad Kicks");
    // Stored workouts are not touched by a rename.
    expect(store.data[KEYS.planned]).toBe(stored);

    const shown = currentPlannedNames(
      repo.getState().planned[0],
      nameIndex(repo.getState().exercises),
    );
    const press = shown.blocks[0].items[0] as StrengthItem;
    const original = saved.workout.blocks[0].items[0] as StrengthItem;
    expect(press.exercise).toEqual({
      ...original.exercise,
      name: "Strict Press",
    });
    // Targets, ids and order are the stored ones.
    expect({ ...press, exercise: original.exercise }).toEqual(original);
    expect(shown.blocks.map((b) => b.id)).toEqual(
      saved.workout.blocks.map((b) => b.id),
    );
    const shownCardio = (shown.blocks[2] as CardioBlock).items;
    // Free text stays as typed; the linked entry follows the library.
    expect(shownCardio.map((x) => x.name)).toEqual([
      "Kicks on pads",
      "Pad Kicks",
    ]);
    expect(shownCardio[1].target).toEqual({ kind: "reps", reps: 50 });
  });

  it("falls back to the saved name when the exercise is gone", () => {
    const w = mondayExample();
    const shown = currentPlannedNames(w, nameIndex([]));
    expect(shown).toBe(w);
    const t = template([block("b", 2, [ex("gone", "Old Name")])]);
    expect(currentTemplateNames(t, nameIndex(seedLibrary(0)))).toBe(t);
  });

  it("updates reusable templates for display, keeping targets", () => {
    const t = template([
      block("b", 3, [[ex("seed_1_bench-press", "Bench Press"), 8, 185]]),
    ]);
    const lib = seedLibrary(0).map((e) =>
      e.id === "seed_1_bench-press" ? { ...e, name: "Flat Bench" } : e,
    );
    const shown = currentTemplateNames(t, nameIndex(lib));
    expect(shown.blocks[0].exercises[0]).toEqual({
      exercise: { ...t.blocks[0].exercises[0].exercise, name: "Flat Bench" },
      targetReps: 8,
      targetWeight: 185,
    });
  });

  it("keeps completed and active session names; new sessions capture the current name", () => {
    const history = completedSession("Bench Press");
    const t = template([
      block("b", 1, [[ex("seed_1_bench-press", "Bench Press"), 5, 135]]),
    ]);
    const active = startSession(t, 300, "ses_active");
    const store = memoryStore({
      [KEYS.history]: envelope([history]),
      [KEYS.active]: envelope(active),
      [KEYS.templates]: envelope([t]),
    });
    const { repo, reopen } = setup(store);
    const before = {
      history: store.data[KEYS.history],
      active: store.data[KEYS.active],
      templates: store.data[KEYS.templates],
    };
    rename(repo, "seed_1_bench-press", "Flat Bench");
    expect(store.data[KEYS.history]).toBe(before.history);
    expect(store.data[KEYS.active]).toBe(before.active);
    expect(store.data[KEYS.templates]).toBe(before.templates);
    const state = reopen().getState();
    expect(
      (state.history[0] as WorkoutSession).occurrences[0].exercise.name,
    ).toBe("Bench Press");
    expect((state.active as WorkoutSession).occurrences[0].exercise.name).toBe(
      "Bench Press",
    );

    // Once the active one is finished, a new session records the new name.
    const fresh = reopen();
    fresh.endWorkout();
    expect(fresh.startWorkout("tpl1")).toBeNull();
    expect(
      (fresh.getState().active as WorkoutSession).occurrences[0].exercise.name,
    ).toBe("Flat Bench");
    expect(
      fresh
        .getState()
        .history.map((s) => (s as WorkoutSession).occurrences[0].exercise.name),
    ).toEqual(["Bench Press", "Bench Press"]);
  });
});
