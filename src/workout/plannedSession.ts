/**
 * Pure session model for starting and ending a planned workout.
 * No storage, clocks or UI.
 *
 * Captures an immutable snapshot of the planned workout's name and blocks at
 * start time so later edits or exercise renames never rewrite active sessions
 * or completed history.
 */
import {
  NOT_SET,
  formatCardioTarget,
  formatSetSequence,
  formatStretchTarget,
  itemName,
  type PlanBlock,
  type PlanItem,
  type PlannedWorkout,
} from "./plan";
import type { WorkoutSession } from "./types";

export type PlannedSessionStatus = "active" | "ended";

/**
 * Per-circuit / per-block runtime tracking on a planned session.
 * Elapsed time is derived purely from persisted timestamps so reloads and
 * backgrounding remain exact.
 */
export type BlockSessionTrack = {
  blockId: string;
  /** Accumulated completed ms from previous visits to this block. */
  accumulatedMs: number;
  /** Epoch ms when this block last became active; null when inactive or ended. */
  activeSince: number | null;
  /** User-counted rounds completed in this block (starts at 0). */
  rounds: number;
};

export const MAX_BLOCK_ROUNDS = 999;

export type ItemTimerStatus = "idle" | "running" | "done";

/**
 * Optional per-exercise completion timer (e.g. timing "Kicks on pads — 120 reps").
 * Derived from persisted timestamps so reloads and backgrounding remain exact.
 */
export type ItemTimerTrack = {
  itemId: string;
  blockId: string;
  /** Snapshot of exercise/activity display name at session start. */
  itemName: string;
  /** Optional exercise library id for cross-workout performance matching. */
  exerciseId?: string;
  /** Optional goal label snapshot (e.g. "120 reps"). */
  goalLabel?: string;
  accumulatedMs: number;
  runningSince: number | null;
  status: ItemTimerStatus;
};

export type PlannedSession = {
  id: string;
  format: "planned";
  plannedWorkoutId: string;
  name: string;
  plannedMinutes: number | null;
  /** Snapshot of workout.timed: true = speed challenge (faster is better). */
  timed?: boolean;
  blocks: PlanBlock[];
  status: PlannedSessionStatus;
  startedAt: number;
  finishedAt?: number;
  /** True when launched from Quick workout (not saved until user opts in). */
  quick?: boolean;
  /** Active circuit/block index being displayed on screen (0-based). */
  currentBlockIndex?: number;
  /** Per-block elapsed timing and round counts (absent on pre-v0.8.2 sessions). */
  blockStats?: BlockSessionTrack[];
  /** Optional per-exercise timers for items marked `trackTime: true`. */
  itemTimers?: ItemTimerTrack[];
};

export type AnySession = WorkoutSession | PlannedSession;

export const isPlannedSessionRecord = (s: AnySession): s is PlannedSession =>
  "format" in s && s.format === "planned";

function buildInitialBlockStats(
  blocks: PlanBlock[],
  activeIndex: number,
  startedAt: number,
): BlockSessionTrack[] {
  return blocks.map((b, i) => ({
    blockId: b.id,
    accumulatedMs: 0,
    activeSince: i === activeIndex ? startedAt : null,
    rounds: 0,
  }));
}

/**
 * Ensures an active session has a complete `blockStats` array aligned with
 * `session.blocks`. Used to upgrade in-progress sessions started before
 * per-block tracking existed without losing elapsed time on the current block.
 */
function ensureBlockStats(session: PlannedSession): BlockSessionTrack[] {
  const activeIdx = Math.min(
    Math.max(0, session.currentBlockIndex ?? 0),
    Math.max(0, session.blocks.length - 1),
  );
  if (
    session.blockStats &&
    session.blockStats.length === session.blocks.length
  ) {
    return session.blockStats.map((t) => ({ ...t }));
  }
  return buildInitialBlockStats(session.blocks, activeIdx, session.startedAt);
}

function goalLabelOf(item: PlanItem): string | undefined {
  if (item.kind === "strength") {
    const seq = formatSetSequence(item.working);
    return seq === NOT_SET || seq === "No sets" ? undefined : seq;
  }
  if (item.target.kind === "unset") return undefined;
  return item.kind === "cardio"
    ? formatCardioTarget(item.target)
    : formatStretchTarget(item.target);
}

