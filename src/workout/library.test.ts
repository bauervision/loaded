import { describe, expect, it } from "vitest";
import { EQUIPMENT } from "./types";
import {
  createExercise,
  deleteExercise,
  searchExercises,
  seedLibrary,
  updateExercise,
  validateExerciseInput,
} from "./library";
import {
  changeType,
  deleteTemplate,
  draftFromTemplate,
  duplicateTemplate,
  LIMITS,
  newDraft,
  refreshSnapshots,
  saveDraft,
  setBlockCount,
  setExerciseCount,
  sortTemplates,
  validateDraft,
} from "./templates";
import { startSession } from "./engine";

const lib = seedLibrary(100);

describe("exercise library", () => {
  it("seeds the 34 default exercises with stable ids", () => {
    expect(lib).toHaveLength(34);
    expect(lib.map((e) => e.name)).toContain("Romanian Deadlift");
    expect(new Set(lib.map((e) => e.id)).size).toBe(34);
    expect(seedLibrary(5).map((e) => e.id)).toEqual(lib.map((e) => e.id));
  });
  it("includes the v0.5 defaults and Military Press (Barbell)", () => {
    const by = Object.fromEntries(lib.map((e) => [e.name, e.equipment]));
    expect(by).toMatchObject({
      "Tricep Pull Down": "Cable",
      "Lat Pulldown": "Cable",
      "Rear Delt Extension": "Cable",
      "Back Extension": "Bodyweight",
      "Side Lat Row": "Dumbbell",
      "Military Press": "Barbell",
    });
    expect(by["Overhead Press"]).toBeUndefined();
    expect(EQUIPMENT).toContain("Cable");
    expect(searchExercises(lib, "cable")).toHaveLength(3);
  });
  it("keeps the exact seed IDs v0.4 derived from the original names", () => {
    const v04 = [
      "Bench Press",
      "Incline Bench Press",
      "Squat",
      "Deadlift",
      "Romanian Deadlift",
      "Overhead Press",
      "Bent-over Row",
      "Dumbbell Row",
      "Dumbbell Fly",
      "Dumbbell Curl",
      "Hammer Curl",
      "Triceps Extension",
      "Lateral Raise",
      "Lunge",
      "Push-up",
      "Pull-up",
    ].map(
      (n, i) => `seed_${i + 1}_${n.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    );
    expect(lib.slice(0, 16).map((e) => e.id)).toEqual(v04);
  });
  it("creates, edits and deletes exercises", () => {
    let l = createExercise(
      lib,
      { name: "  Face Pull ", equipment: "Other", notes: "cable" },
      200,
      "ex_1",
    );
    expect(l.at(-1)).toEqual({
      id: "ex_1",
      name: "Face Pull",
      equipment: "Other",
      category: "Strength",
      notes: "cable",
      createdAt: 200,
      updatedAt: 200,
    });
    l = updateExercise(
      l,
      "ex_1",
      { name: "Band Pull-apart", equipment: "Other", notes: "" },
      300,
    );
    expect(l.at(-1)).toEqual({
      id: "ex_1",
      name: "Band Pull-apart",
      equipment: "Other",
      category: "Strength",
      createdAt: 200,
      updatedAt: 300,
    });
    expect(deleteExercise(l, "ex_1")).toHaveLength(34);
  });
  it("validates names and duplicates case-insensitively", () => {
    expect(
      validateExerciseInput({ name: " ", equipment: "Other" }, lib),
    ).toMatch(/required/);
    expect(
      validateExerciseInput({ name: "squat", equipment: "Other" }, lib),
    ).toMatch(/exists/);
    const squat = lib.find((e) => e.name === "Squat")!;
    expect(
      validateExerciseInput(
        { name: "Squat", equipment: "Barbell" },
        lib,
        squat.id,
      ),
    ).toBeNull();
  });
  it("searches by name or equipment, sorted", () => {
    expect(searchExercises(lib, "curl").map((e) => e.name)).toEqual([
      "Dumbbell Curl",
      "Hammer Curl",
    ]);
    expect(searchExercises(lib, "bodyweight")).toHaveLength(4);
  });
});

describe("workout templates", () => {
  it("enforces block limits per type", () => {
    let d = newDraft("superset", lib);
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0].exercises).toHaveLength(2);
    d = setBlockCount(d, 9, lib);
    expect(d.blocks).toHaveLength(LIMITS.superset.blocks[1]);
    expect(d.blocks.map((b) => b.name)).toEqual([
      "Superset 1",
      "Superset 2",
      "Superset 3",
      "Superset 4",
    ]);
    expect(setBlockCount(d, 0, lib).blocks).toHaveLength(1);
    let s = newDraft("sets", lib);
    s = setBlockCount(s, 99, lib);
    expect(s.blocks).toHaveLength(10);
    expect(s.blocks.every((b) => b.exercises.length === 1)).toBe(true);
  });
  it("keeps earlier blocks when the count changes", () => {
    let d = setBlockCount(newDraft("superset", lib), 3, lib);
    d.blocks[0] = { ...d.blocks[0], name: "Chest", rounds: 5 };
    d = setBlockCount(setBlockCount(d, 1, lib), 2, lib);
    expect(d.blocks[0]).toMatchObject({ name: "Chest", rounds: 5 });
  });
  it("changes exercise counts and type without corrupting blocks", () => {
    const d = newDraft("superset", lib);
    expect(setExerciseCount(d.blocks[0], 4, lib).exercises).toHaveLength(4);
    expect(setExerciseCount(d.blocks[0], 1, lib).exercises).toHaveLength(2);
    const sets = changeType(setBlockCount(d, 3, lib), "sets", lib);
    expect(sets.blocks.map((b) => b.name)).toEqual([
      "Exercise 1",
      "Exercise 2",
      "Exercise 3",
    ]);
    expect(sets.blocks.every((b) => b.exercises.length === 1)).toBe(true);
  });
  it("validates, saves new, updates in place and duplicates", () => {
    const d = newDraft("superset", lib);
    expect(validateDraft(d)).toContain("Name your workout");
    d.name = "Chest";
    expect(validateDraft(d)).toEqual([]);
    const { templates, template } = saveDraft([], d, lib, 500, "new");
    expect(template).toMatchObject({
      name: "Chest",
      createdAt: 500,
      updatedAt: 500,
      timerEnabled: true,
    });
    const edit = { ...draftFromTemplate(template), name: "Chest v2" };
    const updated = saveDraft(templates, edit, lib, 600, "update");
    expect(updated.templates).toHaveLength(1);
    expect(updated.template).toMatchObject({
      id: template.id,
      name: "Chest v2",
      createdAt: 500,
      updatedAt: 600,
    });
    const asNew = saveDraft(updated.templates, edit, lib, 700, "new");
    expect(asNew.templates).toHaveLength(2);
    expect(asNew.template.id).not.toBe(template.id);
    const dup = duplicateTemplate(updated.templates, template.id, 800);
    expect(dup.map((t) => t.name)).toEqual(["Chest v2", "Chest v2 (copy)"]);
    expect(dup[1].blocks[0].id).not.toBe(dup[0].blocks[0].id);
    expect(sortTemplates(dup)[0].name).toBe("Chest v2 (copy)");
    expect(deleteTemplate(dup, template.id).map((t) => t.name)).toEqual([
      "Chest v2 (copy)",
    ]);
  });
  it("editing a template never rewrites a started session", () => {
    const d = { ...newDraft("sets", lib), name: "Legs" };
    const { templates, template } = saveDraft([], d, lib, 1, "new");
    const session = startSession(template, 2, "s");
    const edit = draftFromTemplate(template);
    edit.blocks[0].rounds = 9;
    edit.blocks[0].exercises[0].targetReps = 1;
    saveDraft(templates, edit, lib, 3, "update");
    expect(session.occurrences).toHaveLength(3);
    expect(session.occurrences[0].targetReps).toBe(10);
  });
  it("renamed exercises refresh on save; deleted ones keep their snapshot", () => {
    const d = { ...newDraft("sets", lib), name: "X" };
    const id = d.blocks[0].exercises[0].exercise.id;
    const renamed = updateExercise(
      lib,
      id,
      { name: "Flat Bench", equipment: "Barbell" },
      9,
    );
    expect(
      refreshSnapshots(d.blocks, renamed)[0].exercises[0].exercise.name,
    ).toBe("Flat Bench");
    const removed = deleteExercise(lib, id);
    expect(
      refreshSnapshots(d.blocks, removed)[0].exercises[0].exercise,
    ).toEqual(d.blocks[0].exercises[0].exercise);
  });
});
