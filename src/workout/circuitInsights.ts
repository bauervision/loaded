/**
 * Pure circuit pace monitoring and coaching insights.
 * No storage, clocks, or UI — every function derives facts deterministically
 * from persisted session history and explicit timestamps.
 */
import type { PlanBlock, PlannedWorkout } from "./plan";
import {
  blockElapsedMs,
  blockRounds,
  isPlannedSessionRecord,
  itemTimerElapsedMs,
  type AnySession,
  type ItemTimerTrack,
  type PlannedSession,
} from "./plannedSession";

export type PaceStatus = "faster" | "slower" | "steady" | "first";

export type CircuitHistoryEntry = {
  sessionId: string;
  recordedAt: number;
  durationMs: number;
  rounds: number;
};

export type CircuitComparison = {
  blockId: string;
  blockName: string;
  blockIndex: number;
  durationMs: number | null;
  rounds: number;
  /** Milliseconds per round when duration > 0 and rounds > 0. */
  msPerRound: number | null;
  status: PaceStatus;
  /** Prior sessions matched for this circuit (newest first). */
  priorCount: number;
  lastDurationMs: number | null;
  lastRounds: number;
  avgDurationMs: number | null;
  /** Signed delta against the reference baseline (positive = longer/slower). */
  deltaMs: number | null;
  /** Short badge text, e.g. "+3:00 vs last" or "-3:30 vs avg". */
  badge: string | null;
  /** Clear human-readable coaching takeaway for this circuit. */
  message: string | null;
};

export type ActiveCircuitCue = {
  tone: "push" | "strong" | "neutral";
  /** Concise headline shown on the active circuit card. */
  text: string;
  /** Optional secondary benchmark detail (e.g. "Usual 15:00 · 5 rds"). */
  detail: string | null;
};

export type ItemTimerHistoryEntry = {
  sessionId: string;
  recordedAt: number;
  durationMs: number;
  goalLabel?: string;
};

export type ItemTimerComparison = {
  itemId: string;
  blockId: string;
  itemName: string;
  goalLabel?: string;
  durationMs: number;
  status: PaceStatus;
  priorCount: number;
  lastDurationMs: number | null;
  deltaMs: number | null;
  badge: string | null;
  message: string;
};

export type SessionCircuitAnalysis = {
  /** True when the session has recorded per-block timing or rounds to display. */
  hasTrackedData: boolean;
  circuits: CircuitComparison[];
  /** Comparisons for per-exercise timers that recorded >= 1 second. */
  timedItems: ItemTimerComparison[];
  /** Concise highlights for the summary insight box (slower/faster callouts). */
  highlights: { tone: "push" | "strong"; text: string }[];
};

const GENERIC_BLOCK_NAME =
  /^(circuit|block|exercises|cardio|mobility|stretch)(\s+\d+)?$/i;

const MAX_BASELINE_RUNS = 5;
const MIN_RECORDED_MS = 1_000;
const RELATIVE_THRESHOLD = 0.1;

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function isGenericBlockName(name: string): boolean {
  const norm = normalizeName(name);
  return !norm || GENERIC_BLOCK_NAME.test(norm);
}

function exerciseSignature(block: PlanBlock): string | null {
  const ids: string[] = [];
  for (const item of block.items) {
    const id = item.kind === "strength" ? item.exercise.id : item.exercise?.id;
    if (id) ids.push(id);
  }
  if (ids.length === 0) return null;
  return [...new Set(ids)].sort().join(",");
}

