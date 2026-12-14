import { memo, useCallback, useEffect, useState } from "react";
import { activeCircuitCue, activeItemTimerBenchmark } from "./circuitInsights";
import {
  NOT_SET,
  formatCardioTarget,
  formatSetSequence,
  formatStretchTarget,
  itemName,
  type PlanBlock,
} from "./plan";
import {
  blockElapsedMs,
  blockRounds,
  itemTimerElapsedMs,
  plannedElapsedMs,
  type PlannedSession,
} from "./plannedSession";
import { PlanBlocks } from "./PlanViews";
import { formatElapsed } from "./timer";
import { useBrowserFullscreen, useScreenWakeLock } from "./useWakeLock";
import { useWorkout } from "./useWorkout";

type AuraTheme = "volt" | "pulse" | "ember";

const AURAS: readonly { id: AuraTheme; label: string }[] = [
  { id: "volt", label: "Volt" },
  { id: "pulse", label: "Pulse" },
  { id: "ember", label: "Ember" },
];

const RING_RADIUS = 132;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const TARGET_RADIUS = 148;
const TARGET_CIRCUMFERENCE = 2 * Math.PI * TARGET_RADIUS;
const TICKS = Array.from({ length: 60 }, (_, i) => i);
const TOAST_DURATION_MS = 6000;

/** Brief target text for the active focus card; omitted when unset. */
function itemCue(item: PlanBlock["items"][number]): string | null {
  if (item.kind === "strength") {
    const seq = formatSetSequence(item.working);
    return seq === NOT_SET ? null : seq;
  }
  if (item.target.kind === "unset") return null;
  return item.kind === "cardio"
    ? formatCardioTarget(item.target)
    : formatStretchTarget(item.target);
}

/**
 * Fullscreen kinetic workout timer for an active planned or quick workout.
 *
 * - Keeps the screen awake via the Screen Wake Lock API while running.
 * - Renders an animated multi-layer gradient atmosphere and precision SVG
 *   chrono dial around the elapsed-time counter (always count-up, derived
 *   solely from persisted timestamps — never a countdown forcing advancement).
 * - Displays the current circuit/block right on screen with a manual
 *   "Next circuit" button so the user advances strictly on their own time,
 *   plus a full "Workout plan" drawer for viewing all blocks at once.
 */
