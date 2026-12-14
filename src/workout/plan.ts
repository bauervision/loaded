/**
 * Weekly exercise plan and flexible planned workouts. Pure data and helpers:
 * no storage, clocks or UI.
 *
 * Model overview
 * - WeeklySchedule: recurring Monday–Sunday assignments. A day is unplanned
 *   (absent), rest, or active with a reference to a reusable workout id.
 * - PlannedWorkout: reusable definition with ordered blocks. Blocks hold
 *   ordered items; strength items reference a stable library exercise id and
 *   keep warmup and working set targets separately.
 * - Cardio and mobility items reference a library exercise (v0.6). Items
 *   saved earlier are free text: `exercise` is absent and `name` is the
 *   text. Both forms load, display and save; nothing is matched by name.
 * - Targets are plans only. Future sessions must snapshot these targets and
 *   store actual results separately, so editing a workout never rewrites
 *   history.
 *
 * Circuit execution order (for the future runner): every warmup set of the
 * circuit's items, in item order, before round 1; then rounds 1..N, each
 * running the items in order using that round's working target.
 */
import type { ExerciseSnapshot, WorkoutTemplate } from "./types";

// ---- Weekly schedule -------------------------------------------------------

export const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const WEEKDAY_NAMES: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export const WEEKDAY_SHORT: Record<Weekday, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

/** Explicit day states. Unplanned is the absence of a stored entry. */
export type DayPlan =
  | { status: "unplanned" }
  | { status: "rest" }
  | { status: "active"; workoutId: string };

export type WeeklySchedule = {
  days: Partial<Record<Weekday, DayPlan>>;
};

export const emptySchedule = (): WeeklySchedule => ({ days: {} });

const JS_DAYS: readonly Weekday[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
];

/** Weekday in the device's local time zone (never UTC). */
export const localWeekday = (date: Date): Weekday => JS_DAYS[date.getDay()];

export const dayPlan = (s: WeeklySchedule, day: Weekday): DayPlan =>
  s.days[day] ?? { status: "unplanned" };

export function setDayPlan(
  s: WeeklySchedule,
  day: Weekday,
  plan: DayPlan,
): WeeklySchedule {
  const days = { ...s.days };
  if (plan.status === "unplanned") delete days[day];
  else days[day] = plan;
  return { days };
}

/** Weekdays (Monday first) whose active assignment references `workoutId`. */
export const daysUsing = (s: WeeklySchedule, workoutId: string): Weekday[] =>
  WEEKDAYS.filter((d) => {
    const p = s.days[d];
    return p?.status === "active" && p.workoutId === workoutId;
  });

