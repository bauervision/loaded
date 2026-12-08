/**
 * Display names for reusable workout definitions. Pure.
 *
 * Planned workouts and templates store a snapshot of each exercise (id plus
 * the name at the time). For presentation, the current library name wins, so
 * a rename shows everywhere at once without rewriting stored workouts. When
 * the exercise is no longer in the library, the saved name is the fallback.
 * Free-text cardio/mobility entries have no exercise id and are left alone.
 *
 * Sessions (active and history) are never passed through here: they keep the
 * names captured when they started.
 */
import type { PlanBlock, PlannedWorkout } from "./plan";
import type { Exercise, ExerciseSnapshot, WorkoutTemplate } from "./types";

export type NameIndex = ReadonlyMap<string, string>;

export const nameIndex = (exercises: readonly Exercise[]): NameIndex =>
  new Map(exercises.map((e) => [e.id, e.name]));

/** The library name for a snapshot, else its saved name. */
export const currentName = (snap: ExerciseSnapshot, names: NameIndex) =>
  names.get(snap.id) ?? snap.name;

function freshSnapshot(snap: ExerciseSnapshot, names: NameIndex) {
  const name = currentName(snap, names);
  return name === snap.name ? snap : { ...snap, name };
}

/** Same object back when nothing changed (cheap for React memoization). */
function freshBlock(b: PlanBlock, names: NameIndex): PlanBlock {
  let changed = false;
  const items = b.items.map((x) => {
    if (x.kind === "strength") {
      const exercise = freshSnapshot(x.exercise, names);
      if (exercise === x.exercise) return x;
      changed = true;
      return { ...x, exercise };
    }
    if (!x.exercise) return x; // free text: independent of the library
    const exercise = freshSnapshot(x.exercise, names);
    if (exercise === x.exercise) return x;
    changed = true;
    return { ...x, exercise, name: exercise.name };
  });
  return changed ? ({ ...b, items } as PlanBlock) : b;
}

export function currentPlannedNames(
  w: PlannedWorkout,
  names: NameIndex,
): PlannedWorkout {
  const blocks = w.blocks.map((b) => freshBlock(b, names));
  return blocks.some((b, i) => b !== w.blocks[i]) ? { ...w, blocks } : w;
}

export function currentTemplateNames(
  t: WorkoutTemplate,
  names: NameIndex,
): WorkoutTemplate {
  let changed = false;
  const blocks = t.blocks.map((b) => {
    const exercises = b.exercises.map((x) => {
      const exercise = freshSnapshot(x.exercise, names);
      if (exercise === x.exercise) return x;
      changed = true;
      return { ...x, exercise };
    });
    return exercises.some((x, i) => x !== b.exercises[i])
      ? { ...b, exercises }
      : b;
  });
  return changed ? { ...t, blocks } : t;
}
