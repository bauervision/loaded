import { useState } from "react";
import {
  analyzeSessionCircuits,
  formatCompactDuration,
  formatRoundsLabel,
} from "./circuitInsights";
import { summarize } from "./engine";
import { formatDate, formatWeight } from "./format";
import { itemName } from "./plan";
import {
  isPlannedSessionRecord,
  plannedElapsedMs,
  type AnySession,
  type PlannedSession,
} from "./plannedSession";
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

const CELEBRATION_PARTICLES = [
  { x: 8, delay: 0, dur: 5.4, size: 7, hue: "lime", drift: 18 },
  { x: 14, delay: 0.6, dur: 6.2, size: 5, hue: "mint", drift: -14 },
  { x: 21, delay: 0.2, dur: 5.0, size: 8, hue: "gold", drift: 22 },
  { x: 27, delay: 1.1, dur: 6.8, size: 6, hue: "lime", drift: -18 },
  { x: 34, delay: 0.4, dur: 5.6, size: 5, hue: "coral", drift: 12 },
  { x: 40, delay: 1.5, dur: 6.0, size: 7, hue: "mint", drift: -20 },
  { x: 46, delay: 0.1, dur: 5.2, size: 9, hue: "lime", drift: 15 },
  { x: 53, delay: 0.9, dur: 6.4, size: 6, hue: "gold", drift: -12 },
  { x: 59, delay: 0.3, dur: 5.8, size: 7, hue: "mint", drift: 20 },
  { x: 65, delay: 1.3, dur: 6.6, size: 5, hue: "lime", drift: -16 },
  { x: 72, delay: 0.5, dur: 5.3, size: 8, hue: "coral", drift: 14 },
  { x: 78, delay: 1.7, dur: 6.1, size: 6, hue: "gold", drift: -22 },
  { x: 85, delay: 0.2, dur: 5.5, size: 7, hue: "lime", drift: 16 },
  { x: 91, delay: 1.0, dur: 6.5, size: 5, hue: "mint", drift: -14 },
  { x: 18, delay: 2.1, dur: 5.9, size: 6, hue: "gold", drift: 10 },
  { x: 49, delay: 2.4, dur: 5.7, size: 8, hue: "lime", drift: -15 },
  { x: 68, delay: 2.0, dur: 6.3, size: 6, hue: "mint", drift: 18 },
  { x: 82, delay: 2.6, dur: 5.4, size: 7, hue: "coral", drift: -12 },
] as const;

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
  const totalRounds = analysis.circuits.reduce((sum, c) => sum + c.rounds, 0);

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
      className="chrono-stage summary-stage"
      data-aura="volt"
      aria-label="Workout summary"
    >
      {/* Living kinetic backdrop + celebration particles */}
      <div className="chrono-bg" aria-hidden="true">
        <div className="chrono-orb orb-a" />
        <div className="chrono-orb orb-b" />
        <div className="chrono-orb orb-c" />
        <div className="chrono-halo" />
        <div className="chrono-grid" />
        <div className="summary-particles">
          {CELEBRATION_PARTICLES.map((p, i) => (
            <span
              key={i}
              className={`summary-particle hue-${p.hue}`}
              style={{
                left: `${p.x}%`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: `${p.delay}s`,
                animationDuration: `${p.dur}s`,
                ["--drift" as string]: `${p.drift}px`,
              }}
            />
          ))}
        </div>
      </div>

      <div className="chrono-shell summary-shell">
        <header className="chrono-topbar summary-topbar">
          <div className="chrono-identity">
            <div className="chrono-badges">
              <span className="summary-done-badge">
                <span aria-hidden="true">★</span>
                WORKOUT ENDED
              </span>
              <span className="summary-date-pill">
                {formatDate(session.startedAt)}
              </span>
            </div>
            <h2 className="chrono-title">{session.name}</h2>
          </div>
          <div className="chrono-top-actions">
            <button
              type="button"
              className="hud-pill summary-home-pill"
              onClick={onDone}
            >
              ‹ Back to home
            </button>
          </div>
        </header>

        <div className="summary-scroll" tabIndex={0}>
          <div className="summary-content">
            <div className="summary-hero-card">
              <p className="summary-headline">Workout ended.</p>
              <p
                className={`summary-clock summary-hero-clock ${clock.length > 5 ? "long" : ""}`}
                aria-label={`Duration ${clock}`}
              >
                {clock}
              </p>
              {totalRounds > 0 && (
                <p className="summary-hero-meta">
                  {formatRoundsLabel(totalRounds)} logged across{" "}
                  {session.blocks.length}{" "}
                  {session.blocks.length === 1 ? "circuit" : "circuits"}
                </p>
              )}
            </div>

            {analysis.highlights.length > 0 && (
              <div
                className="summary-insights summary-glass"
                aria-label="Pace insights"
              >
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

            {analysis.timedItems.length > 0 && (
              <div className="summary-section">
                <p className="eyebrow">TIMED EXERCISES</p>
                <ol className="summary-circuits" aria-label="Timed exercises">
                  {analysis.timedItems.map((t) => (
                    <li
                      key={t.itemId}
                      className={`summary-circuit-item summary-glass status-${t.status}`}
                    >
                      <div className="summary-circuit-head">
                        <strong>
                          {t.itemName}
                          {t.goalLabel && (
                            <span className="summary-goal-tag">
                              {" "}
                              · {t.goalLabel}
                            </span>
                          )}
                        </strong>
                        {t.badge && (
                          <span className={`pace-badge status-${t.status}`}>
                            {t.badge}
                          </span>
                        )}
                      </div>
                      <div className="summary-circuit-metrics">
                        <span className="summary-circuit-time">
                          {formatElapsed(t.durationMs)}
                        </span>
                      </div>
                      <p className="summary-circuit-msg">{t.message}</p>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {analysis.hasTrackedData && (
              <div className="summary-section">
                <p className="eyebrow">CIRCUIT BREAKDOWN</p>
                <ol
                  className={`summary-circuits ${analysis.circuits.length > 1 ? "multi" : ""}`}
                  aria-label="Circuit breakdown"
                >
                  {analysis.circuits.map((c) => {
                    const block = session.blocks[c.blockIndex];
                    const names = block
                      ? block.items.map(itemName).filter(Boolean)
                      : [];
                    return (
                      <li
                        key={`${c.blockId}:${c.blockIndex}`}
                        className={`summary-circuit-item summary-glass status-${c.status}`}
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
                        {names.length > 0 && (
                          <p className="summary-circuit-exercises">
                            {names.join(" · ")}
                          </p>
                        )}
                        {c.message && (
                          <p className="summary-circuit-msg">{c.message}</p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {session.quick && (
              <div className="quick-save-card summary-glass">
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
                          if (repo.retryUnsaved() === "ok")
                            setSaveFailed(false);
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
          </div>
        </div>
      </div>
    </section>
  );
}
