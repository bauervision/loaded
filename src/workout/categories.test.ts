/**
 * v0.6: day-based workout names, exercise categories, and library-backed
 * cardio/mobility entries alongside preserved free-text entries.
 */
import { describe, expect, it } from "vitest";
import { mondayExample, planId } from "./fixtures";
import {
  categoryOf,
  createExercise,
  searchExercises,
  seedLibrary,
  SEED_EXERCISES,
  snapshot,
} from "./library";
import { LIBRARY_VERSION, migrateLibrary } from "./migrations";
import {
  BLOCK_LABELS,
  defaultWorkoutName,
  distinguishRows,
  linkNamedItem,
  newCardioItem,
  newPlanBlock,
  newPlannedWorkout,
  newStretchItem,
  WEEKDAYS,
  type CardioBlock,
  type PlannedWorkout,
  type StretchBlock,
} from "./plan";
import { isPlannedWorkout } from "./planSchema";
import { WorkoutRepository } from "./repository";
import { isExercise } from "./schema";
import { KEYS, memoryStore } from "./storage";
import type { Exercise } from "./types";

const META = "loaded.workout.meta.v1";
const envelope = (data: unknown, revision = 3) =>
  JSON.stringify({ schema: 1, revision, savedAt: 1, data });

function setup(store = memoryStore()) {
  let n = 0;
  const make = () =>
    new WorkoutRepository(store, {
      now: () => 5_000,
      id: (p) => `${p}_${++n}`,
    });
  return { store, repo: make(), reopen: make };
}

const byName = (list: Exercise[], name: string) =>
  list.find((e) => e.name === name)!;

/** A v0.5 library: strength seeds only, no categories, marker at v2. */
function v05Store(extra: Exercise[] = []) {
  const legacy = seedLibrary(1)
    .filter((e) => !e.category)
    .concat(extra);
  return memoryStore({
    [KEYS.exercises]: envelope(legacy),
    [META]: envelope({ libraryVersion: 2 }, 1),
  });
}

describe("automatic workout names", () => {
  it("names all seven planned days", () => {
    expect(WEEKDAYS.map((d) => defaultWorkoutName(d))).toEqual([
      "Monday's Circuit",
      "Tuesday's Circuit",
      "Wednesday's Circuit",
      "Thursday's Circuit",
      "Friday's Circuit",
      "Saturday's Circuit",
      "Sunday's Circuit",
    ]);
  });

  it("uses the planned day, not the current one, and a plain default otherwise", () => {
    // 2026-11-16 is a Monday; planning Thursday still says Thursday.
    const monday = new Date(2026, 10, 16, 9).getTime();
    expect(newPlannedWorkout(monday, "thu").name).toBe("Thursday's Circuit");
    expect(newPlannedWorkout(monday).name).toBe("My Workout");
  });

  it("saves a prefilled name as is and never renames on later edits", () => {
    const { repo, reopen } = setup();
    const draft = newPlannedWorkout(0, "tue");
    const r = repo.savePlanned(
      { ...draft, blocks: [newPlanBlock("circuit", planId)] },
      "tue",
    );
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.workout.name).toBe("Tuesday's Circuit");
    // A custom name and added blocks survive saving and reassigning.
    const edited = repo.savePlanned({
      ...r.workout,
      name: "Push Day",
      blocks: [...r.workout.blocks, newPlanBlock("cardio", planId)],
    });
    if (!edited.ok) throw new Error(edited.errors.join());
    repo.setDay("fri", { status: "active", workoutId: r.workout.id });
    const again = reopen().getState().planned;
    expect(again).toHaveLength(1);
    expect(again[0].name).toBe("Push Day");
  });

  it("allows duplicate names with independent identities", () => {
    const { repo, reopen } = setup();
    const save = (day: "tue" | "wed") => {
      const r = repo.savePlanned(newPlannedWorkout(0, "tue"), day);
      if (!r.ok) throw new Error(r.errors.join());
      return r.workout;
    };
    const a = save("tue");
    const b = save("wed");
    expect(a.id).not.toBe(b.id);
    expect(a.name).toBe(b.name);
    const state = reopen().getState();
    expect(state.planned.map((w) => w.id)).toEqual([a.id, b.id]);
    expect(state.schedule.days).toEqual({
      tue: { status: "active", workoutId: a.id },
      wed: { status: "active", workoutId: b.id },
    });
    // Lists tell them apart by planned days and, for pickers, edit date.
    const rows = distinguishRows(
      state.planned.map((w) => ({ ...w, detail: "1 block" })),
      state.schedule,
      () => "Nov 17",
    );
    expect(rows.map((r) => r.detail)).toEqual([
      "1 block · on Tue · edited Nov 17",
      "1 block · on Wed · edited Nov 17",
    ]);
  });

  it("keeps the source when copying for another day", () => {
    const { repo } = setup();
    const r = repo.savePlanned({ ...mondayExample(), id: "", name: "Legs" });
    if (!r.ok) throw new Error(r.errors.join());
    const copyId = repo.duplicatePlanned(r.workout.id, "sat")!;
    const planned = repo.getState().planned;
    expect(planned.find((w) => w.id === r.workout.id)!.name).toBe("Legs");
    expect(planned.find((w) => w.id === copyId)!.name).toBe(
      "Saturday's Circuit",
    );
  });
});

