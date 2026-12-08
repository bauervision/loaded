import { newId } from "./ids";
import type {
  Equipment,
  Exercise,
  ExerciseCategory,
  ExerciseSnapshot,
} from "./types";

export type SeedExercise = {
  id: string;
  name: string;
  equipment: Equipment;
  /** Omitted for the original strength seeds (stored as before v0.6). */
  category?: ExerciseCategory;
};

/** Legacy exercises without a category are strength exercises. */
export const categoryOf = (e: { category?: ExerciseCategory }) =>
  e.category ?? "Strength";

/** "Strength · Barbell", "Cardio · Other", "Mobility". */
export const exerciseMeta = (e: Exercise) =>
  e.equipment === "None" ? categoryOf(e) : `${categoryOf(e)} · ${e.equipment}`;

/** Equipment preselected for a new exercise of a category. */
export const defaultEquipment = (c: ExerciseCategory): Equipment =>
  c === "Strength" ? "Barbell" : "None";

/**
 * Default exercises. IDs are permanent: v0.4 derived them from the original
 * names, so seed_6 keeps its "overhead-press" ID after the rename to
 * Military Press. Never reuse or renumber an ID.
 */
export const SEED_EXERCISES: readonly SeedExercise[] = [
  { id: "seed_1_bench-press", name: "Bench Press", equipment: "Barbell" },
  {
    id: "seed_2_incline-bench-press",
    name: "Incline Bench Press",
    equipment: "Barbell",
  },
  { id: "seed_3_squat", name: "Squat", equipment: "Barbell" },
  { id: "seed_4_deadlift", name: "Deadlift", equipment: "Barbell" },
  {
    id: "seed_5_romanian-deadlift",
    name: "Romanian Deadlift",
    equipment: "Barbell",
  },
  { id: "seed_6_overhead-press", name: "Military Press", equipment: "Barbell" },
  { id: "seed_7_bent-over-row", name: "Bent-over Row", equipment: "Barbell" },
  { id: "seed_8_dumbbell-row", name: "Dumbbell Row", equipment: "Dumbbell" },
  { id: "seed_9_dumbbell-fly", name: "Dumbbell Fly", equipment: "Dumbbell" },
  { id: "seed_10_dumbbell-curl", name: "Dumbbell Curl", equipment: "Dumbbell" },
  { id: "seed_11_hammer-curl", name: "Hammer Curl", equipment: "Dumbbell" },
  {
    id: "seed_12_triceps-extension",
    name: "Triceps Extension",
    equipment: "Dumbbell",
  },
  { id: "seed_13_lateral-raise", name: "Lateral Raise", equipment: "Dumbbell" },
  { id: "seed_14_lunge", name: "Lunge", equipment: "Bodyweight" },
  { id: "seed_15_push-up", name: "Push-up", equipment: "Bodyweight" },
  { id: "seed_16_pull-up", name: "Pull-up", equipment: "Bodyweight" },
  // Added in library version 2 (LOADED v0.5).
  {
    id: "seed_17_tricep-pull-down",
    name: "Tricep Pull Down",
    equipment: "Cable",
  },
  { id: "seed_18_lat-pulldown", name: "Lat Pulldown", equipment: "Cable" },
  {
    id: "seed_19_rear-delt-extension",
    name: "Rear Delt Extension",
    equipment: "Cable",
  },
  {
    id: "seed_20_back-extension",
    name: "Back Extension",
    equipment: "Bodyweight",
  },
  { id: "seed_21_side-lat-row", name: "Side Lat Row", equipment: "Dumbbell" },
  // Added in library version 3 (LOADED v0.6): selectable entries only.
  ...cardio([
    ["seed_22_kicks-on-pads", "Kicks on Pads", "Other"],
    ["seed_23_walking", "Walking", "None"],
    ["seed_24_running", "Running", "None"],
    ["seed_25_cycling", "Cycling", "Other"],
    ["seed_26_jump-rope", "Jump Rope", "Other"],
    ["seed_27_rowing-machine", "Rowing Machine", "Other"],
  ]),
  ...mobility([
    ["seed_28_shoulder-circles", "Shoulder Circles"],
    ["seed_29_hip-circles", "Hip Circles"],
    ["seed_30_cat-cow", "Cat-Cow"],
    ["seed_31_thoracic-rotation", "Thoracic Rotation"],
    ["seed_32_hip-flexor-stretch", "Hip Flexor Stretch"],
    ["seed_33_hamstring-stretch", "Hamstring Stretch"],
    ["seed_34_calf-stretch", "Calf Stretch"],
  ]),
];

