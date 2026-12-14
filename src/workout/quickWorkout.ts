/**
 * Pure Quick Workout generator. No storage, clocks or UI.
 *
 * Generates N distinct circuits ("Circuit 1", "Circuit 2", ...) from the
 * user's exercise library with customizable exercise counts per circuit
 * (e.g. [3, 2, 2]). No countdown timers are invented: the user moves through
 * each circuit on their own time and advances when ready.
 */
import { categoryOf, snapshot } from "./library";
import {
  newPlanBlock,
  newStrengthItem,
  type CardioBlock,
  type CardioItem,
  type CircuitBlock,
  type IdFn,
  type PlanBlock,
  type PlannedWorkout,
  type StrengthItem,
  type StretchBlock,
  type StretchItem,
} from "./plan";
import type { PlannedSession } from "./plannedSession";
import type { Exercise, ExerciseCategory } from "./types";

export const QUICK_MIN_CIRCUITS = 1;
export const QUICK_MAX_CIRCUITS = 10;
export const QUICK_MIN_EXERCISES = 1;
export const QUICK_MAX_EXERCISES = 8;
export const DEFAULT_EXERCISES_PER_CIRCUIT = 3;

export const DEFAULT_QUICK_CIRCUITS: Record<ExerciseCategory, number> = {
  Strength: 2,
  Cardio: 2,
  Mobility: 2,
};

export function formatQuickWorkoutName(
  category: ExerciseCategory,
  circuits: number,
): string {
  return `${category}: ${circuits} ${circuits === 1 ? "circuit" : "circuits"}`;
}

export function clampCircuitCount(n: number): number {
  return Math.max(
    QUICK_MIN_CIRCUITS,
    Math.min(QUICK_MAX_CIRCUITS, Math.round(n)),
  );
}

export function clampExercisesPerCircuit(n: number): number {
  return Math.max(
    QUICK_MIN_EXERCISES,
    Math.min(QUICK_MAX_EXERCISES, Math.round(n)),
  );
}

export function defaultCircuitSizes(
  count: number,
  perCircuit = DEFAULT_EXERCISES_PER_CIRCUIT,
): number[] {
  const safeCount = clampCircuitCount(count);
  const safeSize = clampExercisesPerCircuit(perCircuit);
  return Array.from({ length: safeCount }, () => safeSize);
}

/** Keeps existing per-circuit exercise counts when adding or removing circuits. */
export function resizeCircuitSizes(
  current: readonly number[],
  nextCount: number,
  fallbackSize = DEFAULT_EXERCISES_PER_CIRCUIT,
): number[] {
  const safeCount = clampCircuitCount(nextCount);
  const safeFallback = clampExercisesPerCircuit(fallbackSize);
  if (safeCount <= current.length) return current.slice(0, safeCount);
  return [
    ...current,
    ...Array.from({ length: safeCount - current.length }, () => safeFallback),
  ];
}

function shuffle<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Deals `count` exercises from `deck` without duplicating within a circuit
 * whenever the pool has enough unique exercises. Refills from a freshly
 * shuffled pool only after all unique exercises have been used across circuits.
 */
function dealExercises(
  pool: readonly Exercise[],
  deck: Exercise[],
  count: number,
  preferEquipmentVariety: boolean,
  rng: () => number,
): Exercise[] {
  const picked: Exercise[] = [];
  const usedInCircuit = new Set<string>();
  const usedEquip = new Set<string>();

  const refill = () => {
    deck.push(...shuffle(pool, rng));
  };

  while (picked.length < count) {
    if (deck.length === 0) refill();

    // Prefer an exercise not yet in this circuit (and varied equipment for Strength).
    let idx = -1;
    if (preferEquipmentVariety) {
      idx = deck.findIndex(
        (e) => !usedInCircuit.has(e.id) && !usedEquip.has(e.equipment),
      );
    }
    if (idx === -1) {
      idx = deck.findIndex((e) => !usedInCircuit.has(e.id));
    }
    if (idx === -1 && usedInCircuit.size < pool.length) {
      // Deck only holds exercises already in this circuit; refill to find unused ones.
      refill();
      idx = deck.findIndex((e) => !usedInCircuit.has(e.id));
    }
    if (idx === -1) idx = 0;

    const [ex] = deck.splice(idx, 1);
    picked.push(ex);
    usedInCircuit.add(ex.id);
    usedEquip.add(ex.equipment);
  }
  return picked;
}

function makeItem(
  category: ExerciseCategory,
  exercise: Exercise,
  id: IdFn,
): StrengthItem | CardioItem | StretchItem {
  if (category === "Strength")
    return newStrengthItem(snapshot(exercise), 1, id);
  if (category === "Cardio")
    return {
      id: id("item"),
      kind: "cardio",
      exercise: snapshot(exercise),
      name: exercise.name,
      target: { kind: "unset" },
      notes: "",
    };
  return {
    id: id("item"),
    kind: "stretch",
    exercise: snapshot(exercise),
    name: exercise.name,
    target: { kind: "unset" },
    notes: "",
  };
}