describe("exercise categories", () => {
  it("treats legacy exercises without a category as Strength", () => {
    const legacy = { id: "u1", name: "Sled Push", equipment: "Other" };
    const stored = { ...legacy, createdAt: 1, updatedAt: 1 };
    expect(isExercise(stored)).toBe(true);
    expect(categoryOf(stored as Exercise)).toBe("Strength");
    expect(isExercise({ ...stored, category: "Yoga" })).toBe(false);
  });

  it("combines category filters with search", () => {
    const lib = seedLibrary(0);
    const names = (cat: Parameters<typeof searchExercises>[2], q = "") =>
      searchExercises(lib, q, cat).map((e) => e.name);
    expect(names("Cardio")).toEqual([
      "Cycling",
      "Jump Rope",
      "Kicks on Pads",
      "Rowing Machine",
      "Running",
      "Walking",
    ]);
    expect(names("Mobility", "stretch")).toEqual([
      "Calf Stretch",
      "Hamstring Stretch",
      "Hip Flexor Stretch",
    ]);
    expect(names("Strength", "row")).toEqual([
      "Bent-over Row",
      "Dumbbell Row",
      "Side Lat Row",
    ]);
    expect(names("All", "row")).toContain("Rowing Machine");
    expect(names("Cardio", "curl")).toEqual([]);
  });

  it("creates custom exercises in the chosen category", () => {
    const { repo, reopen } = setup();
    const r = repo.createExercise({
      name: "World's Greatest Stretch",
      category: "Mobility",
      equipment: "None",
    });
    if ("error" in r) throw new Error(r.error);
    expect(r.exercise).toMatchObject({
      name: "World's Greatest Stretch",
      category: "Mobility",
      equipment: "None",
    });
    const stored = byName(
      reopen().getState().exercises,
      "World's Greatest Stretch",
    );
    expect(stored.id).toBe(r.exercise.id);
    expect(stored.category).toBe("Mobility");
    // Unspecified category stays Strength, as before.
    expect(
      createExercise([], { name: "Curl", equipment: "Dumbbell" }, 0, "x")[0]
        .category,
    ).toBe("Strength");
  });

  it("adds cardio and mobility starters once, keeping legacy entries as stored", () => {
    const custom: Exercise = {
      id: "ex_mine",
      name: "Running",
      equipment: "Other",
      notes: "treadmill",
      createdAt: 2,
      updatedAt: 2,
    };
    const store = v05Store([custom]);
    const legacyBench = JSON.parse(store.data[KEYS.exercises]).data[0];
    const { repo, reopen } = setup(store);
    const list = repo.getState().exercises;
    // 21 strength + custom + 12 new (Running exists by name).
    expect(list).toHaveLength(34);
    expect(list.filter((e) => e.name === "Running")).toEqual([custom]);
    expect(list[0]).toEqual(legacyBench);
    expect(list[0].category).toBeUndefined();
    expect(byName(list, "Kicks on Pads")).toMatchObject({
      id: "seed_22_kicks-on-pads",
      category: "Cardio",
    });
    expect(JSON.parse(store.data[META]).data).toEqual({
      libraryVersion: LIBRARY_VERSION,
    });
    // Reloads and repeated migrations never duplicate built-ins.
    const saved = store.data[KEYS.exercises];
    reopen();
    reopen();
    expect(store.data[KEYS.exercises]).toBe(saved);
    expect(migrateLibrary(list, 2, 9)).toBe(list);
    const ids = reopen()
      .getState()
      .exercises.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Deleted starters stay deleted.
    repo.removeExercise("seed_30_cat-cow");
    expect(
      reopen()
        .getState()
        .exercises.some((e) => e.id === "seed_30_cat-cow"),
    ).toBe(false);
  });

  it("uses stable, unique built-in ids", () => {
    const ids = SEED_EXERCISES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      seedLibrary(0).filter((e) => categoryOf(e) === "Mobility"),
    ).toHaveLength(7);
  });

  it("changing a category never touches saved workouts", () => {
    const { repo, store } = setup();
    const r = repo.savePlanned({ ...mondayExample(), id: "", name: "A" });
    if (!r.ok) throw new Error(r.errors.join());
    const before = store.data[KEYS.planned];
    const press = byName(repo.getState().exercises, "Bench Press");
    expect(
      repo.editExercise(press.id, {
        name: press.name,
        equipment: press.equipment,
        category: "Mobility",
      }),
    ).toBeNull();
    expect(store.data[KEYS.planned]).toBe(before);
    expect(byName(repo.getState().exercises, "Bench Press").category).toBe(
      "Mobility",
    );
  });
});

