import {
  newPlanBlock,
  newStrengthItem,
  setCircuitRounds,
  type CircuitBlock,
  type PlannedWorkout,
  type SetTarget,
} from "./plan";
import type { Block, ExerciseSnapshot, WorkoutTemplate } from "./types";

export const ex = (id: string, name = id): ExerciseSnapshot => ({
  id,
  name,
  equipment: "Barbell",
});

export function block(
  id: string,
  rounds: number,
  exercises: Array<
    ExerciseSnapshot | [ExerciseSnapshot, number, number | null]
  >,
): Block {
  return {
    id,
    name: id,
    rounds,
    exercises: exercises.map((x) =>
      Array.isArray(x)
        ? { exercise: x[0], targetReps: x[1], targetWeight: x[2] }
        : { exercise: x, targetReps: 10, targetWeight: null },
    ),
  };
}

export const template = (
  blocks: Block[],
  type: WorkoutTemplate["type"] = "superset",
): WorkoutTemplate => ({
  id: "tpl1",
  name: "Push Day",
  type,
  blocks,
  timerEnabled: true,
  createdAt: 1,
  updatedAt: 1,
});

// ---- Weekly plan fixtures ----

let n = 0;
export const planId = (p: string) => `${p}_${++n}`;
const id = planId;
const set = (lb: number | null, reps: SetTarget["reps"]): SetTarget => ({
  id: id("set"),
  load: lb === null ? { kind: "unset" } : { kind: "weight", lb },
  reps,
  notes: "",
});
const amrap = { kind: "amrap", goal: null } as const;
const fixed = (reps: number) => ({ kind: "fixed", reps }) as const;

/** The operator's example Monday workout (test data only). */
export function mondayExample(): PlannedWorkout {
  const circuit = setCircuitRounds(
    newPlanBlock("circuit", id) as CircuitBlock,
    3,
    id,
  );
  const press = newStrengthItem(
    ex("seed_6_overhead-press", "Military Press"),
    3,
    id,
  );
  press.warmup = [set(110, fixed(15))];
  press.working = [set(130, amrap), set(140, amrap), set(150, amrap)];
  const bench = newStrengthItem(ex("seed_1_bench-press", "Bench Press"), 3, id);
  bench.warmup = [set(150, fixed(20))];
  bench.working = [set(180, amrap), set(190, amrap), set(200, amrap)];
  const rows = newStrengthItem(
    ex("seed_7_bent-over-row", "Bent-over Row"),
    3,
    id,
  );
  const triceps = newStrengthItem(
    ex("seed_17_tricep-pull-down", "Tricep Pull Down"),
    3,
    id,
  );
  const isolation = newPlanBlock("exercises", id);
  const cardio = newPlanBlock("cardio", id);
  const stretch = newPlanBlock("stretch", id);
  return {
    id: "pw_monday",
    name: "Strength Training",
    plannedMinutes: null,
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        ...circuit,
        name: "Strength circuit",
        items: [press, bench, rows, triceps],
      },
      {
        ...isolation,
        name: "Isolation",
        items: [
          newStrengthItem(
            ex("seed_19_rear-delt-extension", "Rear Delt Extension"),
            0,
            id,
          ),
          newStrengthItem(ex("seed_10_dumbbell-curl", "Dumbbell Curl"), 0, id),
        ],
      } as PlannedWorkout["blocks"][number],
      {
        ...cardio,
        items: [
          {
            id: id("item"),
            kind: "cardio",
            name: "Kicks on pads",
            target: { kind: "reps", reps: 100 },
            notes: "",
          },
        ],
      } as PlannedWorkout["blocks"][number],
      stretch,
    ],
  };
}