function buildInitialItemTimers(blocks: PlanBlock[]): ItemTimerTrack[] {
  const list: ItemTimerTrack[] = [];
  for (const block of blocks) {
    for (const item of block.items) {
      if (!item.trackTime) continue;
      const exerciseId =
        item.kind === "strength" ? item.exercise.id : item.exercise?.id;
      const goalLabel = goalLabelOf(item);
      list.push({
        itemId: item.id,
        blockId: block.id,
        itemName: itemName(item),
        ...(exerciseId ? { exerciseId } : {}),
        ...(goalLabel ? { goalLabel } : {}),
        accumulatedMs: 0,
        runningSince: null,
        status: "idle",
      });
    }
  }
  return list;
}

/**
 * Start a planned workout session by snapshotting its current name and blocks.
 * Outlined workouts with empty blocks or unset targets are allowed.
 */
export function startPlannedSession(
  workout: PlannedWorkout,
  now: number,
  id: string,
  options?: { quick?: boolean },
): PlannedSession {
  const blocks = structuredClone(workout.blocks);
  const itemTimers = buildInitialItemTimers(blocks);
  return {
    id,
    format: "planned",
    plannedWorkoutId: workout.id,
    name: workout.name,
    plannedMinutes: workout.plannedMinutes,
    ...(workout.timed ? { timed: true } : {}),
    blocks,
    status: "active",
    startedAt: now,
    ...(blocks.length > 0
      ? {
          currentBlockIndex: 0,
          blockStats: buildInitialBlockStats(blocks, 0, now),
        }
      : {}),
    ...(itemTimers.length > 0 ? { itemTimers } : {}),
    ...(options?.quick ? { quick: true } : {}),
  };
}

/**
 * Record the end timestamp once and freeze every per-block timer and running
 * per-exercise timer. Calling again on an already-ended session preserves the
 * original end timestamp and durations.
 */
export function endPlannedSession(
  session: PlannedSession,
  now: number,
): PlannedSession {
  if (session.status !== "active") return session;
  const blockStats = session.blockStats
    ? session.blockStats.map((t) => ({
        ...t,
        accumulatedMs:
          t.accumulatedMs +
          (t.activeSince !== null ? Math.max(0, now - t.activeSince) : 0),
        activeSince: null,
      }))
    : undefined;
  const itemTimers = session.itemTimers
    ? session.itemTimers.map((t) =>
        t.runningSince !== null
          ? {
              ...t,
              accumulatedMs:
                t.accumulatedMs + Math.max(0, now - t.runningSince),
              runningSince: null,
              status: "done" as const,
            }
          : t,
      )
    : undefined;
  return {
    ...session,
    status: "ended",
    finishedAt: now,
    ...(blockStats ? { blockStats } : {}),
    ...(itemTimers ? { itemTimers } : {}),
  };
}

/**
 * Move the displayed active circuit/block index on the user's own time,
 * freezing the outgoing block's timer and resuming the incoming block's timer.
 */
export function setPlannedBlockIndex(
  session: PlannedSession,
  index: number,
  now: number,
): PlannedSession {
  if (session.status !== "active" || session.blocks.length === 0)
    return session;
  const clamped = Math.max(0, Math.min(session.blocks.length - 1, index));
  const prevIdx = Math.min(
    Math.max(0, session.currentBlockIndex ?? 0),
    session.blocks.length - 1,
  );
  if (prevIdx === clamped) return session;

  const stats = ensureBlockStats(session);
  const outgoing = stats[prevIdx];
  if (outgoing && outgoing.activeSince !== null) {
    outgoing.accumulatedMs += Math.max(0, now - outgoing.activeSince);
    outgoing.activeSince = null;
  }
  const incoming = stats[clamped];
  if (incoming) {
    incoming.activeSince = now;
  }
  return {
    ...session,
    currentBlockIndex: clamped,
    blockStats: stats,
  };
}

/** Increment or decrement the round counter for one circuit/block. */
export function adjustPlannedBlockRounds(
  session: PlannedSession,
  blockIndex: number,
  delta: number,
): PlannedSession {
  if (
    session.status !== "active" ||
    blockIndex < 0 ||
    blockIndex >= session.blocks.length ||
    !Number.isInteger(delta) ||
    delta === 0
  )
    return session;
  const stats = ensureBlockStats(session);
  const target = stats[blockIndex];
  if (!target) return session;
  const nextRounds = Math.max(
    0,
    Math.min(MAX_BLOCK_ROUNDS, target.rounds + delta),
  );
  if (nextRounds === target.rounds) return session;
  target.rounds = nextRounds;
  return { ...session, blockStats: stats };
}

/**
 * Elapsed milliseconds for a single circuit/block derived solely from
 * persisted timestamps. Returns `null` when a legacy multi-block ended session
 * has no recorded per-block timing.
 */