describe("cardio and mobility entries", () => {
  it("shows stretching blocks as Mobility without changing stored kinds", () => {
    expect(BLOCK_LABELS.stretch).toBe("Mobility");
    expect(newPlanBlock("stretch", planId)).toMatchObject({
      kind: "stretch",
      name: "Mobility",
    });
  });

  it("preserves saved free-text entries through load, edit and save", () => {
    // Stored by v0.5: free-text cardio and stretching, no library ids.
    const legacy: PlannedWorkout = {
      id: "pw_old",
      name: "Old Cardio",
      plannedMinutes: null,
      createdAt: 1,
      updatedAt: 1,
      blocks: [
        {
          id: "b1",
          kind: "cardio",
          name: "Cardio",
          timing: { minutes: 10, restSeconds: null, roundRestSeconds: null },
          items: [
            {
              id: "i1",
              kind: "cardio",
              name: "Kicks on pads",
              target: { kind: "reps", reps: 100 },
              notes: "both legs",
            },
            {
              id: "i2",
              kind: "cardio",
              name: "Bike",
              target: { kind: "distance", amount: 2.5, unit: "km" },
              notes: "",
            },
          ],
        },
        {
          id: "b2",
          kind: "stretch",
          name: "Stretching",
          timing: { minutes: null, restSeconds: null, roundRestSeconds: null },
          items: [
            {
              id: "i3",
              kind: "stretch",
              name: "Pigeon",
              target: { kind: "hold", seconds: 45 },
              notes: "",
            },
          ],
        },
      ],
    };
    const store = memoryStore({ [KEYS.planned]: envelope([legacy]) });
    const { repo, reopen } = setup(store);
    expect(isPlannedWorkout(legacy)).toBe(true);
    expect(repo.getState().planned).toEqual([legacy]);
    // Saving does not match "Kicks on pads" to the library entry.
    const r = repo.savePlanned({ ...legacy, name: "Old Cardio 2" });
    if (!r.ok) throw new Error(r.errors.join());
    const again = reopen().getState();
    expect(again.planned[0].blocks).toEqual(legacy.blocks);
    expect(again.exercises.filter((e) => /kicks/i.test(e.name))).toHaveLength(
      1,
    );
  });

  it("links a free-text entry to the library keeping its targets", () => {
    const kicks = snapshot(byName(seedLibrary(0), "Kicks on Pads"));
    const item = {
      id: "i1",
      kind: "cardio" as const,
      name: "kicks",
      target: { kind: "reps" as const, reps: 100 },
      notes: "fast",
    };
    expect(linkNamedItem(item, kicks)).toEqual({
      ...item,
      name: "Kicks on Pads",
      exercise: kicks,
    });
  });

  it("keeps library-backed targets across reloads and follows renames", () => {
    const { repo, reopen } = setup();
    const lib = repo.getState().exercises;
    const kicks = byName(lib, "Kicks on Pads");
    const hip = byName(lib, "Hip Flexor Stretch");
    const circles = byName(lib, "Shoulder Circles");
    const cardio = newPlanBlock("cardio", planId) as CardioBlock;
    cardio.items = [
      {
        ...newCardioItem(snapshot(kicks), planId),
        target: { kind: "reps", reps: 100 },
      },
    ];
    const mobility = newPlanBlock("stretch", planId) as StretchBlock;
    mobility.items = [
      {
        ...newStretchItem(snapshot(hip), planId),
        target: { kind: "hold", seconds: 40 },
        notes: "each side",
      },
      {
        ...newStretchItem(snapshot(circles), planId),
        target: { kind: "reps", reps: 12 },
      },
    ];
    // New entries never get invented targets.
    expect(newCardioItem(snapshot(kicks), planId).target).toEqual({
      kind: "unset",
    });
    const r = repo.savePlanned(
      { ...newPlannedWorkout(0, "tue"), blocks: [cardio, mobility] },
      "tue",
    );
    if (!r.ok) throw new Error(r.errors.join());
    repo.editExercise(hip.id, {
      name: "Kneeling Hip Flexor",
      equipment: "None",
      category: "Mobility",
    });
    let w = reopen().getState().planned[0];
    expect(w.blocks).toEqual([cardio, mobility]);
    // A later save refreshes the display name; identity and targets stay.
    const again = repo.savePlanned(w);
    if (!again.ok) throw new Error(again.errors.join());
    w = reopen().getState().planned[0];
    const stretch = (w.blocks[1] as StretchBlock).items[0];
    expect(stretch).toMatchObject({
      name: "Kneeling Hip Flexor",
      exercise: { id: hip.id, name: "Kneeling Hip Flexor" },
      target: { kind: "hold", seconds: 40 },
      notes: "each side",
    });
    expect((w.blocks[0] as CardioBlock).items[0]).toMatchObject({
      name: "Kicks on Pads",
      target: { kind: "reps", reps: 100 },
    });
  });
});