export function listDays(days: Weekday[]): string {
  const names = days.map((d) => WEEKDAY_NAMES[d]);
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// ---- Planned workouts -----------------------------------------------------

/** Pounds, matching the rest of LOADED. Bodyweight means no external load. */
export type Load =
  { kind: "unset" } | { kind: "bodyweight" } | { kind: "weight"; lb: number };

export type RepTarget =
  | { kind: "unset" }
  | { kind: "fixed"; reps: number }
  | { kind: "range"; min: number; max: number }
  /** goal: optional rep target reserved for future progression rules. */
  | { kind: "amrap"; goal: number | null };

export type SetTarget = {
  id: string;
  load: Load;
  reps: RepTarget;
  notes: string;
};

export type StrengthItem = {
  id: string;
  kind: "strength";
  exercise: ExerciseSnapshot;
  /** Performed once, before working sets (before round 1 in a circuit). */
  warmup: SetTarget[];
  /** Exercises block: the sets. Circuit: exactly one entry per round. */
  working: SetTarget[];
  notes: string;
  /** Optional: track how long it takes to complete this exercise during a workout. */
  trackTime?: boolean;
};

export type CardioTarget =
  | { kind: "unset" }
  | { kind: "reps"; reps: number }
  | { kind: "duration"; seconds: number }
  | { kind: "distance"; amount: number; unit: DistanceUnit };
export const DISTANCE_UNITS = ["mi", "km", "m"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

/**
 * `name` is always the display name. Library-backed entries also carry the
 * exercise identity; free-text (pre-v0.6) entries do not.
 */
export type CardioItem = {
  id: string;
  kind: "cardio";
  exercise?: ExerciseSnapshot;
  name: string;
  target: CardioTarget;
  notes: string;
  /** Optional: track how long it takes to complete this goal during a workout. */
  trackTime?: boolean;
};

export type StretchTarget =
  | { kind: "unset" }
  | { kind: "hold"; seconds: number }
  | { kind: "reps"; reps: number };

/** Shown as Mobility; stored as "stretch" so saved blocks keep loading. */
export type StretchItem = {
  id: string;
  kind: "stretch";
  exercise?: ExerciseSnapshot;
  name: string;
  target: StretchTarget;
  notes: string;
  /** Optional: track how long it takes to complete this movement during a workout. */
  trackTime?: boolean;
};

/** Planned timing only; never enforced as a cutoff. null = not set. */
export type BlockTiming = {
  /** Planned block duration target, minutes. */
  minutes: number | null;
  /** Rest between exercises (circuit/cardio/stretch) or sets (exercises). */
  restSeconds: number | null;
  /** Circuits only: rest between rounds. */
  roundRestSeconds: number | null;
};

type BlockBase = { id: string; name: string; timing: BlockTiming };
export type CircuitBlock = BlockBase & {
  kind: "circuit";
  rounds: number;
  items: StrengthItem[];
};
export type ExercisesBlock = BlockBase & {
  kind: "exercises";
  items: StrengthItem[];
};
export type CardioBlock = BlockBase & { kind: "cardio"; items: CardioItem[] };
export type StretchBlock = BlockBase & {
  kind: "stretch";
  items: StretchItem[];
};
export type PlanBlock =
  CircuitBlock | ExercisesBlock | CardioBlock | StretchBlock;
export type BlockKind = PlanBlock["kind"];
export type PlanItem = PlanBlock["items"][number];

export type PlannedWorkout = {
  id: string;
  name: string;
  /** Planned overall duration target, minutes. */
  plannedMinutes: number | null;
  /**
   * Optional speed challenge: when true, finishing faster (or beating
   * `plannedMinutes`) is better. Otherwise, longer / more work is better.
   */
  timed?: boolean;
  blocks: PlanBlock[];
  createdAt: number;
  updatedAt: number;
};

export const PLAN_LIMITS = {
  blocks: 20,
  items: 20,
  sets: 20,
  rounds: [1, 20],
  reps: 1000,
  seconds: 36_000,
  minutes: 1_440,
  distance: 100_000,
  name: 60,
  notes: 200,
} as const;

export const BLOCK_LABELS: Record<BlockKind, string> = {
  circuit: "Circuit",
  exercises: "Exercises",
  cardio: "Cardio",
  stretch: "Mobility",
};

export type IdFn = (prefix: string) => string;

export const unsetSet = (id: IdFn): SetTarget => ({
  id: id("set"),
  load: { kind: "unset" },
  reps: { kind: "unset" },
  notes: "",
});

const emptyTiming = (): BlockTiming => ({
  minutes: null,
  restSeconds: null,
  roundRestSeconds: null,
});

export function newPlanBlock(kind: BlockKind, id: IdFn): PlanBlock {
  const base = {
    id: id("pblk"),
    name: BLOCK_LABELS[kind],
    timing: emptyTiming(),
  };
  if (kind === "circuit")
    return { ...base, kind, rounds: 3, items: [] as StrengthItem[] };
  if (kind === "exercises") return { ...base, kind, items: [] };
  if (kind === "cardio") return { ...base, kind, items: [] };
  return { ...base, kind, items: [] };
}

/** A new strength item has no targets: one unset working set per round. */
export function newStrengthItem(
  exercise: ExerciseSnapshot,
  workingSets: number,
  id: IdFn,
): StrengthItem {
  return {
    id: id("item"),
    kind: "strength",
    exercise: { ...exercise },
    warmup: [],
    working: Array.from({ length: workingSets }, () => unsetSet(id)),
    notes: "",
  };
}

export const newCardioItem = (
  exercise: ExerciseSnapshot,
  id: IdFn,
): CardioItem => ({
  id: id("item"),
  kind: "cardio",
  exercise: { ...exercise },
  name: exercise.name,
  target: { kind: "unset" },
  notes: "",
});

export const newStretchItem = (
  exercise: ExerciseSnapshot,
  id: IdFn,
): StretchItem => ({
  id: id("item"),
  kind: "stretch",
  exercise: { ...exercise },
  name: exercise.name,
  target: { kind: "unset" },
  notes: "",
});

/**
 * Prefilled, editable name for a new workout: the planned day (never the
 * current weekday), or a plain default outside a day context.
 */
export const defaultWorkoutName = (day?: Weekday) =>
  day ? `${WEEKDAY_NAMES[day]}'s Circuit` : "My Workout";

/** Point a cardio/mobility entry at a library exercise, keeping targets. */
export const linkNamedItem = <T extends CardioItem | StretchItem>(
  item: T,
  exercise: ExerciseSnapshot,
): T => ({ ...item, exercise: { ...exercise }, name: exercise.name });

export const newPlannedWorkout = (
  now: number,
  day?: Weekday,
): PlannedWorkout => ({
  id: "",
  name: defaultWorkoutName(day),
  plannedMinutes: null,
  blocks: [],
  createdAt: now,
  updatedAt: now,
});

/** Resize a circuit; added rounds start without targets (never invented). */
export function setCircuitRounds(
  block: CircuitBlock,
  rounds: number,
  id: IdFn,
): CircuitBlock {
  const [min, max] = PLAN_LIMITS.rounds;
  const n = Math.min(max, Math.max(min, Math.round(rounds)));
  return {
    ...block,
    rounds: n,
    items: block.items.map((item) => ({
      ...item,
      working: Array.from(
        { length: n },
        (_, i) => item.working[i] ?? unsetSet(id),
      ),
    })),
  };
}

/** Move an entry by `delta` positions; out-of-range moves are no-ops. */
export function move<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length)
    return [...list];
  const next = [...list];
  const [entry] = next.splice(index, 1);
  next.splice(to, 0, entry);
  return next;
}