function makeCircuitBlock(
  category: ExerciseCategory,
  index: number,
  chosen: readonly Exercise[],
  id: IdFn,
): PlanBlock {
  const name = `Circuit ${index + 1}`;
  const timing = { minutes: null, restSeconds: null, roundRestSeconds: null };
  if (category === "Strength") {
    const base = newPlanBlock("circuit", id) as CircuitBlock;
    return {
      ...base,
      name,
      rounds: 1,
      timing,
      items: chosen.map((e) => makeItem("Strength", e, id) as StrengthItem),
    };
  }
  if (category === "Cardio") {
    const base = newPlanBlock("cardio", id) as CardioBlock;
    return {
      ...base,
      name,
      timing,
      items: chosen.map((e) => makeItem("Cardio", e, id) as CardioItem),
    };
  }
  const base = newPlanBlock("stretch", id) as StretchBlock;
  return {
    ...base,
    name,
    timing,
    items: chosen.map((e) => makeItem("Mobility", e, id) as StretchItem),
  };
}

export type QuickWorkoutOptions = {
  category: ExerciseCategory;
  /** Number of exercises to generate in each circuit, e.g. [3, 2, 2]. */
  circuitSizes: readonly number[];
  exercises: readonly Exercise[];
  now: number;
  id: IdFn;
  rng?: () => number;
};

/**
 * Generates an unsaved PlannedWorkout with one block per circuit ("Circuit 1",
 * "Circuit 2", ...). Returns null if no exercises exist in that category.
 */