export default function ActivePlannedWorkout({
  session,
  onEnded,
  onHome,
}: {
  session: PlannedSession;
  onEnded: (id: string) => void;
  onHome: () => void;
}) {
  const [{ history }, repo] = useWorkout();
  const [now, setNow] = useState(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [auraOffset, setAuraOffset] = useState(0);
  const running = session.status === "active";

  const wakeStatus = useScreenWakeLock(running);
  const fullscreen = useBrowserFullscreen();

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [running]);

  const tickNow = running
    ? Math.max(now, Date.now())
    : (session.finishedAt ?? now);
  const elapsed = plannedElapsedMs(session, tickNow);
  const elapsedText = formatElapsed(elapsed);
  const totalSeconds = Math.floor(elapsed / 1000);
  const secondsInMinute = totalSeconds % 60;
  const elapsedMinutes = Math.floor(totalSeconds / 60);
  const phase =
    elapsedMinutes >= 30 ? "endurance" : elapsedMinutes >= 10 ? "peak" : "warm";

  const blockCount = session.blocks.length;
  const blockIndex = Math.min(
    Math.max(0, session.currentBlockIndex ?? 0),
    Math.max(0, blockCount - 1),
  );
  const currentBlock = blockCount > 0 ? session.blocks[blockIndex] : null;
  const hasNext = blockIndex < blockCount - 1;
  const hasPrev = blockIndex > 0;
  const hasMultiCircuits = blockCount > 1;

  // Advancing to the next circuit automatically cycles the gradient theme,
  // while manual theme taps stay offset from the active circuit.
  const aura = AURAS[(blockIndex + auraOffset) % AURAS.length];

  const circuitElapsed =
    hasMultiCircuits && currentBlock
      ? (blockElapsedMs(session, blockIndex, tickNow) ?? 0)
      : null;
  const circuitElapsedText =
    circuitElapsed !== null ? formatElapsed(circuitElapsed) : null;
  const currentRounds = currentBlock ? blockRounds(session, blockIndex) : 0;
  const plannedRounds =
    currentBlock?.kind === "circuit" && currentBlock.rounds > 1
      ? currentBlock.rounds
      : null;
  const coachingCue = currentBlock
    ? activeCircuitCue(session, blockIndex, history, tickNow)
    : null;
  const cueKey = coachingCue ? `${session.id}:${coachingCue.key}` : null;
  const [hiddenCueKey, setHiddenCueKey] = useState<string | null>(null);

  useEffect(() => {
    if (!cueKey) return;
    const id = window.setTimeout(
      () => setHiddenCueKey(cueKey),
      TOAST_DURATION_MS,
    );
    return () => window.clearTimeout(id);
  }, [cueKey]);

  const visibleToast =
    coachingCue && cueKey && hiddenCueKey !== cueKey ? coachingCue : null;

  const sweepFraction =
    totalSeconds === 0 ? 0 : secondsInMinute === 0 ? 1 : secondsInMinute / 60;
  const sweepOffset = RING_CIRCUMFERENCE * (1 - sweepFraction);
  const cometAngle = sweepFraction * 360 - 90;
  const cometRad = (cometAngle * Math.PI) / 180;
  const cometX = 160 + RING_RADIUS * Math.cos(cometRad);
  const cometY = 160 + RING_RADIUS * Math.sin(cometRad);

  const targetFraction =
    session.plannedMinutes && session.plannedMinutes > 0
      ? Math.min(1, elapsed / (session.plannedMinutes * 60_000))
      : null;
  const targetOffset =
    targetFraction !== null ? TARGET_CIRCUMFERENCE * (1 - targetFraction) : 0;

  const handleEnd = () => {
    const result = repo.endPlannedWorkout();
    if (result.ok) {
      setSaveError(null);
      onEnded(result.session.id);
    } else if (result.reason === "failed") {
      setSaveError(result.message);
    }
  };

  const closePlan = useCallback(() => setPlanOpen(false), []);

  const planButtonText = planOpen
    ? "Hide plan"
    : blockCount > 0
      ? `Workout plan (${blockCount})`
      : "Workout plan";

  return (
    <section
      className={`chrono-stage ${planOpen ? "plan-open" : ""} ${currentBlock && !planOpen ? "has-circuit" : ""} ${running ? "" : "is-stopped"}`}
      data-aura={aura.id}
      data-phase={phase}
      aria-label="Active workout"
    >
      {/* Living multi-layer animated gradient backdrop */}
      <div className="chrono-bg" aria-hidden="true">
        <div className="chrono-orb orb-a" />
        <div className="chrono-orb orb-b" />
        <div className="chrono-orb orb-c" />
        <div className="chrono-halo" />
        <div className="chrono-grid" />
      </div>

      <div className="chrono-shell">
        {visibleToast && (
          <button
            type="button"
            className={`chrono-toast tone-${visibleToast.tone}`}
            aria-label="Circuit pace insight"
            onClick={() => setHiddenCueKey(cueKey)}
          >
            <span className="chrono-toast-body">
              <strong>{visibleToast.text}</strong>
              {visibleToast.detail && <small>{visibleToast.detail}</small>}
            </span>
            <span className="chrono-toast-close" aria-hidden="true">
              ✕
            </span>
          </button>
        )}
        <div className="chrono-main">
          {/* Top HUD */}
          <header className="chrono-topbar">
            <div className="chrono-identity">
              <div className="chrono-badges">
                <span className="live-badge chrono-live">
                  <span aria-hidden="true" />
                  {running ? "ACTIVE" : "SAVE PENDING"}
                </span>
                {running && wakeStatus === "active" && (
                  <span className="awake-pill">Screen awake</span>
                )}
              </div>
              <h2 className="chrono-title">{session.name}</h2>
            </div>

            <div className="chrono-top-actions">
              <button
                type="button"
                className="hud-pill"
                aria-label={`Gradient theme: ${aura.label}. Switch theme`}
                onClick={() => setAuraOffset((o) => (o + 1) % AURAS.length)}
              >
                <span className="aura-swatch" aria-hidden="true" />
                {aura.label}
              </button>
              {fullscreen.supported && (
                <button
                  type="button"
                  className="hud-icon"
                  aria-label={
                    fullscreen.isFullscreen
                      ? "Exit fullscreen"
                      : "Enter fullscreen"
                  }
                  aria-pressed={fullscreen.isFullscreen}
                  onClick={() => void fullscreen.toggle()}
                >
                  {fullscreen.isFullscreen ? "⤡" : "⛶"}
                </button>
              )}
              <button type="button" className="hud-pill" onClick={onHome}>
                ‹ Workout home
              </button>
            </div>
          </header>

          {/* Center Hero: Chrono Dial + Current Circuit Focus Card */}
          <div className="chrono-center">
            <div className="chrono-dial-wrap">
              <div
                className={running ? "chrono-pulse running" : "chrono-pulse"}
                aria-hidden="true"
              />
              <svg
                className="chrono-svg"
                viewBox="0 0 320 320"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient
                    id="chrono-sweep-grad"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor="var(--aura-secondary)" />
                    <stop offset="55%" stopColor="var(--aura-primary)" />
                    <stop offset="100%" stopColor="var(--aura-highlight)" />
                  </linearGradient>
                  <filter
                    id="chrono-glow"
                    x="-40%"
                    y="-40%"
                    width="180%"
                    height="180%"
                  >
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {targetFraction !== null && (
                  <g transform="rotate(-90 160 160)">
                    <circle
                      cx="160"
                      cy="160"
                      r={TARGET_RADIUS}
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="160"
                      cy="160"
                      r={TARGET_RADIUS}
                      fill="none"
                      stroke="var(--aura-secondary)"
                      strokeOpacity="0.65"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray={TARGET_CIRCUMFERENCE}
                      strokeDashoffset={targetOffset}
                      className="chrono-target-arc"
                    />
                  </g>
                )}

                <g className="chrono-ticks">
                  {TICKS.map((t) => {
                    const major = t % 5 === 0;
                    const angle = t * 6;
                    const lit =
                      totalSeconds > 0 &&
                      (secondsInMinute === 0 || t <= secondsInMinute);
                    return (
                      <line
                        key={t}
                        x1="160"
                        y1={major ? "14" : "18"}
                        x2="160"
                        y2={major ? "24" : "23"}
                        transform={`rotate(${angle} 160 160)`}
                        className={
                          lit
                            ? major
                              ? "tick major lit"
                              : "tick lit"
                            : major
                              ? "tick major"
                              : "tick"
                        }
                      />
                    );
                  })}
                </g>

                <circle
                  cx="160"
                  cy="160"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(255,255,255,0.09)"
                  strokeWidth="7"
                />

                <circle
                  cx="160"
                  cy="160"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="url(#chrono-sweep-grad)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={sweepOffset}
                  transform="rotate(-90 160 160)"
                  filter="url(#chrono-glow)"
                  className={
                    secondsInMinute === 1
                      ? "chrono-sweep-arc instant"
                      : "chrono-sweep-arc"
                  }
                />

                {totalSeconds > 0 && (
                  <circle
                    cx={cometX}
                    cy={cometY}
                    r="5.5"
                    fill="var(--aura-highlight)"
                    filter="url(#chrono-glow)"
                    className="chrono-comet"
                  />
                )}
              </svg>

              <div className="chrono-readout">
                <div className="chrono-eyebrow-row">
                  <span className="plate-bars" aria-hidden="true">
                    <i />
                    <i />
                  </span>
                  <span className="eyebrow">ELAPSED TIME</span>
                  <span className="plate-bars mirror" aria-hidden="true">
                    <i />
                    <i />
                  </span>
                </div>
                <div
                  className={
                    running
                      ? `chrono-digits ${elapsedText.length > 5 ? "long" : ""}`
                      : `chrono-digits stopped ${elapsedText.length > 5 ? "long" : ""}`
                  }
                  role="timer"
                  aria-label={`Elapsed ${elapsedText}`}
                >
                  {elapsedText}
                </div>
                <p className="chrono-sub">
                  {circuitElapsedText !== null
                    ? `Circuit ${blockIndex + 1} · ${circuitElapsedText}`
                    : session.plannedMinutes !== null
                      ? `Target ${session.plannedMinutes} min`
                      : running
                        ? "On your time"
                        : "Stop time preserved"}
                </p>
              </div>
            </div>

            {currentBlock && !planOpen && (
              <div
                className="chrono-circuit-card"
                aria-label="Current circuit"
                aria-live="polite"
              >
                <div className="chrono-circuit-head">
                  <div className="chrono-circuit-title">
                    <div className="chrono-circuit-eyebrow-row">
                      <span className="eyebrow">
                        {hasMultiCircuits
                          ? `CIRCUIT ${blockIndex + 1} OF ${blockCount}`
                          : "CURRENT CIRCUIT"}
                      </span>
                      {circuitElapsedText !== null && (
                        <span
                          className="circuit-clock-chip"
                          data-testid="circuit-timer"
                          aria-label={`Circuit timer ${circuitElapsedText}`}
                        >
                          {circuitElapsedText}
                        </span>
                      )}
                    </div>
                    <h3>{currentBlock.name}</h3>
                  </div>

                  {running && (
                    <div
                      className="circuit-rounds-inline"
                      role="group"
                      aria-label={`Rounds for ${currentBlock.name}`}
                    >
                      <div className="circuit-stepper compact">
                        <button
                          type="button"
                          aria-label={`Decrease rounds for ${currentBlock.name}`}
                          disabled={currentRounds <= 0}
                          onClick={() =>
                            repo.adjustPlannedRounds(blockIndex, -1)
                          }
                        >
                          −
                        </button>
                        <span
                          className="circuit-rounds-count"
                          aria-label={`Rounds completed: ${currentRounds}`}
                        >
                          <small aria-hidden="true">RD</small>
                          <strong>{currentRounds}</strong>
                          {plannedRounds && (
                            <small aria-hidden="true">/{plannedRounds}</small>
                          )}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add round for ${currentBlock.name}`}
                          onClick={() =>
                            repo.adjustPlannedRounds(blockIndex, 1)
                          }
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {currentBlock.items.length > 0 ? (
                  <ol className="chrono-circuit-items">
                    {currentBlock.items.map((item) => {
                      const cue = itemCue(item);
                      const name = itemName(item);
                      const track = session.itemTimers?.find(
                        (t) => t.itemId === item.id,
                      );
                      if (!track) {
                        return (
                          <li key={item.id}>
                            <strong>{name}</strong>
                            {cue && <small>{cue}</small>}
                          </li>
                        );
                      }
                      const itemMs = itemTimerElapsedMs(
                        track,
                        session,
                        tickNow,
                      );
                      const itemClock = formatElapsed(itemMs);
                      const benchmark = activeItemTimerBenchmark(
                        session,
                        track,
                        history,
                      );
                      return (
                        <li
                          key={item.id}
                          className={`has-item-timer status-${track.status}`}
                        >
                          <div className="item-timer-top">
                            <strong>{name}</strong>
                            <small>
                              {[cue, benchmark].filter(Boolean).join(" · ")}
                            </small>
                          </div>
                          <div className="item-timer-bar">
                            <span
                              className="item-timer-clock"
                              aria-label={`${name} timer ${itemClock}`}
                            >
                              {track.status === "done" ? "✓ " : ""}
                              {itemClock}
                            </span>
                            {running && (
                              <div className="item-timer-actions">
                                {track.status === "idle" && (
                                  <button
                                    type="button"
                                    className="item-timer-btn start"
                                    aria-label={`Start timer for ${name}`}
                                    onClick={() => repo.startItemTimer(item.id)}
                                  >
                                    Start
                                  </button>
                                )}
                                {track.status === "running" && (
                                  <button
                                    type="button"
                                    className="item-timer-btn stop"
                                    aria-label={`Stop timer for ${name}`}
                                    onClick={() => repo.stopItemTimer(item.id)}
                                  >
                                    Done
                                  </button>
                                )}
                                {track.status === "done" && (
                                  <button
                                    type="button"
                                    className="item-timer-btn reset"
                                    aria-label={`Reset timer for ${name}`}
                                    onClick={() => repo.resetItemTimer(item.id)}
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="muted">No exercises listed in this block.</p>
                )}
                {hasMultiCircuits && running && (
                  <div className="chrono-circuit-nav">
                    {hasPrev && (
                      <button
                        type="button"
                        className="hud-pill"
                        onClick={() => repo.setPlannedBlock(blockIndex - 1)}
                      >
                        ‹ Prev
                      </button>
                    )}
                    {hasNext ? (
                      <button
                        type="button"
                        className="hud-next-button"
                        onClick={() => repo.setPlannedBlock(blockIndex + 1)}
                      >
                        Next circuit →
                      </button>
                    ) : (
                      <span className="chrono-final-badge">Final circuit</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom HUD Dock */}
          <div className="chrono-dock">
            {running ? (
              <div className="chrono-dock-row">
                <button
                  type="button"
                  className={
                    planOpen ? "hud-secondary active" : "hud-secondary"
                  }
                  aria-expanded={planOpen}
                  aria-controls="planned-ref-panel"
                  onClick={() => setPlanOpen((o) => !o)}
                >
                  {planButtonText}
                </button>
                <button
                  type="button"
                  className="primary chrono-end-button"
                  onClick={handleEnd}
                >
                  End workout
                </button>
              </div>
            ) : (
              <div className="end-retry-box chrono-retry" role="alert">
                <p>
                  {saveError ??
                    "Could not save your ended workout. Your stop time is kept."}
                </p>
                <button
                  type="button"
                  className="primary wide-button"
                  onClick={handleEnd}
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Frosted-Glass Collapsible Workout Reference Drawer / Side Panel */}
        {planOpen && (
          <WorkoutRefPanel blocks={session.blocks} onClose={closePlan} />
        )}
      </div>
    </section>
  );
}

const WorkoutRefPanel = memo(function WorkoutRefPanel({
  blocks,
  onClose,
}: {
  blocks: PlanBlock[];
  onClose: () => void;
}) {
  return (
    <aside
      id="planned-ref-panel"
      className="chrono-ref-panel"
      aria-label="Workout reference"
    >
      <div className="chrono-ref-head">
        <span className="eyebrow">WORKOUT REFERENCE</span>
        <button type="button" className="hud-pill small-pill" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="planned-active-scroll" tabIndex={0}>
        <PlanBlocks
          blocks={blocks}
          emptyMessage="No blocks outlined for this workout."
        />
      </div>
    </aside>
  );
});
