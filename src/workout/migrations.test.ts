import { describe, expect, it } from "vitest";
import { startSession } from "./engine";
import { block, ex, template } from "./fixtures";
import { seedLibrary } from "./library";
import { LIBRARY_VERSION, migrateLibrary } from "./migrations";
import { WorkoutRepository } from "./repository";
import { KEYS, META_KEY, memoryStore, type KeyValueStore } from "./storage";
import type { Exercise } from "./types";

const V04_NAMES: Array<[string, Exercise["equipment"]]> = [
  ["Bench Press", "Barbell"],
  ["Incline Bench Press", "Barbell"],
  ["Squat", "Barbell"],
  ["Deadlift", "Barbell"],
  ["Romanian Deadlift", "Barbell"],
  ["Overhead Press", "Barbell"],
  ["Bent-over Row", "Barbell"],
  ["Dumbbell Row", "Dumbbell"],
  ["Dumbbell Fly", "Dumbbell"],
  ["Dumbbell Curl", "Dumbbell"],
  ["Hammer Curl", "Dumbbell"],
  ["Triceps Extension", "Dumbbell"],
  ["Lateral Raise", "Dumbbell"],
  ["Lunge", "Bodyweight"],
  ["Push-up", "Bodyweight"],
  ["Pull-up", "Bodyweight"],
];