function cardio(list: [string, string, Equipment][]): SeedExercise[] {
  return list.map(([id, name, equipment]) => ({
    id,
    name,
    equipment,
    category: "Cardio",
  }));
}
function mobility(list: [string, string][]): SeedExercise[] {
  return list.map(([id, name]) => ({
    id,
    name,
    equipment: "None",
    category: "Mobility",
  }));
}

export const seedExercise = (seed: SeedExercise, now: number): Exercise => ({
  ...seed,
  createdAt: now,
  updatedAt: now,
});

export const seedLibrary = (now: number): Exercise[] =>
  SEED_EXERCISES.map((seed) => seedExercise(seed, now));

/** Seeds missing by both ID and name (case-insensitive). */
export function missingSeeds(
  library: Exercise[],
  seeds: readonly SeedExercise[] = SEED_EXERCISES,
): SeedExercise[] {
  const ids = new Set(library.map((e) => e.id));
  const names = new Set(library.map((e) => e.name.trim().toLowerCase()));
  return seeds.filter(
    (s) => !ids.has(s.id) && !names.has(s.name.toLowerCase()),
  );
}

export type ExerciseInput = {
  name: string;
  equipment: Equipment;
  /** Defaults to Strength. */
  category?: ExerciseCategory;
  notes?: string;
};

export function validateExerciseInput(
  input: ExerciseInput,
  library: Exercise[],
  editingId?: string,
): string | null {
  const name = input.name.trim();
  if (!name) return "Name is required";
  if (name.length > 60) return "Keep names under 60 characters";
  const clash = library.find(
    (e) => e.id !== editingId && e.name.toLowerCase() === name.toLowerCase(),
  );
  return clash ? `"${clash.name}" already exists` : null;
}

export function createExercise(
  library: Exercise[],
  input: ExerciseInput,
  now: number,
  id = newId("ex"),
): Exercise[] {
  const notes = input.notes?.trim();
  return [
    ...library,
    {
      id,
      name: input.name.trim(),
      equipment: input.equipment,
      category: input.category ?? "Strength",
      ...(notes ? { notes } : {}),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

/**
 * Edits in place: same id and createdAt, other stored fields kept. Fields
 * the input leaves out (category, notes) stay as stored, so a legacy
 * exercise without a category is not rewritten to gain one.
 */
export function updateExercise(
  library: Exercise[],
  id: string,
  input: ExerciseInput,
  now: number,
): Exercise[] {
  return library.map((e) => {
    if (e.id !== id) return e;
    const next: Exercise = {
      ...e,
      name: input.name.trim(),
      equipment: input.equipment,
      updatedAt: now,
    };
    // Category is library metadata only; saved workouts are not touched.
    if (input.category) next.category = input.category;
    if (input.notes !== undefined) {
      const notes = input.notes.trim();
      if (notes) next.notes = notes;
      else delete next.notes;
    }
    return next;
  });
}

/** Templates and sessions keep their own snapshots, so deletion is safe. */
export const deleteExercise = (library: Exercise[], id: string) =>
  library.filter((e) => e.id !== id);

export const snapshot = (e: Exercise): ExerciseSnapshot => ({
  id: e.id,
  name: e.name,
  equipment: e.equipment,
});

export type CategoryFilter = ExerciseCategory | "All";

/** Name/equipment search, optionally narrowed to one category. */
export function searchExercises(
  library: Exercise[],
  query: string,
  category: CategoryFilter = "All",
) {
  const q = query.trim().toLowerCase();
  const sorted = [...library]
    .filter((e) => category === "All" || categoryOf(e) === category)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!q) return sorted;
  return sorted.filter(
    (e) =>
      e.name.toLowerCase().includes(q) || e.equipment.toLowerCase().includes(q),
  );
}
