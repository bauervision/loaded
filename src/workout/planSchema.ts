/** Defensive runtime validation of persisted plan data. */
import {
  DISTANCE_UNITS,
  PLAN_LIMITS,
  WEEKDAYS,
  namedTargetError,
  setTargetError,
  type BlockTiming,
  type CardioTarget,
  type DayPlan,
  type Load,
  type PlannedWorkout,
  type RepTarget,
  type SetTarget,
  type StretchTarget,
  type WeeklySchedule,
} from "./plan";
import {
  MAX_BLOCK_ROUNDS,
  type BlockSessionTrack,
  type ItemTimerTrack,
  type PlannedSession,
} from "./plannedSession";
import { EQUIPMENT } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isId = (v: unknown): v is string => isStr(v) && v.length > 0;
const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isAmount = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const isTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const isNullable = <T>(v: unknown, check: (v: unknown) => v is T) =>
  v === null || check(v);
const isList = (v: unknown, max: number): v is unknown[] =>
  Array.isArray(v) && v.length <= max;

const isLoad = (v: unknown): v is Load =>
  isObj(v) &&
  (v.kind === "unset" ||
    v.kind === "bodyweight" ||
    (v.kind === "weight" && isAmount(v.lb, 100_000)));

const isReps = (v: unknown): v is RepTarget => {
  if (!isObj(v)) return false;
  const max = PLAN_LIMITS.reps;
  if (v.kind === "unset") return true;
  if (v.kind === "fixed") return isInt(v.reps, 0, max);
  if (v.kind === "range") return isInt(v.min, 0, max) && isInt(v.max, 0, max);
  if (v.kind === "amrap") return v.goal === null || isInt(v.goal, 1, max);
  return false;
};

const isSet = (v: unknown): v is SetTarget =>
  isObj(v) &&
  isId(v.id) &&
  isLoad(v.load) &&
  isReps(v.reps) &&
  isStr(v.notes) &&
  setTargetError(v as SetTarget) === null;

const isSets = (v: unknown) => isList(v, PLAN_LIMITS.sets) && v.every(isSet);

const isSnapshot = (v: unknown) =>
  isObj(v) &&
  isId(v.id) &&
  isStr(v.name) &&
  (EQUIPMENT as readonly unknown[]).includes(v.equipment);

const isStrength = (v: unknown) =>
  isObj(v) &&
  isId(v.id) &&
  v.kind === "strength" &&
  isSnapshot(v.exercise) &&
  isSets(v.warmup) &&
  isSets(v.working) &&
  isStr(v.notes) &&
  (v.trackTime === undefined || typeof v.trackTime === "boolean");

const isCardioTarget = (v: unknown): v is CardioTarget =>
  isObj(v) &&
  (v.kind === "unset" ||
    (v.kind === "reps" && isInt(v.reps, 0, PLAN_LIMITS.reps)) ||
    (v.kind === "duration" && isInt(v.seconds, 1, PLAN_LIMITS.seconds)) ||
    (v.kind === "distance" &&
      isAmount(v.amount, PLAN_LIMITS.distance) &&
      (DISTANCE_UNITS as readonly unknown[]).includes(v.unit)));

const isStretchTarget = (v: unknown): v is StretchTarget =>
  isObj(v) &&
  (v.kind === "unset" ||
    (v.kind === "hold" && isInt(v.seconds, 1, PLAN_LIMITS.seconds)) ||
    (v.kind === "reps" && isInt(v.reps, 0, PLAN_LIMITS.reps)));

const isNamedItem = (v: unknown, kind: string) =>
  isObj(v) &&
  isId(v.id) &&
  v.kind === kind &&
  // Optional: free-text entries from before v0.6 have no library reference.
  (v.exercise === undefined || isSnapshot(v.exercise)) &&
  isStr(v.name) &&
  isStr(v.notes) &&
  (v.trackTime === undefined || typeof v.trackTime === "boolean") &&
  (kind === "cardio" ? isCardioTarget(v.target) : isStretchTarget(v.target)) &&
  !namedTargetError(v.target as CardioTarget | StretchTarget);

const seconds = (v: unknown): v is number => isInt(v, 0, PLAN_LIMITS.seconds);
const minutes = (v: unknown): v is number => isInt(v, 1, PLAN_LIMITS.minutes);