const cloneSets = (sets: SetTarget[], id: IdFn) =>
  sets.map((s) => ({ ...structuredClone(s), id: id("set") }));

function cloneItem<T extends PlanItem>(item: T, id: IdFn): T {
  const copy = { ...structuredClone(item), id: id("item") };
  if (copy.kind === "strength") {
    copy.warmup = cloneSets(copy.warmup, id);
    copy.working = cloneSets(copy.working, id);
  }
  return copy;
}

/** Copy with fresh block/item/set ids; exercise identities are unchanged. */
export function cloneBlock<T extends PlanBlock>(block: T, id: IdFn): T {
  return {
    ...block,
    id: id("pblk"),
    timing: { ...block.timing },
    items: block.items.map((item) => cloneItem(item, id)),
  } as T;
}

export function uniqueCopyName(name: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map((n) => n.toLowerCase()));
  let next = `${name} (copy)`;
  for (let n = 2; names.has(next.toLowerCase()); n++)
    next = `${name} (copy ${n})`;
  return next;
}

/** Independent copy: editing it never changes the original. */
export function clonePlannedWorkout(
  source: PlannedWorkout,
  name: string,
  now: number,
  id: IdFn,
): PlannedWorkout {
  return {
    ...source,
    id: id("pw"),
    name,
    blocks: source.blocks.map((b) => cloneBlock(b, id)),
    createdAt: now,
    updatedAt: now,
  };
}

/** Number of working sets/rounds an item contributes to a block. */
export const isStrengthBlock = (
  b: PlanBlock,
): b is CircuitBlock | ExercisesBlock =>
  b.kind === "circuit" || b.kind === "exercises";

// ---- Validation of drafts ------------------------------------------------

const isWhole = (v: number, min: number, max: number) =>
  Number.isInteger(v) && v >= min && v <= max;
const isAmount = (v: number, max: number) =>
  Number.isFinite(v) && v >= 0 && v <= max;

