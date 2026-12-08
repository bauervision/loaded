export const EQUIPMENT = [
  "Barbell",
  "Dumbbell",
  "Cable",
  "Bodyweight",
  "Bench",
  "Other",
  /** Cardio and mobility movements that need no equipment (v0.6). */
  "None",
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

/** What an exercise trains; independent of equipment and of block types. */
export const EXERCISE_CATEGORIES = ["Strength", "Cardio", "Mobility"] as const;
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export type Exercise = {
  id: string;
  name: string;
  equipment: Equipment;
  /** Absent on exercises saved before v0.6; those are Strength. */
  category?: ExerciseCategory;
  notes?: string;
  createdAt: number;
  updatedAt: number;
};

/** Frozen copy of an exercise stored inside templates and sessions. */
export type ExerciseSnapshot = {
  id: string;
  name: string;
  equipment: Equipment;
};

export type WorkoutType = "superset" | "sets";

export type BlockExercise = {
  exercise: ExerciseSnapshot;
  targetReps: number;
  /** Pounds, as entered. null = no target. */
  targetWeight: number | null;
};

/** A superset block lists 1+ exercises; a standard-set block lists exactly one. */
export type Block = {
  id: string;
  name: string;
  /** Rounds for supersets, sets for standard blocks. */
  rounds: number;
  exercises: BlockExercise[];
};

export type WorkoutTemplate = {
  id: string;
  name: string;
  type: WorkoutType;
  blocks: Block[];
  timerEnabled: boolean;
  createdAt: number;
  updatedAt: number;
};

export type OccurrenceStatus = "pending" | "completed" | "skipped";

/** One planned performance of one exercise in one round/set of one block. */
export type Occurrence = {
  id: string;
  blockIndex: number;
  blockId: string;
  blockName: string;
  /** 1-based round (superset) or set (standard) number. */
  round: number;
  exerciseIndex: number;
  exercise: ExerciseSnapshot;
  targetReps: number;
  targetWeight: number | null;
  status: OccurrenceStatus;
  actualReps?: number;
  actualWeight?: number;
  /** Time the occurrence was completed or skipped. */
  completedAt?: number;
};

export type TimerState = {
  visible: boolean;
  accumulatedMs: number;
  /** Epoch ms when tracking last (re)started; null while paused or stopped. */
  runningSince: number | null;
};

export type SessionStatus = "active" | "completed" | "ended";

export type WorkoutSession = {
  id: string;
  templateId: string | null;
  name: string;
  type: WorkoutType;
  blocks: Block[];
  occurrences: Occurrence[];
  status: SessionStatus;
  timerEnabled: boolean;
  timer: TimerState;
  startedAt: number;
  finishedAt?: number;
};

export type PerformanceRecord = {
  exerciseId: string;
  exerciseName: string;
  sessionId: string;
  blockId: string;
  round: number;
  targetReps: number;
  actualReps: number | null;
  actualWeight: number | null;
  completedAt: number;
  status: "completed" | "skipped";
};