/** Exactly what LOADED v0.4 seeded. */
const v04Library = (): Exercise[] =>
  V04_NAMES.map(([name, equipment], i) => ({
    id: `seed_${i + 1}_${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    name,
    equipment,
    createdAt: 1,
    updatedAt: 1,
  }));

const OHP = "seed_6_overhead-press";
const envelope = (data: unknown, revision = 3) =>
  JSON.stringify({ schema: 1, revision, savedAt: 1, data });
const names = (list: Exercise[]) => list.map((e) => e.name);
const open = (store: KeyValueStore, now = 5_000) =>
  new WorkoutRepository(store, { now: () => now });
const marker = (store: ReturnType<typeof memoryStore>) =>
  store.data[META_KEY] && JSON.parse(store.data[META_KEY]).data;

describe("migrateLibrary (pure)", () => {
  it("adds the five defaults and renames the seeded Overhead Press in place", () => {
    const out = migrateLibrary(v04Library(), 1, 9, 2);
    expect(out).toHaveLength(21);
    const mp = out.find((e) => e.id === OHP)!;
    expect(mp).toMatchObject({
      name: "Military Press",
      equipment: "Barbell",
      createdAt: 1,
      updatedAt: 9,
    });
    expect(names(out)).not.toContain("Overhead Press");
    expect(names(out).slice(16)).toEqual([
      "Tricep Pull Down",
      "Lat Pulldown",
      "Rear Delt Extension",
      "Back Extension",
      "Side Lat Row",
    ]);
  });
  it("is idempotent and returns the same array when nothing changes", () => {
    const once = migrateLibrary(v04Library(), 1, 9);
    expect(migrateLibrary(once, 1, 10)).toBe(once);
    expect(migrateLibrary(once, LIBRARY_VERSION, 10)).toBe(once);
  });
  it("respects a customized or deleted Overhead Press", () => {
    const renamed = v04Library().map((e) =>
      e.id === OHP
        ? { ...e, name: "Strict Press", notes: "mine", updatedAt: 4 }
        : e,
    );
    const out = migrateLibrary(renamed, 1, 9);
    expect(out.find((e) => e.id === OHP)).toEqual(
      renamed.find((e) => e.id === OHP),
    );
    expect(names(out)).not.toContain("Military Press");
    const deleted = v04Library().filter((e) => e.id !== OHP);
    const out2 = migrateLibrary(deleted, 1, 9);
    expect(out2.some((e) => e.id === OHP)).toBe(false);
    expect(names(out2)).not.toContain("Military Press");
  });
  it("keeps user notes/equipment when renaming and avoids name clashes", () => {
    const noted = v04Library().map((e) =>
      e.id === OHP ? { ...e, notes: "belt" } : e,
    );
    expect(migrateLibrary(noted, 1, 9).find((e) => e.id === OHP)).toMatchObject(
      {
        name: "Military Press",
        notes: "belt",
      },
    );
    const clash = [
      ...v04Library(),
      {
        id: "u1",
        name: "military press",
        equipment: "Barbell" as const,
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const out = migrateLibrary(clash, 1, 9);
    expect(out.find((e) => e.id === OHP)!.name).toBe("Overhead Press");
    expect(out.filter((e) => /military press/i.test(e.name))).toHaveLength(1);
  });
  it("does not duplicate defaults the user already created by name", () => {
    const own = [
      ...v04Library(),
      {
        id: "u1",
        name: "lat pulldown",
        equipment: "Other" as const,
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const out = migrateLibrary(own, 1, 9, 2);
    expect(out.filter((e) => /lat pulldown/i.test(e.name))).toHaveLength(1);
    expect(out.find((e) => e.id === "u1")!.equipment).toBe("Other");
    expect(out).toHaveLength(21);
  });
  it("completes a partially migrated library", () => {
    const partial = [...migrateLibrary(v04Library(), 1, 9, 2).slice(0, 18)];
    const out = migrateLibrary(partial, 1, 10, 2);
    expect(out).toHaveLength(21);
    expect(new Set(out.map((e) => e.id)).size).toBe(21);
  });
});

describe("library migration on launch", () => {
  it("fresh install seeds the v2 library and records the version", () => {
    const store = memoryStore();
    expect(names(open(store).getState().exercises)).toEqual(
      names(seedLibrary(0)),
    );
    expect(marker(store)).toEqual({ libraryVersion: LIBRARY_VERSION });
  });
  it("migrates an existing v0.4 library once, preserving workouts and history", () => {
    const tpl = template([block("b1", 2, [ex(OHP, "Overhead Press")])]);
    const session = {
      ...startSession(tpl, 1, "s1"),
      status: "completed" as const,
      finishedAt: 2,
    };
    const store = memoryStore({
      [KEYS.exercises]: envelope(v04Library()),
      [KEYS.templates]: envelope([tpl]),
      [KEYS.history]: envelope([session]),
    });
    const before = {
      t: store.data[KEYS.templates],
      h: store.data[KEYS.history],
    };
    const repo = open(store);
    expect(repo.getState().exercises).toHaveLength(34);
    expect(repo.getState().exercises.find((e) => e.id === OHP)!.name).toBe(
      "Military Press",
    );
    expect(marker(store)).toEqual({ libraryVersion: LIBRARY_VERSION });
    // Historical snapshots and saved workouts are untouched.
    expect(store.data[KEYS.templates]).toBe(before.t);
    expect(store.data[KEYS.history]).toBe(before.h);
    const first = repo.getState().history[0];
    expect("occurrences" in first && first.occurrences[0].exercise.name).toBe(
      "Overhead Press",
    );
    // Repeated launches change nothing.
    const saved = store.data[KEYS.exercises];
    open(store, 6_000);
    open(store, 7_000);
    expect(store.data[KEYS.exercises]).toBe(saved);
  });
  it("never recreates defaults the user deletes after migrating", () => {
    const store = memoryStore({ [KEYS.exercises]: envelope(v04Library()) });
    const repo = open(store);
    for (const name of ["Lat Pulldown", "Military Press"])
      repo.removeExercise(
        repo.getState().exercises.find((e) => e.name === name)!.id,
      );
    const again = open(store, 9_000).getState().exercises;
    expect(names(again)).not.toContain("Lat Pulldown");
    expect(names(again)).not.toContain("Military Press");
    expect(again).toHaveLength(32);
  });
  it("leaves a v0.4 library alone when the user deleted Overhead Press before upgrading", () => {
    const store = memoryStore({
      [KEYS.exercises]: envelope(v04Library().filter((e) => e.id !== OHP)),
    });
    const list = open(store).getState().exercises;
    expect(list).toHaveLength(33);
    expect(names(list)).not.toContain("Military Press");
  });
  it("retries on the next launch if the library write failed", () => {
    const base = memoryStore({ [KEYS.exercises]: envelope(v04Library()) });
    let failing = true;
    const store: KeyValueStore = {
      getItem: (k) => base.getItem(k),
      removeItem: (k) => base.removeItem(k),
      setItem: (k, v) => {
        if (failing && k === KEYS.exercises) throw new Error("disk");
        base.setItem(k, v);
      },
    };
    const repo = open(store);
    expect(repo.getState().exercises).toHaveLength(34); // shown in memory
    expect(repo.getState().notices.at(-1)!.kind).toBe("error");
    expect(marker(base)).toBeUndefined();
    failing = false;
    open(store);
    expect(JSON.parse(base.data[KEYS.exercises]).data).toHaveLength(34);
    expect(marker(base)).toEqual({ libraryVersion: LIBRARY_VERSION });
  });
  it("does not migrate or reseed a corrupt library", () => {
    const store = memoryStore({ [KEYS.exercises]: "garbage" });
    expect(open(store).getState().exercises).toEqual([]);
    expect(marker(store)).toBeUndefined();
  });
  it("accepts Cable exercises from users and persists them", () => {
    const store = memoryStore();
    const repo = open(store);
    expect(
      repo.addExercise({ name: "Cable Crossover", equipment: "Cable" }),
    ).toBeNull();
    expect(open(store).getState().exercises.at(-1)).toMatchObject({
      name: "Cable Crossover",
      equipment: "Cable",
    });
  });
});