/** A chosen target must have a positive value (0 means "not entered"). */
export function setTargetError(s: SetTarget): string | null {
  if (
    s.load.kind === "weight" &&
    !(s.load.lb > 0 && isAmount(s.load.lb, 100_000))
  )
    return "enter a weight or choose Bodyweight / Weight not set";
  const r = s.reps;
  if (r.kind === "fixed" && !isWhole(r.reps, 1, PLAN_LIMITS.reps))
    return "enter reps or choose Reps not set";
  if (r.kind === "range") {
    if (
      !isWhole(r.min, 1, PLAN_LIMITS.reps) ||
      !isWhole(r.max, 1, PLAN_LIMITS.reps)
    )
      return "invalid rep range";
    if (r.min > r.max) return "rep range minimum is above its maximum";
  }
  if (
    r.kind === "amrap" &&
    r.goal !== null &&
    !isWhole(r.goal, 1, PLAN_LIMITS.reps)
  )
    return "invalid AMRAP goal";
  return null;
}

export function namedTargetError(t: CardioTarget | StretchTarget): boolean {
  if (t.kind === "reps") return !isWhole(t.reps, 1, PLAN_LIMITS.reps);
  if (t.kind === "duration" || t.kind === "hold")
    return !isWhole(t.seconds, 1, PLAN_LIMITS.seconds);
  if (t.kind === "distance")
    return !(t.amount > 0 && isAmount(t.amount, PLAN_LIMITS.distance));
  return false;
}

/** Errors that prevent saving. Missing targets are allowed (outlines). */
export function validatePlannedWorkout(w: PlannedWorkout): string[] {
  const errors: string[] = [];
  if (!w.name.trim()) errors.push("Name your workout");
  if (
    w.plannedMinutes !== null &&
    !isWhole(w.plannedMinutes, 1, PLAN_LIMITS.minutes)
  )
    errors.push("Planned duration must be 1–1440 minutes");
  if (w.blocks.length > PLAN_LIMITS.blocks)
    errors.push(`Use at most ${PLAN_LIMITS.blocks} blocks`);
  w.blocks.forEach((b, i) => {
    const label = b.name.trim() || `Block ${i + 1}`;
    if (b.items.length > PLAN_LIMITS.items)
      errors.push(`${label}: at most ${PLAN_LIMITS.items} entries`);
    if (b.kind === "circuit") {
      if (!isWhole(b.rounds, ...PLAN_LIMITS.rounds))
        errors.push(`${label}: invalid round count`);
      if (b.items.some((x) => x.working.length !== b.rounds))
        errors.push(`${label}: every exercise needs one target per round`);
    }
    b.items.forEach((x) => {
      if (x.kind === "strength") {
        if (!x.exercise.id) errors.push(`${label}: choose every exercise`);
        if (
          x.warmup.length > PLAN_LIMITS.sets ||
          x.working.length > PLAN_LIMITS.sets
        )
          errors.push(`${label}: at most ${PLAN_LIMITS.sets} sets`);
        [...x.warmup, ...x.working].forEach((s) => {
          const e = setTargetError(s);
          if (e) errors.push(`${label} · ${x.exercise.name}: ${e}`);
        });
      } else {
        if (!x.name.trim())
          errors.push(
            `${label}: name every ${x.kind === "cardio" ? "activity" : "movement"}`,
          );
        if (namedTargetError(x.target))
          errors.push(
            `${label} · ${x.name.trim() || "entry"}: enter the target or choose Target not set`,
          );
      }
    });
  });
  return [...new Set(errors)];
}

// ---- Display helpers --------------------------------------------------------

export const NOT_SET = "Target not set";

const trimNumber = (n: number) => String(Math.round(n * 100) / 100);

export function formatLoad(l: Load): string | null {
  if (l.kind === "unset") return null;
  if (l.kind === "bodyweight") return "Bodyweight";
  return `${trimNumber(l.lb)} lb`;
}

