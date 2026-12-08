/**
 * Deterministic workout progression. Pure functions only: no storage, no
 * clocks, no UI. Every mutation takes `now` and returns a new session, or the
 * same session object when the action is stale or a no-op (rapid taps).
 *
 * The plan is flattened into ordered occurrences:
 *   block → round → exercise
 * The current position is always the first pending occurrence.
 */
import { pauseTimer, startTimer } from "./timer";
import type {
  Occurrence,
  PerformanceRecord,
  WorkoutSession,
  WorkoutTemplate,
} from "./types";

export function buildOccurrences(
  blocks: WorkoutTemplate["blocks"],
): Occurrence[] {
  const list: Occurrence[] = [];
  blocks.forEach((block, blockIndex) => {
    for (let round = 1; round <= block.rounds; round++)
      block.exercises.forEach((x, exerciseIndex) =>
        list.push({
          id: `${block.id}:r${round}:e${exerciseIndex}`,
          blockIndex,
          blockId: block.id,
          blockName: block.name,
          round,
          exerciseIndex,
          exercise: { ...x.exercise },
          targetReps: x.targetReps,
          targetWeight: x.targetWeight,
          status: "pending",
        }),
      );
  });
  return list;
}

export function startSession(
  template: WorkoutTemplate,
  now: number,
  id: string,
): WorkoutSession {
  // Deep copy: later template edits must never reach this session.
  const blocks = structuredClone(template.blocks);
  return {
    id,
    templateId: template.id,
    name: template.name,
    type: template.type,
    blocks,
    occurrences: buildOccurrences(blocks),
    status: "active",
    timerEnabled: template.timerEnabled,
    timer: startTimer(now, template.timerEnabled),
    startedAt: now,
  };
}

export const currentOccurrence = (s: WorkoutSession) =>
  s.status === "active"
    ? s.occurrences.find((o) => o.status === "pending")
    : undefined;

export function nextOccurrence(s: WorkoutSession) {
  const current = currentOccurrence(s);
  if (!current) return undefined;
  const at = s.occurrences.indexOf(current);
  return s.occurrences.slice(at + 1).find((o) => o.status === "pending");
}

/** Occurrences sharing the current block and round. */
export function currentRound(s: WorkoutSession): Occurrence[] {
  const c = currentOccurrence(s);
  if (!c) return [];
  return s.occurrences.filter(
    (o) => o.blockIndex === c.blockIndex && o.round === c.round,
  );
}

export function progress(s: WorkoutSession) {
  const done = s.occurrences.filter((o) => o.status !== "pending").length;
  return { done, total: s.occurrences.length };
}

function finishIfDone(s: WorkoutSession, now: number): WorkoutSession {
  if (
    s.status !== "active" ||
    s.occurrences.some((o) => o.status === "pending")
  )
    return s;
  return {
    ...s,
    status: "completed",
    finishedAt: now,
    timer: pauseTimer(s.timer, now),
  };
}

export type Performance = { reps: number; weight: number };

const validPerformance = (p: Performance) =>
  Number.isInteger(p.reps) &&
  p.reps >= 0 &&
  Number.isFinite(p.weight) &&
  p.weight >= 0;

/** A. Set completed: record the current occurrence and advance. */
export function completeOccurrence(
  s: WorkoutSession,
  occurrenceId: string,
  performance: Performance,
  now: number,
): WorkoutSession {
  const current = currentOccurrence(s);
  if (!current || current.id !== occurrenceId || !validPerformance(performance))
    return s;
  return finishIfDone(
    {
      ...s,
      occurrences: s.occurrences.map((o) =>
        o.id === occurrenceId
          ? {
              ...o,
              status: "completed",
              actualReps: performance.reps,
              actualWeight: performance.weight,
              completedAt: now,
            }
          : o,
      ),
    },
    now,
  );
}

/**
 * B. Complete round: record supplied values for every still-pending
 * occurrence in the current round. Already completed occurrences are kept.
 * `roundKey` must match the current round, so a repeated tap is a no-op.
 */
