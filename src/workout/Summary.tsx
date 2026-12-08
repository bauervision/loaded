import { useState } from "react";
import {
  analyzeSessionCircuits,
  formatCompactDuration,
  formatRoundsLabel,
} from "./circuitInsights";
import { summarize } from "./engine";
import { formatDate, formatWeight } from "./format";
import {
  formatDurationSentence,
  isPlannedSessionRecord,
  plannedElapsedMs,
  type AnySession,
  type PlannedSession,
} from "./plannedSession";
import { PlanBlocks } from "./PlanViews";
import { elapsedMs, formatElapsed } from "./timer";
import { useWorkout } from "./useWorkout";

export default function Summary({
  session,
  onDone,
  onOpenSavedPlanned,
}: {
  session: AnySession;
  onDone: () => void;
  onOpenSavedPlanned?: (id: string) => void;
}) {
  if (isPlannedSessionRecord(session))
    return (
      <PlannedSummary
        session={session}
        onDone={onDone}
        onOpenSavedPlanned={onOpenSavedPlanned}
      />
    );
  const stats = summarize(session);
  const sets = session.type === "sets";
  const showDuration = session.timerEnabled || session.timer.visible;
  return (
    <section className="summary-view" aria-label="Workout summary">
      <p className="eyebrow">
        {session.status === "ended" ? "ENDED EARLY" : "WORKOUT COMPLETE"} ·{" "}
        {formatDate(session.startedAt)}
      </p>
      <h2 className="view-title">{session.name}</h2>
      <dl className="stats">
        {showDuration && (
          <div>
            <dt>Time</dt>
            <dd>
              {formatElapsed(
                elapsedMs(
                  session.timer,
                  session.finishedAt ?? session.startedAt,
                ),
              )}
            </dd>
          </div>
        )}
        <div>
          <dt>Completed</dt>
          <dd>{stats.completed}</dd>
        </div>
        <div>
          <dt>Skipped</dt>
          <dd>{stats.skipped}</dd>
        </div>
        <div>
          <dt>Total reps</dt>
          <dd>{stats.totalReps}</dd>
        </div>
      </dl>
      <ol className="review-blocks">
        {session.blocks.map((b) => (
          <li key={b.id}>
            <strong>{sets ? b.exercises[0].exercise.name : b.name}</strong>
            <ul>
              {session.occurrences
                .filter((o) => o.blockId === b.id)
                .map((o) => (
                  <li key={o.id} className={o.status}>
                    <span>
                      {sets
                        ? `Set ${o.round}`
                        : `R${o.round} ${o.exercise.name}`}
                    </span>
                    <span className="muted">
                      {o.status === "completed"
                        ? `${o.actualReps} × ${formatWeight(o.actualWeight)}`
                        : "skipped"}
                    </span>
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ol>
      <button className="primary wide-button" onClick={onDone}>
        Back to Today's Workout
      </button>
    </section>
  );
}

function PlannedSummary({
  session,
  onDone,
  onOpenSavedPlanned,
}: {
  session: PlannedSession;
  onDone: () => void;
  onOpenSavedPlanned?: (id: string) => void;
}) {
  const [{ planned, history }, repo] = useWorkout();
  const [saveName, setSaveName] = useState(session.name);
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);

  const savedWorkout = session.quick
    ? planned.find((w) => w.id === session.plannedWorkoutId)
    : undefined;

  const durationMs = plannedElapsedMs(
    session,
    session.finishedAt ?? session.startedAt,
  );
  const clock = formatElapsed(durationMs);
  const analysis = analyzeSessionCircuits(session, history);

  const handleSaveQuick = () => {
    const res = repo.saveSessionAsPlanned(session.id, saveName);
    if (!res.ok) {
      setSaveErrors(res.errors);
      setSaveFailed(false);
      return;
    }
    setSaveErrors([]);
    setSaveFailed(res.saved === "failed");
  };

  return (
    <section
      className="summary-view planned-summary"
      aria-label="Workout summary"
    >
      <p className="eyebrow">WORKOUT ENDED · {formatDate(session.startedAt)}</p>
      <h2 className="view-title">{session.name}</h2>
      <div className="planned-summary-card">
        <p className="summary-headline">Workout ended.</p>
        <p className="summary-duration">{formatDurationSentence(durationMs)}</p>
        <p className="summary-clock" aria-label={`Duration ${clock}`}>
          {clock}
        </p>
      </div>
      <button className="primary wide-button" onClick={onDone}>
        Back to home
      </button>
      {analysis.highlights.length > 0 && (
        <div className="summary-insights" aria-label="Pace insights">
          <p className="eyebrow">PACE INSIGHTS</p>
          <ul>
            {analysis.highlights.map((h) => (
              <li key={h.text} className={`tone-${h.tone}`}>
                {h.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {analysis.hasTrackedData && (
        <>
          <p className="eyebrow section-gap">CIRCUIT BREAKDOWN</p>
          <ol className="summary-circuits" aria-label="Circuit breakdown">
            {analysis.circuits.map((c) => (
              <li
                key={`${c.blockId}:${c.blockIndex}`}
                className={`summary-circuit-item status-${c.status}`}
              >
                <div className="summary-circuit-head">
                  <strong>{c.blockName}</strong>
                  {c.badge && (
                    <span className={`pace-badge status-${c.status}`}>
                      {c.badge}
                    </span>
                  )}
                </div>
                <div className="summary-circuit-metrics">
                  <span className="summary-circuit-time">
                    {c.durationMs !== null && c.durationMs > 0
                      ? formatElapsed(c.durationMs)
                      : "Not timed"}
                  </span>
                  {c.rounds > 0 && (
                    <span className="summary-circuit-rounds">
                      {formatRoundsLabel(c.rounds)}
                      {c.msPerRound !== null &&
                        ` · ${formatCompactDuration(c.msPerRound)}/rd`}
                    </span>
                  )}
                </div>
                {c.message && (
                  <p className="summary-circuit-msg">{c.message}</p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {session.quick && (
        <div className="quick-save-card">
          {savedWorkout && !saveFailed ? (
            <div className="quick-saved-row">
              <div>
                <p className="eyebrow">SAVED WORKOUT</p>
                <strong>{savedWorkout.name}</strong>
              </div>
              {onOpenSavedPlanned && (
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => onOpenSavedPlanned(savedWorkout.id)}
                >
                  View workout
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="eyebrow">LIKED THIS QUICK WORKOUT?</p>
              <label className="field-label" htmlFor="quick-save-name">
                Save to your workouts
              </label>
              <input
                id="quick-save-name"
                className="text-input"
                maxLength={60}
                value={saveName}
                onChange={(e) => {
                  setSaveName(e.target.value);
                  if (saveErrors.length) setSaveErrors([]);
                }}
              />
              {saveErrors.map((err) => (
                <span key={err} className="field-error" role="alert">
                  {err}
                </span>
              ))}
              {saveFailed ? (
                <button
                  type="button"
                  className="secondary wide-button"
                  onClick={() => {
                    if (repo.retryUnsaved() === "ok") setSaveFailed(false);
                  }}
                >
                  Retry save
                </button>
              ) : (
                <button
                  type="button"
                  className="secondary wide-button"
                  onClick={handleSaveQuick}
                >
                  Save workout
                </button>
              )}
            </>
          )}
        </div>
      )}
      {session.blocks.length > 0 && (
        <>
          <p className="eyebrow section-gap">PLANNED OUTLINE</p>
          <PlanBlocks blocks={session.blocks} />
        </>
      )}
    </section>
  );
}
