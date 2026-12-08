/** Defensive runtime validation of persisted workout data. */
import type { AnySession } from "./plannedSession";
import { isPlannedSession } from "./planSchema";
import { EQUIPMENT, EXERCISE_CATEGORIES } from "./types";
import type {
  Block,
  Exercise,
  ExerciseSnapshot,
  Occurrence,
  TimerState,
  WorkoutSession,
  WorkoutTemplate,
} from "./types";
import { isNonNegativeNumber } from "./validation";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isId = (v: unknown): v is string => isStr(v) && v.length > 0;
const isInt = (v: unknown, min = 0): v is number =>
  Number.isInteger(v) && (v as number) >= min;
const isTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const isEquipment = (v: unknown) =>
  (EQUIPMENT as readonly unknown[]).includes(v);

export const isMeta = (v: unknown): v is { libraryVersion: number } =>
  isObj(v) && isInt(v.libraryVersion, 1);

export const isExercise = (v: unknown): v is Exercise =>
  isObj(v) &&
  isId(v.id) &&
  isStr(v.name) &&
  v.name.trim().length > 0 &&
  isEquipment(v.equipment) &&
  (v.category === undefined ||
    (EXERCISE_CATEGORIES as readonly unknown[]).includes(v.category)) &&
  (v.notes === undefined || isStr(v.notes)) &&
  isTime(v.createdAt) &&
  isTime(v.updatedAt);

const isSnapshot = (v: unknown): v is ExerciseSnapshot =>
  isObj(v) && isId(v.id) && isStr(v.name) && isEquipment(v.equipment);

const isBlock = (v: unknown): v is Block =>
  isObj(v) &&
  isId(v.id) &&
  isStr(v.name) &&
  isInt(v.rounds, 1) &&
  Array.isArray(v.exercises) &&
  v.exercises.length > 0 &&
  v.exercises.every(
    (x) =>
      isObj(x) &&
      isSnapshot(x.exercise) &&
      isInt(x.targetReps) &&
      (x.targetWeight === null || isNonNegativeNumber(x.targetWeight)),
  );

const isType = (v: unknown) => v === "superset" || v === "sets";

export const isTemplate = (v: unknown): v is WorkoutTemplate =>
  isObj(v) &&
  isId(v.id) &&
  isStr(v.name) &&
  isType(v.type) &&
  Array.isArray(v.blocks) &&
  v.blocks.length > 0 &&
  v.blocks.every(isBlock) &&
  typeof v.timerEnabled === "boolean" &&
  isTime(v.createdAt) &&
  isTime(v.updatedAt);

const isOccurrence = (v: unknown): v is Occurrence =>
  isObj(v) &&
  isId(v.id) &&
  isInt(v.blockIndex) &&
  isId(v.blockId) &&
  isStr(v.blockName) &&
  isInt(v.round, 1) &&
  isInt(v.exerciseIndex) &&
  isSnapshot(v.exercise) &&
  isInt(v.targetReps) &&
  (v.targetWeight === null || isNonNegativeNumber(v.targetWeight)) &&
  (v.status === "pending" ||
    v.status === "skipped" ||
    (v.status === "completed" &&
      isInt(v.actualReps) &&
      isNonNegativeNumber(v.actualWeight))) &&
  (v.completedAt === undefined || isTime(v.completedAt));

const isTimer = (v: unknown): v is TimerState =>
  isObj(v) &&
  typeof v.visible === "boolean" &&
  isNonNegativeNumber(v.accumulatedMs) &&
  (v.runningSince === null || isTime(v.runningSince));

export const isSession = (v: unknown): v is WorkoutSession =>
  isObj(v) &&
  isId(v.id) &&
  (v.templateId === null || isStr(v.templateId)) &&
  isStr(v.name) &&
  isType(v.type) &&
  Array.isArray(v.blocks) &&
  v.blocks.every(isBlock) &&
  Array.isArray(v.occurrences) &&
  v.occurrences.length > 0 &&
  v.occurrences.every(isOccurrence) &&
  (v.status === "active" || v.status === "completed" || v.status === "ended") &&
  typeof v.timerEnabled === "boolean" &&
  isTimer(v.timer) &&
  isTime(v.startedAt) &&
  (v.finishedAt === undefined || isTime(v.finishedAt));

export const isAnySession = (v: unknown): v is AnySession =>
  isSession(v) || isPlannedSession(v);