export function completeRound(
  s: WorkoutSession,
  roundKey: string,
  entries: Record<string, Performance>,
  now: number,
): WorkoutSession {
  const round = currentRound(s);
  if (!round.length || roundKeyOf(round[0]) !== roundKey) return s;
  const pending = round.filter((o) => o.status === "pending");
  if (pending.some((o) => !entries[o.id] || !validPerformance(entries[o.id])))
    return s;
  const ids = new Set(pending.map((o) => o.id));
  return finishIfDone(
    {
      ...s,
      occurrences: s.occurrences.map((o) =>
        ids.has(o.id)
          ? {
              ...o,
              status: "completed",
              actualReps: entries[o.id].reps,
              actualWeight: entries[o.id].weight,
              completedAt: now,
            }
          : o,
      ),
    },
    now,
  );
}

export const roundKeyOf = (o: Occurrence) => `${o.blockId}:r${o.round}`;

/** C. Skip the rest of the current block. Recorded work is preserved. */
export function skipBlock(
  s: WorkoutSession,
  blockId: string,
  now: number,
): WorkoutSession {
  const current = currentOccurrence(s);
  if (!current || current.blockId !== blockId) return s;
  return finishIfDone(
    {
      ...s,
      occurrences: s.occurrences.map((o) =>
        o.blockId === blockId && o.status === "pending"
          ? { ...o, status: "skipped", completedAt: now }
          : o,
      ),
    },
    now,
  );
}

/** End early: remaining work is marked skipped, never fabricated. */
export function endSession(s: WorkoutSession, now: number): WorkoutSession {
  if (s.status !== "active") return s;
  return {
    ...s,
    status: "ended",
    finishedAt: now,
    timer: pauseTimer(s.timer, now),
    occurrences: s.occurrences.map((o) =>
      o.status === "pending"
        ? { ...o, status: "skipped", completedAt: now }
        : o,
    ),
  };
}

export function performanceRecords(s: WorkoutSession): PerformanceRecord[] {
  return s.occurrences.flatMap((o) =>
    o.status === "pending"
      ? []
      : [
          {
            exerciseId: o.exercise.id,
            exerciseName: o.exercise.name,
            sessionId: s.id,
            blockId: o.blockId,
            round: o.round,
            targetReps: o.targetReps,
            actualReps: o.status === "completed" ? (o.actualReps ?? 0) : null,
            actualWeight:
              o.status === "completed" ? (o.actualWeight ?? 0) : null,
            completedAt: o.completedAt ?? s.finishedAt ?? s.startedAt,
            status: o.status,
          },
        ],
  );
}

/** Latest completed performance of an exercise across the given sessions. */
export function latestPerformance(
  sessions: WorkoutSession[],
  exerciseId: string,
): Performance | undefined {
  let best: Occurrence | undefined;
  for (const s of sessions)
    for (const o of s.occurrences)
      if (
        o.exercise.id === exerciseId &&
        o.status === "completed" &&
        (best === undefined || (o.completedAt ?? 0) >= (best.completedAt ?? 0))
      )
        best = o;
  return best
    ? { reps: best.actualReps ?? 0, weight: best.actualWeight ?? 0 }
    : undefined;
}

/** Prefill: latest recorded performance, else targets (weight 0 if none). */
export function prefill(
  sessions: WorkoutSession[],
  o: Occurrence,
): Performance {
  return (
    latestPerformance(sessions, o.exercise.id) ?? {
      reps: o.targetReps,
      weight: o.targetWeight ?? 0,
    }
  );
}

export function summarize(s: WorkoutSession) {
  const completed = s.occurrences.filter((o) => o.status === "completed");
  return {
    completed: completed.length,
    skipped: s.occurrences.filter((o) => o.status === "skipped").length,
    totalReps: completed.reduce((sum, o) => sum + (o.actualReps ?? 0), 0),
  };
}