export function blockElapsedMs(
  session: PlannedSession,
  blockIndex: number,
  now: number,
): number | null {
  if (blockIndex < 0 || blockIndex >= session.blocks.length) return null;
  const stat = session.blockStats?.[blockIndex];
  if (stat) {
    const end =
      session.status === "ended" && session.finishedAt !== undefined
        ? session.finishedAt
        : now;
    return (
      stat.accumulatedMs +
      (stat.activeSince !== null ? Math.max(0, end - stat.activeSince) : 0)
    );
  }
  if (session.blocks.length === 1 && blockIndex === 0) {
    return plannedElapsedMs(session, now);
  }
  if (
    session.status === "active" &&
    (session.currentBlockIndex ?? 0) === blockIndex
  ) {
    return plannedElapsedMs(session, now);
  }
  return null;
}

/** Recorded round count for a single circuit/block (0 when untracked). */
export function blockRounds(
  session: PlannedSession,
  blockIndex: number,
): number {
  return session.blockStats?.[blockIndex]?.rounds ?? 0;
}

/** Start (or resume) a per-exercise timer on an active planned session. */
export function startPlannedItemTimer(
  session: PlannedSession,
  itemId: string,
  now: number,
): PlannedSession {
  if (session.status !== "active" || !session.itemTimers) return session;
  const idx = session.itemTimers.findIndex((t) => t.itemId === itemId);
  if (idx === -1) return session;
  const existing = session.itemTimers[idx];
  if (existing.status === "running" && existing.runningSince !== null)
    return session;
  const itemTimers = session.itemTimers.map((t, i) =>
    i === idx ? { ...t, runningSince: now, status: "running" as const } : t,
  );
  return { ...session, itemTimers };
}

/** Stop and complete a running per-exercise timer, freezing its elapsed time. */
export function stopPlannedItemTimer(
  session: PlannedSession,
  itemId: string,
  now: number,
): PlannedSession {
  if (session.status !== "active" || !session.itemTimers) return session;
  const idx = session.itemTimers.findIndex((t) => t.itemId === itemId);
  if (idx === -1) return session;
  const existing = session.itemTimers[idx];
  if (existing.runningSince === null) return session;
  const added = Math.max(0, now - existing.runningSince);
  const itemTimers = session.itemTimers.map((t, i) =>
    i === idx
      ? {
          ...t,
          accumulatedMs: t.accumulatedMs + added,
          runningSince: null,
          status: "done" as const,
        }
      : t,
  );
  return { ...session, itemTimers };
}

/** Reset a per-exercise timer back to 00:00 idle (e.g. after an accidental tap). */
export function resetPlannedItemTimer(
  session: PlannedSession,
  itemId: string,
): PlannedSession {
  if (session.status !== "active" || !session.itemTimers) return session;
  const idx = session.itemTimers.findIndex((t) => t.itemId === itemId);
  if (idx === -1) return session;
  const existing = session.itemTimers[idx];
  if (
    existing.status === "idle" &&
    existing.accumulatedMs === 0 &&
    existing.runningSince === null
  )
    return session;
  const itemTimers = session.itemTimers.map((t, i) =>
    i === idx
      ? { ...t, accumulatedMs: 0, runningSince: null, status: "idle" as const }
      : t,
  );
  return { ...session, itemTimers };
}

/** Elapsed milliseconds for one tracked per-exercise timer. */
export function itemTimerElapsedMs(
  track: ItemTimerTrack,
  session: PlannedSession,
  now: number,
): number {
  const end =
    session.status === "ended" && session.finishedAt !== undefined
      ? session.finishedAt
      : now;
  return (
    track.accumulatedMs +
    (track.runningSince !== null ? Math.max(0, end - track.runningSince) : 0)
  );
}

/**
 * Elapsed milliseconds derived solely from persisted timestamps.
 * Never counts interval ticks; clamps negative clock skew to zero.
 */
export function plannedElapsedMs(session: PlannedSession, now: number): number {
  const end =
    session.status === "ended" && session.finishedAt !== undefined
      ? session.finishedAt
      : now;
  return Math.max(0, end - session.startedAt);
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** Natural-language duration, e.g. "38 minutes, 12 seconds". */
export function formatDurationWords(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    if (m === 0 && s === 0) return plural(h, "hour");
    if (s === 0) return `${plural(h, "hour")}, ${plural(m, "minute")}`;
    return `${plural(h, "hour")}, ${plural(m, "minute")}, ${plural(s, "second")}`;
  }
  if (m > 0) {
    if (s === 0) return plural(m, "minute");
    return `${plural(m, "minute")}, ${plural(s, "second")}`;
  }
  return plural(s, "second");
}

export const formatDurationSentence = (ms: number): string =>
  `You worked out for ${formatDurationWords(ms)}.`;