const isTiming = (v: unknown): v is BlockTiming =>
  isObj(v) &&
  isNullable(v.minutes, minutes) &&
  isNullable(v.restSeconds, seconds) &&
  isNullable(v.roundRestSeconds, seconds);

const isBlock = (v: unknown) => {
  if (
    !isObj(v) ||
    !isId(v.id) ||
    !isStr(v.name) ||
    !isTiming(v.timing) ||
    !isList(v.items, PLAN_LIMITS.items)
  )
    return false;
  const items = v.items;
  if (v.kind === "circuit")
    return (
      isInt(v.rounds, ...PLAN_LIMITS.rounds) &&
      items.every(
        (x) =>
          isStrength(x) &&
          (x as { working: unknown[] }).working.length === v.rounds,
      )
    );
  if (v.kind === "exercises") return items.every(isStrength);
  if (v.kind === "cardio") return items.every((x) => isNamedItem(x, "cardio"));
  if (v.kind === "stretch")
    return items.every((x) => isNamedItem(x, "stretch"));
  return false;
};

export const isPlannedWorkout = (v: unknown): v is PlannedWorkout =>
  isObj(v) &&
  isId(v.id) &&
  isStr(v.name) &&
  v.name.trim().length > 0 &&
  isNullable(v.plannedMinutes, minutes) &&
  (v.timed === undefined || typeof v.timed === "boolean") &&
  isList(v.blocks, PLAN_LIMITS.blocks) &&
  v.blocks.every(isBlock) &&
  isTime(v.createdAt) &&
  isTime(v.updatedAt);

const isBlockTrack = (v: unknown): v is BlockSessionTrack =>
  isObj(v) &&
  isId(v.blockId) &&
  isTime(v.accumulatedMs) &&
  (v.activeSince === null || isTime(v.activeSince)) &&
  isInt(v.rounds, 0, MAX_BLOCK_ROUNDS);

const isItemTimer = (v: unknown): v is ItemTimerTrack =>
  isObj(v) &&
  isId(v.itemId) &&
  isId(v.blockId) &&
  isStr(v.itemName) &&
  (v.exerciseId === undefined || isId(v.exerciseId)) &&
  (v.goalLabel === undefined || isStr(v.goalLabel)) &&
  isTime(v.accumulatedMs) &&
  (v.runningSince === null || isTime(v.runningSince)) &&
  (v.status === "idle" || v.status === "running" || v.status === "done");

export const isPlannedSession = (v: unknown): v is PlannedSession =>
  isObj(v) &&
  isId(v.id) &&
  v.format === "planned" &&
  isId(v.plannedWorkoutId) &&
  isStr(v.name) &&
  v.name.trim().length > 0 &&
  isNullable(v.plannedMinutes, minutes) &&
  (v.timed === undefined || typeof v.timed === "boolean") &&
  isList(v.blocks, PLAN_LIMITS.blocks) &&
  v.blocks.every(isBlock) &&
  isTime(v.startedAt) &&
  (v.quick === undefined || typeof v.quick === "boolean") &&
  (v.currentBlockIndex === undefined ||
    isInt(v.currentBlockIndex, 0, PLAN_LIMITS.blocks)) &&
  (v.blockStats === undefined ||
    (isList(v.blockStats, PLAN_LIMITS.blocks) &&
      v.blockStats.every(isBlockTrack))) &&
  (v.itemTimers === undefined ||
    (isList(v.itemTimers, PLAN_LIMITS.blocks * PLAN_LIMITS.items) &&
      v.itemTimers.every(isItemTimer))) &&
  ((v.status === "active" && v.finishedAt === undefined) ||
    (v.status === "ended" && isTime(v.finishedAt)));

const isDayPlan = (v: unknown): v is DayPlan =>
  isObj(v) &&
  (v.status === "rest" ||
    v.status === "unplanned" ||
    (v.status === "active" && isId(v.workoutId)));

export const isSchedule = (v: unknown): v is WeeklySchedule =>
  isObj(v) &&
  isObj(v.days) &&
  Object.entries(v.days).every(
    ([day, plan]) =>
      (WEEKDAYS as readonly string[]).includes(day) && isDayPlan(plan),
  );