/** Compact human duration: "45s", "3:00", "15:00", "1:05:00". */
export function formatCompactDuration(ms: number): string {
  const totalSec = Math.round(Math.max(0, ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  if (m > 0) return `${m}:${pad(s)}`;
  return `${s}s`;
}

export function formatSignedDelta(deltaMs: number): string {
  const sign = deltaMs >= 0 ? "+" : "-";
  return `${sign}${formatCompactDuration(Math.abs(deltaMs))}`;
}

export function formatRoundsLabel(rounds: number): string {
  return `${rounds} ${rounds === 1 ? "round" : "rounds"}`;
}

function findMatchingBlockIndex(
  past: PlannedSession,
  targetWorkoutId: string,
  targetBlock: PlanBlock,
): number {
  const sameWorkout = past.plannedWorkoutId === targetWorkoutId;
  const targetNorm = normalizeName(targetBlock.name);

  if (sameWorkout) {
    const byId = past.blocks.findIndex((b) => b.id === targetBlock.id);
    if (byId !== -1) return byId;
    if (targetNorm) {
      const byName = past.blocks.findIndex(
        (b) => normalizeName(b.name) === targetNorm,
      );
      if (byName !== -1) return byName;
    }
  }

  if (!isGenericBlockName(targetBlock.name)) {
    const byName = past.blocks.findIndex(
      (b) => normalizeName(b.name) === targetNorm,
    );
    if (byName !== -1) return byName;
  }

  const sig = exerciseSignature(targetBlock);
  if (sig) {
    const bySig = past.blocks.findIndex((b) => exerciseSignature(b) === sig);
    if (bySig !== -1) return bySig;
  }

  return -1;
}

/**
 * Returns ended prior runs of a matching circuit, newest first.
 * Excludes `excludeSessionId` and any sessions finished at or after `beforeMs`.
 */
export function getCircuitHistory(
  history: readonly AnySession[],
  plannedWorkoutId: string,
  block: PlanBlock,
  options?: { excludeSessionId?: string; beforeMs?: number },
): CircuitHistoryEntry[] {
  const entries: CircuitHistoryEntry[] = [];
  for (const s of history) {
    if (!isPlannedSessionRecord(s) || s.status !== "ended") continue;
    if (options?.excludeSessionId && s.id === options.excludeSessionId)
      continue;
    const recordedAt = s.finishedAt ?? s.startedAt;
    if (options?.beforeMs !== undefined && recordedAt >= options.beforeMs)
      continue;

    const matchIdx = findMatchingBlockIndex(s, plannedWorkoutId, block);
    if (matchIdx === -1) continue;

    const duration = blockElapsedMs(s, matchIdx, recordedAt);
    if (duration === null || duration < MIN_RECORDED_MS) continue;

    entries.push({
      sessionId: s.id,
      recordedAt,
      durationMs: duration,
      rounds: blockRounds(s, matchIdx),
    });
  }
  entries.sort((a, b) => b.recordedAt - a.recordedAt);
  return entries;
}

function isMeaningfulDelta(
  deltaMs: number,
  baselineMs: number,
  minAbsFloor = 10_000,
  maxAbsFloor = 30_000,
): boolean {
  if (baselineMs <= 0) return false;
  const rel = Math.abs(deltaMs) / baselineMs;
  const absFloor = Math.min(
    maxAbsFloor,
    Math.max(minAbsFloor, baselineMs * RELATIVE_THRESHOLD),
  );
  return rel >= RELATIVE_THRESHOLD && Math.abs(deltaMs) >= absFloor;
}

function average(nums: number[]): number {
  return nums.reduce((sum, n) => sum + n, 0) / nums.length;
}

function classifyDurationPace(
  durationMs: number,
  rounds: number,
  baselineDurationMs: number,
  baselineRounds: number,
): {
  status: Exclude<PaceStatus, "first">;
  deltaMs: number;
  comparedByRoundPace: boolean;
  paceDeltaMs: number | null;
} {
  if (rounds > 0 && baselineRounds > 0 && rounds !== baselineRounds) {
    const curPerRd = durationMs / rounds;
    const basePerRd = baselineDurationMs / baselineRounds;
    const paceDelta = curPerRd - basePerRd;
    const meaningful = isMeaningfulDelta(paceDelta, basePerRd, 5_000, 15_000);
    return {
      status: !meaningful ? "steady" : paceDelta > 0 ? "slower" : "faster",
      deltaMs: durationMs - baselineDurationMs,
      comparedByRoundPace: true,
      paceDeltaMs: paceDelta,
    };
  }
  const delta = durationMs - baselineDurationMs;
  const meaningful = isMeaningfulDelta(delta, baselineDurationMs);
  return {
    status: !meaningful ? "steady" : delta > 0 ? "slower" : "faster",
    deltaMs: delta,
    comparedByRoundPace: false,
    paceDeltaMs: null,
  };
}

/**
 * Computes the live coaching cue for the currently active circuit.
 * - While running over baseline (+10% & meaningful), alerts live pace drift.
 * - Otherwise surfaces prior-session trend (e.g. "Last time took 18:00 — step
 *   it up today!" when the previous run slipped against earlier runs).
 */
export function activeCircuitCue(
  session: PlannedSession,
  blockIndex: number,
  history: readonly AnySession[],
  now: number,
): ActiveCircuitCue | null {
  const block = session.blocks[blockIndex];
  if (!block) return null;

  const prior = getCircuitHistory(history, session.plannedWorkoutId, block, {
    excludeSessionId: session.id,
  });
  if (prior.length === 0) return null;

  const recent = prior.slice(0, MAX_BASELINE_RUNS);
  const last = recent[0];
  const avgMs = average(recent.map((r) => r.durationMs));
  const useAvg = recent.length >= 2;
  const refMs = useAvg ? avgMs : last.durationMs;
  const refLabel = useAvg ? "usual" : "last time";

  const currentElapsed = blockElapsedMs(session, blockIndex, now) ?? 0;
  const currentRounds = blockRounds(session, blockIndex);

  const detailParts: string[] = [];
  if (useAvg) {
    detailParts.push(`Usual ${formatCompactDuration(avgMs)}`);
  }
  if (last.rounds > 0) {
    detailParts.push(`Last ${formatRoundsLabel(last.rounds)}`);
  }
  const detail = detailParts.length > 0 ? detailParts.join(" · ") : null;

  // Live overrun detection while currently running this circuit.
  const overrun = currentElapsed - refMs;
  const sameOrFewerRounds =
    last.rounds === 0 || currentRounds === 0 || currentRounds <= last.rounds;
  if (
    session.status === "active" &&
    overrun > 0 &&
    sameOrFewerRounds &&
    isMeaningfulDelta(overrun, refMs)
  ) {
    return {
      tone: "push",
      text: `Running ${formatSignedDelta(overrun)} over your ${formatCompactDuration(refMs)} ${refLabel} — push through!`,
      detail,
    };
  }

  // Starting / early-in-circuit coaching based on how last time went vs earlier runs.
  if (recent.length >= 2) {
    const earlier = recent.slice(1);
    const earlierAvg = average(earlier.map((r) => r.durationMs));
    const earlierRoundsList = earlier.filter((r) => r.rounds > 0);
    const earlierAvgRounds =
      earlierRoundsList.length > 0
        ? Math.round(average(earlierRoundsList.map((r) => r.rounds)))
        : 0;
    const lastTrend = classifyDurationPace(
      last.durationMs,
      last.rounds,
      earlierAvg,
      earlierAvgRounds,
    );
    const lastText = formatCompactDuration(last.durationMs);
    const earlierText = formatCompactDuration(earlierAvg);
    if (lastTrend.status === "slower") {
      return {
        tone: "push",
        text: `Last time took ${lastText} (${formatSignedDelta(lastTrend.deltaMs)} vs ${earlierText} prior) — step it up today!`,
        detail,
      };
    }
    if (lastTrend.status === "faster") {
      return {
        tone: "strong",
        text: `Last time: ${lastText} (${formatSignedDelta(lastTrend.deltaMs)} faster than ${earlierText}) — keep that pace!`,
        detail,
      };
    }
    return {
      tone: "neutral",
      text: `Last time: ${lastText} · Usual ${formatCompactDuration(avgMs)}`,
      detail:
        last.rounds > 0
          ? `Last ${formatRoundsLabel(last.rounds)} — match or beat your pace`
          : "Steady pace — match or beat it",
    };
  }

  // Only 1 prior run: show clear benchmark to beat.
  const lastText = formatCompactDuration(last.durationMs);
  const roundsSuffix =
    last.rounds > 0 ? ` · ${formatRoundsLabel(last.rounds)}` : "";
  return {
    tone: "neutral",
    text: `Last time: ${lastText}${roundsSuffix} — match or beat it`,
    detail: null,
  };
}

/**
 * Analyzes every circuit/block of a finished session against prior history
 * (strictly sessions finished before this one).
 */
export function analyzeSessionCircuits(
  session: PlannedSession,
  history: readonly AnySession[],
): SessionCircuitAnalysis {
  const endTs = session.finishedAt ?? session.startedAt;
  const hasTrackedData =
    Boolean(session.blockStats && session.blockStats.length > 0) &&
    (session.blocks.length > 1 ||
      session.blockStats!.some((t) => t.rounds > 0 || t.accumulatedMs > 0));

  const circuits: CircuitComparison[] = session.blocks.map((block, index) => {
    const durationMs = blockElapsedMs(session, index, endTs);
    const rounds = blockRounds(session, index);
    const msPerRound =
      durationMs !== null && durationMs > 0 && rounds > 0
        ? durationMs / rounds
        : null;

    const prior = getCircuitHistory(history, session.plannedWorkoutId, block, {
      excludeSessionId: session.id,
      beforeMs: endTs,
    });

    if (durationMs === null || durationMs < MIN_RECORDED_MS) {
      return {
        blockId: block.id,
        blockName: block.name,
        blockIndex: index,
        durationMs,
        rounds,
        msPerRound,
        status: "first",
        priorCount: prior.length,
        lastDurationMs: prior[0]?.durationMs ?? null,
        lastRounds: prior[0]?.rounds ?? 0,
        avgDurationMs:
          prior.length > 0
            ? average(
                prior.slice(0, MAX_BASELINE_RUNS).map((r) => r.durationMs),
              )
            : null,
        deltaMs: null,
        badge: null,
        message: null,
      };
    }

    if (prior.length === 0) {
      return {
        blockId: block.id,
        blockName: block.name,
        blockIndex: index,
        durationMs,
        rounds,
        msPerRound,
        status: "first",
        priorCount: 0,
        lastDurationMs: null,
        lastRounds: 0,
        avgDurationMs: null,
        deltaMs: null,
        badge: "Baseline set",
        message:
          "First tracked run — future workouts will compare against this.",
      };
    }

    const recent = prior.slice(0, MAX_BASELINE_RUNS);
    const last = recent[0];
    const avgMs = average(recent.map((r) => r.durationMs));
    const useAvg = recent.length >= 2;
    const baselineMs = useAvg ? avgMs : last.durationMs;
    const trackedRounds = recent.filter((r) => r.rounds > 0);
    const baselineRounds = useAvg
      ? trackedRounds.length > 0
        ? Math.round(average(trackedRounds.map((r) => r.rounds)))
        : 0
      : last.rounds;
    const refWord = useAvg ? "usual" : "last time";
    const refTag = useAvg ? "vs avg" : "vs last";
    const refText = formatCompactDuration(baselineMs);

    const pace = classifyDurationPace(
      durationMs,
      rounds,
      baselineMs,
      baselineRounds,
    );

    let badge: string;
    let message: string;
    if (pace.comparedByRoundPace && pace.paceDeltaMs !== null) {
      const curRdText = formatCompactDuration(durationMs / rounds);
      const baseRdText = formatCompactDuration(baselineMs / baselineRounds);
      badge = `${formatSignedDelta(pace.paceDeltaMs)}/rd ${refTag}`;
      if (pace.status === "slower") {
        message = `${formatRoundsLabel(rounds)} (${curRdText}/rd) vs ${formatRoundsLabel(baselineRounds)} (${baseRdText}/rd ${refWord}) — step up the pace next time.`;
      } else if (pace.status === "faster") {
        message = `${formatRoundsLabel(rounds)} (${curRdText}/rd) — faster per round than your ${baseRdText}/rd ${refWord}!`;
      } else {
        message = `${formatRoundsLabel(rounds)} (${curRdText}/rd) — steady pace vs ${baseRdText}/rd ${refWord}.`;
      }
    } else {
      badge = `${formatSignedDelta(pace.deltaMs)} ${refTag}`;
      if (pace.status === "slower") {
        message = `${formatCompactDuration(Math.abs(pace.deltaMs))} longer than ${refWord} (${refText}) — step it up next time.`;
      } else if (pace.status === "faster") {
        message = `Ran through ${formatCompactDuration(Math.abs(pace.deltaMs))} faster than ${refWord} (${refText})!`;
      } else {
        badge = `On pace (${refText})`;
        message = `Right on pace with ${refWord} (${refText}).`;
      }
    }

    return {
      blockId: block.id,
      blockName: block.name,
      blockIndex: index,
      durationMs,
      rounds,
      msPerRound,
      status: pace.status,
      priorCount: prior.length,
      lastDurationMs: last.durationMs,
      lastRounds: last.rounds,
      avgDurationMs: avgMs,
      deltaMs: pace.deltaMs,
      badge,
      message,
    };
  });

  const timedItems = analyzeSessionItemTimers(session, history);

  const highlights: { tone: "push" | "strong"; text: string }[] = [];
  for (const t of timedItems) {
    if (t.status === "faster") {
      highlights.push({
        tone: "strong",
        text: `${t.itemName}${t.goalLabel ? ` (${t.goalLabel})` : ""}: ${t.message}`,
      });
    } else if (t.status === "slower") {
      highlights.push({
        tone: "push",
        text: `${t.itemName}${t.goalLabel ? ` (${t.goalLabel})` : ""}: ${t.message}`,
      });
    }
  }
  for (const c of circuits) {
    if (c.status === "slower" && c.durationMs !== null && c.deltaMs !== null) {
      const refMs =
        c.priorCount >= 2 && c.avgDurationMs !== null
          ? c.avgDurationMs
          : c.lastDurationMs;
      const refLabel = c.priorCount >= 2 ? "avg" : "last time";
      highlights.push({
        tone: "push",
        text: `${c.blockName} ran longer (${formatCompactDuration(c.durationMs)} vs ${formatCompactDuration(refMs ?? 0)} ${refLabel}) — step it up next time.`,
      });
    } else if (
      c.status === "faster" &&
      c.durationMs !== null &&
      c.deltaMs !== null
    ) {
      const refMs =
        c.priorCount >= 2 && c.avgDurationMs !== null
          ? c.avgDurationMs
          : c.lastDurationMs;
      const refLabel = c.priorCount >= 2 ? "avg" : "last time";
      highlights.push({
        tone: "strong",
        text: `Flew through ${c.blockName} (${formatCompactDuration(c.durationMs)} vs ${formatCompactDuration(refMs ?? 0)} ${refLabel}).`,
      });
    }
  }

  return { hasTrackedData, circuits, timedItems, highlights };
}

// ---- Optional per-exercise completion timers --------------------------------

/** Natural-language phrasing for elapsed-time differences. */
export function describeNaturalDelta(absMs: number): string {
  const sec = Math.round(Math.max(0, absMs) / 1000);
  if (sec >= 45 && sec < 60) return "almost a full minute";
  if (sec >= 60 && sec <= 70) return "a full minute";
  if (sec < 45) return `${sec} second${sec === 1 ? "" : "s"}`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem >= 48) return `almost ${mins + 1} minutes`;
  if (rem <= 10) return `${mins} minute${mins === 1 ? "" : "s"}`;
  return `${mins} min ${rem} sec`;
}

function findMatchingItemTimer(
  past: PlannedSession,
  target: Pick<ItemTimerTrack, "exerciseId" | "itemName">,
): ItemTimerTrack | undefined {
  if (!past.itemTimers || past.itemTimers.length === 0) return undefined;
  if (target.exerciseId) {
    const byEx = past.itemTimers.find(
      (t) => t.exerciseId === target.exerciseId,
    );
    if (byEx) return byEx;
  }
  const norm = normalizeName(target.itemName);
  if (!norm) return undefined;
  return past.itemTimers.find((t) => normalizeName(t.itemName) === norm);
}

/** Returns prior ended sessions that timed the same exercise/activity, newest first. */
export function getItemTimerHistory(
  history: readonly AnySession[],
  target: Pick<ItemTimerTrack, "exerciseId" | "itemName">,
  options?: { excludeSessionId?: string; beforeMs?: number },
): ItemTimerHistoryEntry[] {
  const entries: ItemTimerHistoryEntry[] = [];
  for (const s of history) {
    if (!isPlannedSessionRecord(s) || s.status !== "ended") continue;
    if (options?.excludeSessionId && s.id === options.excludeSessionId)
      continue;
    const recordedAt = s.finishedAt ?? s.startedAt;
    if (options?.beforeMs !== undefined && recordedAt >= options.beforeMs)
      continue;
    const match = findMatchingItemTimer(s, target);
    if (!match) continue;
    const dur = itemTimerElapsedMs(match, s, recordedAt);
    if (dur < MIN_RECORDED_MS) continue;
    entries.push({
      sessionId: s.id,
      recordedAt,
      durationMs: dur,
      goalLabel: match.goalLabel,
    });
  }
  entries.sort((a, b) => b.recordedAt - a.recordedAt);
  return entries;
}

/** Brief benchmark label shown inline next to a timed exercise during an active workout. */
export function activeItemTimerBenchmark(
  session: PlannedSession,
  track: ItemTimerTrack,
  history: readonly AnySession[],
): string | null {
  const prior = getItemTimerHistory(history, track, {
    excludeSessionId: session.id,
  });
  if (prior.length === 0) return null;
  const last = prior[0];
  return `Last ${formatCompactDuration(last.durationMs)}`;
}

/** Compares all recorded per-exercise timers in a finished session against prior runs. */
export function analyzeSessionItemTimers(
  session: PlannedSession,
  history: readonly AnySession[],
): ItemTimerComparison[] {
  if (!session.itemTimers || session.itemTimers.length === 0) return [];
  const endTs = session.finishedAt ?? session.startedAt;
  const results: ItemTimerComparison[] = [];

  for (const track of session.itemTimers) {
    const durationMs = itemTimerElapsedMs(track, session, endTs);
    if (durationMs < MIN_RECORDED_MS) continue;

    const prior = getItemTimerHistory(history, track, {
      excludeSessionId: session.id,
      beforeMs: endTs,
    });

    if (prior.length === 0) {
      results.push({
        itemId: track.itemId,
        blockId: track.blockId,
        itemName: track.itemName,
        goalLabel: track.goalLabel,
        durationMs,
        status: "first",
        priorCount: 0,
        lastDurationMs: null,
        deltaMs: null,
        badge: "Baseline set",
        message: `Baseline set at ${formatCompactDuration(durationMs)} — future sessions will compare against this.`,
      });
      continue;
    }

    const last = prior[0];
    const deltaMs = durationMs - last.durationMs;
    const absDelta = Math.abs(deltaMs);
    const meaningful = absDelta >= 5_000 && absDelta / last.durationMs >= 0.03;
    const curText = formatCompactDuration(durationMs);
    const lastText = formatCompactDuration(last.durationMs);

    if (!meaningful) {
      results.push({
        itemId: track.itemId,
        blockId: track.blockId,
        itemName: track.itemName,
        goalLabel: track.goalLabel,
        durationMs,
        status: "steady",
        priorCount: prior.length,
        lastDurationMs: last.durationMs,
        deltaMs,
        badge: `On pace (${lastText})`,
        message: `Matched last time's performance (${curText} vs ${lastText}) — right on pace.`,
      });
    } else if (deltaMs < 0) {
      const phrase = describeNaturalDelta(absDelta);
      results.push({
        itemId: track.itemId,
        blockId: track.blockId,
        itemName: track.itemName,
        goalLabel: track.goalLabel,
        durationMs,
        status: "faster",
        priorCount: prior.length,
        lastDurationMs: last.durationMs,
        deltaMs,
        badge: `${formatSignedDelta(deltaMs)} faster`,
        message: `You improved your time by ${phrase}! (${curText} vs ${lastText} last time)`,
      });
    } else {
      const phrase = describeNaturalDelta(absDelta);
      results.push({
        itemId: track.itemId,
        blockId: track.blockId,
        itemName: track.itemName,
        goalLabel: track.goalLabel,
        durationMs,
        status: "slower",
        priorCount: prior.length,
        lastDurationMs: last.durationMs,
        deltaMs,
        badge: `${formatSignedDelta(deltaMs)} slower`,
        message: `You were ${phrase} behind last time's performance (${curText} vs ${lastText}).`,
      });
    }
  }

  return results;
}

/**
 * Pre-workout coaching notes for a saved PlannedWorkout (shown on review).
 * Flags circuits whose most recent run slipped compared to earlier runs.
 */
export function workoutCoachingAlerts(
  workout: PlannedWorkout,
  history: readonly AnySession[],
): {
  blockId: string;
  blockName: string;
  tone: "push" | "strong";
  text: string;
}[] {
  const alerts: {
    blockId: string;
    blockName: string;
    tone: "push" | "strong";
    text: string;
  }[] = [];

  for (const block of workout.blocks) {
    const prior = getCircuitHistory(history, workout.id, block);
    if (prior.length < 2) continue;
    const recent = prior.slice(0, MAX_BASELINE_RUNS);
    const last = recent[0];
    const earlier = recent.slice(1);
    const earlierAvg = average(earlier.map((r) => r.durationMs));
    const earlierRoundsList = earlier.filter((r) => r.rounds > 0);
    const earlierAvgRounds =
      earlierRoundsList.length > 0
        ? Math.round(average(earlierRoundsList.map((r) => r.rounds)))
        : 0;
    const trend = classifyDurationPace(
      last.durationMs,
      last.rounds,
      earlierAvg,
      earlierAvgRounds,
    );
    if (trend.status === "slower") {
      alerts.push({
        blockId: block.id,
        blockName: block.name,
        tone: "push",
        text: `${block.name} took ${formatCompactDuration(last.durationMs)} last time (${formatSignedDelta(trend.deltaMs)} vs ${formatCompactDuration(earlierAvg)}) — step it up today.`,
      });
    } else if (trend.status === "faster") {
      alerts.push({
        blockId: block.id,
        blockName: block.name,
        tone: "strong",
        text: `${block.name} was ${formatCompactDuration(Math.abs(trend.deltaMs))} faster last time (${formatCompactDuration(last.durationMs)}) — keep that pace.`,
      });
    }
  }
  return alerts;
}