export function generateQuickWorkout({
  category,
  circuitSizes,
  exercises,
  now,
  id,
  rng = Math.random,
}: QuickWorkoutOptions): PlannedWorkout | null {
  const pool = exercises.filter((e) => categoryOf(e) === category);
  if (pool.length === 0) return null;

  const sizes =
    circuitSizes.length > 0
      ? circuitSizes.slice(0, QUICK_MAX_CIRCUITS).map(clampExercisesPerCircuit)
      : defaultCircuitSizes(DEFAULT_QUICK_CIRCUITS[category]);

  const deck = shuffle(pool, rng);
  const preferVariety = category === "Strength";
  const blocks = sizes.map((size, i) =>
    makeCircuitBlock(
      category,
      i,
      dealExercises(pool, deck, size, preferVariety, rng),
      id,
    ),
  );

  return {
    id: id("qw"),
    name: formatQuickWorkoutName(category, blocks.length),
    plannedMinutes: null,
    blocks,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Adjusts one circuit's exercise count in place without reshuffling the other
 * circuits: shrinking trims the tail; growing deals fresh unused exercises.
 */
export function adjustQuickCircuitSize(
  workout: PlannedWorkout,
  circuitIndex: number,
  nextSize: number,
  category: ExerciseCategory,
  exercises: readonly Exercise[],
  id: IdFn,
  rng = Math.random,
): PlannedWorkout {
  const block = workout.blocks[circuitIndex];
  if (!block) return workout;
  const targetSize = clampExercisesPerCircuit(nextSize);
  if (block.items.length === targetSize) return workout;

  const pool = exercises.filter((e) => categoryOf(e) === category);
  if (pool.length === 0) return workout;

  let nextItems = [...block.items];
  if (targetSize < nextItems.length) {
    nextItems = nextItems.slice(0, targetSize);
  } else {
    const usedEverywhere = new Set<string>();
    const usedHere = new Set<string>();
    workout.blocks.forEach((b, idx) => {
      for (const item of b.items) {
        const exId =
          item.kind === "strength" ? item.exercise.id : item.exercise?.id;
        if (exId) {
          usedEverywhere.add(exId);
          if (idx === circuitIndex) usedHere.add(exId);
        }
      }
    });
    const unusedAnywhere = shuffle(
      pool.filter((e) => !usedEverywhere.has(e.id)),
      rng,
    );
    const unusedHere = shuffle(
      pool.filter((e) => usedEverywhere.has(e.id) && !usedHere.has(e.id)),
      rng,
    );
    const deck = [...unusedAnywhere, ...unusedHere];
    const need = targetSize - nextItems.length;
    const added = dealExercises(pool, deck, need, category === "Strength", rng);
    nextItems.push(...added.map((e) => makeItem(category, e, id)));
  }

  return {
    ...workout,
    blocks: workout.blocks.map((b, i) =>
      i === circuitIndex ? ({ ...b, items: nextItems } as PlanBlock) : b,
    ),
  };
}

/**
 * Adds or removes circuits in place while preserving existing circuits and
 * their exercises.
 */
export function resizeQuickWorkout(
  workout: PlannedWorkout,
  nextCount: number,
  category: ExerciseCategory,
  exercises: readonly Exercise[],
  id: IdFn,
  rng = Math.random,
): PlannedWorkout {
  const safeCount = clampCircuitCount(nextCount);
  if (safeCount === workout.blocks.length) return workout;
  const name = formatQuickWorkoutName(category, safeCount);
  if (safeCount < workout.blocks.length) {
    return {
      ...workout,
      name,
      blocks: workout.blocks.slice(0, safeCount),
    };
  }
  const pool = exercises.filter((e) => categoryOf(e) === category);
  if (pool.length === 0) return workout;

  const used = new Set<string>();
  for (const b of workout.blocks) {
    for (const item of b.items) {
      const exId =
        item.kind === "strength" ? item.exercise.id : item.exercise?.id;
      if (exId) used.add(exId);
    }
  }
  const deck = [
    ...shuffle(
      pool.filter((e) => !used.has(e.id)),
      rng,
    ),
    ...shuffle(
      pool.filter((e) => used.has(e.id)),
      rng,
    ),
  ];
  const added: PlanBlock[] = [];
  for (let i = workout.blocks.length; i < safeCount; i++) {
    added.push(
      makeCircuitBlock(
        category,
        i,
        dealExercises(
          pool,
          deck,
          DEFAULT_EXERCISES_PER_CIRCUIT,
          category === "Strength",
          rng,
        ),
        id,
      ),
    );
  }
  return {
    ...workout,
    name,
    blocks: [...workout.blocks, ...added],
  };
}

/**
 * Shuffles only the unlocked circuits in place, keeping locked circuits
 * identical (same id, name, and exercises) and preserving every circuit's
 * exercise count. Prioritizes exercises not used in locked circuits and not
 * previously shown in the unlocked circuits whenever the library allows.
 */
export function shuffleUnlockedQuickCircuits(
  workout: PlannedWorkout,
  lockedBlockIds: ReadonlySet<string>,
  category: ExerciseCategory,
  exercises: readonly Exercise[],
  id: IdFn,
  rng = Math.random,
): PlannedWorkout {
  const unlockedBlocks = workout.blocks.filter(
    (b) => !lockedBlockIds.has(b.id),
  );
  if (unlockedBlocks.length === 0) return workout;

  const pool = exercises.filter((e) => categoryOf(e) === category);
  if (pool.length === 0) return workout;

  const exerciseIdsOf = (blocks: readonly PlanBlock[]) => {
    const ids = new Set<string>();
    for (const b of blocks) {
      for (const item of b.items) {
        const exId =
          item.kind === "strength" ? item.exercise.id : item.exercise?.id;
        if (exId) ids.add(exId);
      }
    }
    return ids;
  };

  const lockedBlocks = workout.blocks.filter((b) => lockedBlockIds.has(b.id));
  const lockedExIds = exerciseIdsOf(lockedBlocks);
  const prevUnlockedExIds = exerciseIdsOf(unlockedBlocks);
  const unlockedSlots = unlockedBlocks.reduce(
    (sum, b) => sum + b.items.length,
    0,
  );

  const notInLocked = pool.filter((e) => !lockedExIds.has(e.id));
  const inLocked = pool.filter((e) => lockedExIds.has(e.id));

  let deck: Exercise[];
  if (
    unlockedBlocks.length === 1 &&
    notInLocked.length <= unlockedSlots &&
    pool.length > unlockedSlots
  ) {
    // Only one circuit is unlocked and every non-locked exercise is already in
    // it; draw from the full pool (preferring exercises not currently in it)
    // so Shuffle still produces a fresh combination.
    deck = [
      ...shuffle(
        pool.filter((e) => !prevUnlockedExIds.has(e.id)),
        rng,
      ),
      ...shuffle(
        pool.filter((e) => prevUnlockedExIds.has(e.id)),
        rng,
      ),
    ];
  } else if (notInLocked.length >= unlockedSlots) {
    // Enough non-locked exercises to fill every unlocked circuit cleanly with
    // zero overlap against locked circuits; prefer brand-new ones first.
    deck = [
      ...shuffle(
        notInLocked.filter((e) => !prevUnlockedExIds.has(e.id)),
        rng,
      ),
      ...shuffle(
        notInLocked.filter((e) => prevUnlockedExIds.has(e.id)),
        rng,
      ),
    ];
  } else {
    deck = [
      ...shuffle(
        notInLocked.filter((e) => !prevUnlockedExIds.has(e.id)),
        rng,
      ),
      ...shuffle(
        notInLocked.filter((e) => prevUnlockedExIds.has(e.id)),
        rng,
      ),
      ...shuffle(inLocked, rng),
    ];
  }

  const preferVariety = category === "Strength";
  return {
    ...workout,
    blocks: workout.blocks.map((block) => {
      if (lockedBlockIds.has(block.id)) return block;
      const chosen = dealExercises(
        pool,
        deck,
        block.items.length,
        preferVariety,
        rng,
      );
      return {
        ...block,
        items: chosen.map((e) => makeItem(category, e, id)),
      } as PlanBlock;
    }),
  };
}

/** Converts a finished quick workout session snapshot into a saveable workout. */
export function workoutFromPlannedSession(
  session: PlannedSession,
  customName: string | undefined,
  now: number,
): PlannedWorkout {
  return {
    id: session.plannedWorkoutId,
    name: (customName ?? session.name).trim(),
    plannedMinutes: session.plannedMinutes,
    ...(session.timed ? { timed: true } : {}),
    blocks: structuredClone(session.blocks),
    createdAt: now,
    updatedAt: now,
  };
}
