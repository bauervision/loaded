/**
 * Versioned, idempotent exercise-library migrations. Pure: the repository
 * stores the resulting version in a marker so each step runs once, which is
 * what keeps intentionally deleted defaults from coming back.
 */
import { missingSeeds, seedExercise, SEED_EXERCISES } from "./library";
import type { Exercise } from "./types";

export const LIBRARY_VERSION = 3;
/** Libraries created before the marker existed are version 1 (v0.4). */
export const LEGACY_LIBRARY_VERSION = 1;

const V2_ADDED = new Set([
  "seed_17_tricep-pull-down",
  "seed_18_lat-pulldown",
  "seed_19_rear-delt-extension",
  "seed_20_back-extension",
  "seed_21_side-lat-row",
]);
const MILITARY_PRESS_ID = "seed_6_overhead-press";

/** v1 → v2: add five defaults, rename the untouched seeded Overhead Press. */
function toV2(library: Exercise[], now: number): Exercise[] {
  const names = new Set(library.map((e) => e.name.trim().toLowerCase()));
  let next = library.map((e) =>
    // Only the original record, only if the user kept its seeded name, and
    // never into a name the user already uses. Equipment/notes are kept.
    e.id === MILITARY_PRESS_ID &&
    e.name === "Overhead Press" &&
    !names.has("military press")
      ? { ...e, name: "Military Press", updatedAt: now }
      : e,
  );
  const additions = missingSeeds(
    next,
    SEED_EXERCISES.filter((s) => V2_ADDED.has(s.id)),
  );
  if (additions.length)
    next = [...next, ...additions.map((s) => seedExercise(s, now))];
  return next.some((e, i) => e !== library[i]) || next.length !== library.length
    ? next
    : library;
}

/**
 * v2 → v3: add the cardio and mobility starter entries, skipping any whose ID
 * or name already exists. Existing exercises (and their missing category,
 * which reads as Strength) are left exactly as stored.
 */
function toV3(library: Exercise[], now: number): Exercise[] {
  const additions = missingSeeds(
    library,
    SEED_EXERCISES.filter((s) => s.category && s.category !== "Strength"),
  );
  return additions.length
    ? [...library, ...additions.map((s) => seedExercise(s, now))]
    : library;
}

const STEPS: Record<number, (library: Exercise[], now: number) => Exercise[]> =
  { 2: toV2, 3: toV3 };

/** Returns the same array when nothing changed. */
export function migrateLibrary(
  library: Exercise[],
  fromVersion: number,
  now: number,
  toVersion = LIBRARY_VERSION,
): Exercise[] {
  let next = library;
  for (let v = fromVersion + 1; v <= toVersion; v++)
    if (STEPS[v]) next = STEPS[v](next, now);
  return next;
}