export function formatReps(r: RepTarget): string | null {
  if (r.kind === "unset") return null;
  if (r.kind === "fixed") return `${r.reps} rep${r.reps === 1 ? "" : "s"}`;
  if (r.kind === "range") return `${r.min}–${r.max} reps`;
  return r.goal === null ? "AMRAP" : `AMRAP (goal ${r.goal})`;
}

/** "110 lb × 15 reps", "Bodyweight × AMRAP", "Target not set". */
export function formatSet(s: SetTarget): string {
  const load = formatLoad(s.load);
  const reps = formatReps(s.reps);
  if (!load && !reps) return NOT_SET;
  return `${load ?? "Weight not set"} × ${reps ?? "reps not set"}`;
}

const same = (values: (string | null)[]) =>
  values.every((v) => v === values[0]);

/**
 * Compact sequence for several sets: "130 → 140 → 150 lb × AMRAP".
 * Distinct weights are never flattened into one value.
 */
export function formatSetSequence(sets: SetTarget[]): string {
  if (sets.length === 0) return "No sets";
  if (sets.length === 1) return formatSet(sets[0]);
  const loads = sets.map((s) => formatLoad(s.load));
  const reps = sets.map((s) => formatReps(s.reps));
  if (loads.every((l) => !l) && reps.every((r) => !r)) return NOT_SET;
  if (!same(reps)) return sets.map(formatSet).join(" → ");
  let loadText: string;
  if (loads.every((l) => !l)) loadText = "Weight not set";
  else if (same(loads)) loadText = loads[0]!;
  else if (sets.every((s) => s.load.kind === "weight"))
    loadText = `${sets.map((s) => trimNumber((s.load as { lb: number }).lb)).join(" → ")} lb`;
  else loadText = loads.map((l) => l ?? "not set").join(" → ");
  return `${loadText} × ${reps[0] ?? "reps not set"}`;
}

export function formatSeconds(total: number): string {
  if (total < 60) return `${total} s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

export function formatCardioTarget(t: CardioTarget): string {
  if (t.kind === "unset") return NOT_SET;
  if (t.kind === "reps") return `${t.reps} reps`;
  if (t.kind === "duration") return formatSeconds(t.seconds);
  return `${trimNumber(t.amount)} ${t.unit}`;
}

export function formatStretchTarget(t: StretchTarget): string {
  if (t.kind === "unset") return NOT_SET;
  if (t.kind === "hold") return `Hold ${formatSeconds(t.seconds)}`;
  return `${t.reps} reps`;
}

export function describeTiming(b: PlanBlock): string[] {
  const out: string[] = [];
  const t = b.timing;
  if (t.minutes !== null) out.push(`Planned ${t.minutes} min`);
  if (t.restSeconds !== null)
    out.push(
      `Rest ${formatSeconds(t.restSeconds)} between ${b.kind === "exercises" ? "sets" : "exercises"}`,
    );
  if (b.kind === "circuit" && t.roundRestSeconds !== null)
    out.push(`Rest ${formatSeconds(t.roundRestSeconds)} between rounds`);
  return out;
}

export function describeBlock(b: PlanBlock): string {
  const n = b.items.length;
  const count =
    b.kind === "cardio"
      ? `${n} activit${n === 1 ? "y" : "ies"}`
      : b.kind === "stretch"
        ? `${n} movement${n === 1 ? "" : "s"}`
        : `${n} exercise${n === 1 ? "" : "s"}`;
  return b.kind === "circuit"
    ? `${BLOCK_LABELS[b.kind]} · ${b.rounds} round${b.rounds === 1 ? "" : "s"} · ${count}`
    : `${BLOCK_LABELS[b.kind]} · ${count}`;
}

export function describePlannedWorkout(w: PlannedWorkout): string {
  const n = w.blocks.length;
  return n === 0
    ? "Outline · no blocks yet"
    : `${n} block${n === 1 ? "" : "s"}`;
}

export const itemName = (x: PlanItem) =>
  x.kind === "strength" ? x.exercise.name : x.name;

/**
 * Names may repeat (identity is the id), so list rows add what tells them
 * apart: the days a workout is planned on and, when `date` is given and a
 * name repeats, the date it was last edited.
 */
export function distinguishRows<
  T extends { id: string; name: string; detail: string; updatedAt: number },
>(rows: T[], schedule: WeeklySchedule, date?: (ms: number) => string): T[] {
  const key = (r: T) => r.name.trim().toLowerCase();
  const counts = new Map<string, number>();
  rows.forEach((r) => counts.set(key(r), (counts.get(key(r)) ?? 0) + 1));
  return rows.map((r) => {
    const parts = [r.detail];
    const days = daysUsing(schedule, r.id);
    if (days.length)
      parts.push(`on ${days.map((d) => WEEKDAY_SHORT[d]).join(", ")}`);
    if (date && (counts.get(key(r)) ?? 0) > 1)
      parts.push(`edited ${date(r.updatedAt)}`);
    return { ...r, detail: parts.join(" · ") };
  });
}

// ---- Existing (v0.5) workouts ------------------------------------------------

/**
 * Read-only view of an existing superset/sets workout in plan terms, used to
 * show it on the weekly plan. The stored template is never converted.
 */
export function viewTemplateAsPlan(t: WorkoutTemplate): PlannedWorkout {
  return {
    id: t.id,
    name: t.name,
    plannedMinutes: null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    blocks: t.blocks.map((b, bi) => {
      const items: StrengthItem[] = b.exercises.map((x, xi) => ({
        id: `${b.id}:x${xi}`,
        kind: "strength",
        exercise: x.exercise,
        warmup: [],
        working: Array.from({ length: b.rounds }, (_, r) => ({
          id: `${b.id}:x${xi}:s${r}`,
          load:
            x.targetWeight === null
              ? { kind: "unset" }
              : { kind: "weight", lb: x.targetWeight },
          reps: { kind: "fixed", reps: x.targetReps },
          notes: "",
        })),
        notes: "",
      }));
      const timing = emptyTiming();
      return t.type === "superset"
        ? {
            id: b.id,
            name: b.name,
            kind: "circuit",
            rounds: b.rounds,
            items,
            timing,
          }
        : {
            id: b.id,
            name: b.exercises[0]?.exercise.name ?? `Exercise ${bi + 1}`,
            kind: "exercises",
            items,
            timing,
          };
    }),
  };
}

/** A schedule reference resolved against both workout formats. */
export type ResolvedWorkout =
  | { format: "planned"; workout: PlannedWorkout }
  | { format: "template"; template: WorkoutTemplate; workout: PlannedWorkout };

export function resolveWorkout(
  id: string,
  planned: PlannedWorkout[],
  templates: WorkoutTemplate[],
): ResolvedWorkout | null {
  const p = planned.find((w) => w.id === id);
  if (p) return { format: "planned", workout: p };
  const t = templates.find((w) => w.id === id);
  return t
    ? { format: "template", template: t, workout: viewTemplateAsPlan(t) }
    : null;
}

export type ResolvedDay =
  | { status: "unplanned" }
  | { status: "rest" }
  | { status: "missing"; workoutId: string }
  | ({ status: "active" } & ResolvedWorkout);

export function dayStatusText(r: ResolvedDay): string {
  if (r.status === "unplanned") return "Unplanned";
  if (r.status === "rest") return "Rest day";
  if (r.status === "missing") return "Workout missing";
  return r.workout.name;
}

/** Delete confirmation wording; warns about weekly plan references. */
export function deleteMessage(name: string, days: Weekday[]): string {
  const base = `"${name}" will be deleted. Completed workout history and exercises are kept.`;
  if (days.length === 0) return base;
  return `${base} It is planned on ${listDays(days)}; ${days.length === 1 ? "that day" : "those days"} will show "Workout missing" until you choose another workout.`;
}

export function resolveDay(
  s: WeeklySchedule,
  day: Weekday,
  planned: PlannedWorkout[],
  templates: WorkoutTemplate[],
): ResolvedDay {
  const p = dayPlan(s, day);
  if (p.status !== "active") return p;
  const w = resolveWorkout(p.workoutId, planned, templates);
  return w
    ? { status: "active", ...w }
    : { status: "missing", workoutId: p.workoutId };
}
