import { useEffect, useRef, useState } from "react";
import pkg from "../../package.json";
import ActivePlannedWorkout from "./ActivePlannedWorkout";
import ActiveWorkout from "./ActiveWorkout";
import Builder from "./Builder";
import { Confirm } from "./Controls";
import { progress } from "./engine";
import ExerciseLibrary from "./ExerciseLibrary";
import { formatDate } from "./format";
import { newPlannedWorkout, type PlannedWorkout, type Weekday } from "./plan";
import {
  isPlannedSessionRecord,
  plannedElapsedMs,
  type PlannedSession,
} from "./plannedSession";
import PlannedEditor, { type PlannedDraft } from "./PlannedEditor";
import {
  PlannedWorkoutView,
  TodayCard,
  WeeklyPlan,
  type WorkoutRef,
} from "./PlanViews";
import QuickWorkoutSheet from "./QuickWorkoutSheet";
import type { StartPlannedResult } from "./repository";
import Summary from "./Summary";
import { draftFromTemplate, type TemplateDraft } from "./templates";
import { TemplateList, TemplateReview } from "./TemplateViews";
import { formatElapsed } from "./timer";
import { useWorkoutView } from "./useWorkout";
import "./workout.css";
import "./plan.css";

type View =
  | { name: "home" }
  | {
      name: "builder";
      draft: TemplateDraft;
      /** Serialized draft when opened; detects unsaved changes. */
      initial: string;
      from: View;
    }
  | { name: "templates" }
  | { name: "review"; id: string; from?: View }
  | { name: "plan"; focusDay?: Weekday }
  | { name: "planned"; id: string; from: View }
  | {
      name: "plannedEditor";
      draft: PlannedDraft;
      initial: string;
      from: View;
    }
  | { name: "active" }
  | { name: "summary"; id: string };

export default function WorkoutTab() {
  const [data, repo] = useWorkoutView();
  const { active, templates, history, notices } = data;
  const activePlanned =
    active && isPlannedSessionRecord(active) ? active : null;
  const runningLegacy =
    active && !isPlannedSessionRecord(active) && active.status === "active"
      ? active
      : null;
  const currentActive = activePlanned ?? runningLegacy;
  // An interrupted workout resumes straight into its active screen.
  const [view, setView] = useState<View>(() =>
    currentActive ? { name: "active" } : { name: "home" },
  );
  const [library, setLibrary] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<View | null>(null);
  const lastStartRef = useRef<{ id: string; at: number } | null>(null);

  const start = (id: string) => {
    const error = repo.startWorkout(id);
    if (error) setBlocked(error);
    else setView({ name: "active" });
  };
  const handlePlannedStartResult = (id: string, res: StartPlannedResult) => {
    if (res.ok) {
      lastStartRef.current = { id, at: Date.now() };
      setView({ name: "active" });
      return;
    }
    if (res.reason === "active") {
      const rapidSame =
        lastStartRef.current?.id === id &&
        Date.now() - lastStartRef.current.at < 400 &&
        isPlannedSessionRecord(res.existing) &&
        res.existing.plannedWorkoutId === id;
      if (!rapidSame) {
        repo.info(
          `Returned to your active workout (“${res.existing.name}”). End it before starting another.`,
        );
      }
      setView({ name: "active" });
      return;
    }
    if (res.reason === "pending_end") {
      repo.info(
        `Finish saving your ended workout (“${res.existing.name}”) before starting another.`,
      );
      setView({ name: "active" });
    }
  };
  const startPlanned = (id: string) =>
    handlePlannedStartResult(id, repo.startPlannedWorkout(id));
  const startQuickPlanned = (workout: PlannedWorkout) => {
    setQuickOpen(false);
    handlePlannedStartResult(
      workout.id,
      repo.startQuickPlannedWorkout(workout),
    );
  };
  const startRef = (ref: WorkoutRef) => {
    if (ref.format === "planned") startPlanned(ref.id);
    else start(ref.id);
  };
  const home = () => setView({ name: "home" });
  const openBuilder = (draft: TemplateDraft, from: View) =>
    setView({ name: "builder", draft, initial: JSON.stringify(draft), from });
  const edit = (id: string, from: View) => {
    const template = templates.find((t) => t.id === id);
    if (template) openBuilder(draftFromTemplate(template), from);
  };
  const openPlannedEditor = (draft: PlannedDraft, from: View) =>
    setView({
      name: "plannedEditor",
      draft,
      initial: JSON.stringify(draft.workout),
      from,
    });
  const editPlanned = (id: string, from: View) => {
    const workout = data.planned.find((w) => w.id === id);
    if (workout)
      openPlannedEditor(
        { workout: structuredClone(workout), baseUpdatedAt: workout.updatedAt },
        from,
      );
  };
  const createPlanned = (assignTo: Weekday | undefined, from: View) =>
    openPlannedEditor(
      {
        // Named after the day being planned, never the current weekday.
        workout: newPlannedWorkout(Date.now(), assignTo),
        baseUpdatedAt: null,
        assignTo,
      },
      from,
    );
  const viewRef = (ref: WorkoutRef, from: View) =>
    setView(
      ref.format === "planned"
        ? { name: "planned", id: ref.id, from }
        : { name: "review", id: ref.id, from },
    );
  const backLabel = (from: View) =>
    from.name === "home"
      ? "Today"
      : from.name === "plan"
        ? "Weekly plan"
        : from.name === "templates"
          ? "Saved"
          : "Back";

  let content;
  if (view.name === "plannedEditor")
    content = (
      <PlannedEditor
        draft={view.draft}
        onChange={(draft) => setView({ ...view, draft })}
        onCancel={() =>
          JSON.stringify(view.draft.workout) === view.initial
            ? setView(view.from)
            : setLeaving(view.from)
        }
        onSaved={(w) =>
          // Return to the review it was opened from, keeping its back target.
          setView(
            view.from.name === "planned" && view.from.id === w.id
              ? view.from
              : { name: "planned", id: w.id, from: view.from },
          )
        }
      />
    );
  else if (view.name === "plan")
    content = (
      <WeeklyPlan
        focusDay={view.focusDay}
        onBack={home}
        onView={(ref) => viewRef(ref, { name: "plan" })}
        onCreate={(day) => createPlanned(day, { name: "plan" })}
      />
    );
  else if (view.name === "planned") {
    const workout = data.planned.find((w) => w.id === view.id);
    content = workout ? (
      <PlannedWorkoutView
        workout={workout}
        backLabel={backLabel(view.from)}
        onBack={() => setView(view.from)}
        onStart={() => startPlanned(workout.id)}
        onEdit={() => editPlanned(workout.id, view)}
        onDuplicated={(id) => setView({ ...view, id })}
        onDeleted={() => setView(view.from)}
      />
    ) : (
      <Missing onBack={() => setView(view.from)} />
    );
  } else if (view.name === "builder")
    content = (
      <Builder
        draft={view.draft}
        onChange={(draft) => setView({ ...view, draft })}
        onCancel={() =>
          // Cancel discards edits; ask only when something actually changed.
          JSON.stringify(view.draft) === view.initial
            ? setView(view.from)
            : setLeaving(view.from)
        }
        onSaved={(t) =>
          setView(
            view.from.name === "templates"
              ? view.from
              : { name: "review", id: t.id },
          )
        }
      />
    );
  else if (view.name === "templates")
    content = (
      <TemplateList
        onBack={home}
        onOpen={(id) => setView({ name: "review", id })}
        onStart={start}
        onEdit={(id) => edit(id, { name: "templates" })}
        onOpenPlanned={(id) =>
          setView({ name: "planned", id, from: { name: "templates" } })
        }
        onEditPlanned={(id) => editPlanned(id, { name: "templates" })}
      />
    );
  else if (view.name === "review") {
    const template = templates.find((t) => t.id === view.id);
    const back: View = view.from ?? { name: "templates" };
    content = template ? (
      <TemplateReview
        template={template}
        backLabel={backLabel(back)}
        onBack={() => setView(back)}
        onStart={() => start(template.id)}
        onEdit={() => edit(template.id, view)}
        onDeleted={() => setView(back)}
      />
    ) : (
      <Missing onBack={() => setView(back)} />
    );
  } else if (view.name === "active" && activePlanned)
    content = (
      <ActivePlannedWorkout
        session={activePlanned}
        onEnded={(id) => setView({ name: "summary", id })}
        onHome={home}
      />
    );
  else if (view.name === "active" && runningLegacy)
    content = (
      <ActiveWorkout
        session={runningLegacy}
        onFinished={(id) => setView({ name: "summary", id })}
        onHome={home}
      />
    );
  else if (view.name === "summary") {
    const session =
      history.find((s) => s.id === view.id) ??
      (active?.id === view.id ? active : undefined);
    content = session ? (
      <Summary
        session={session}
        onDone={home}
        onOpenSavedPlanned={(id) =>
          setView({ name: "planned", id, from: { name: "home" } })
        }
      />
    ) : (
      <Missing onBack={home} />
    );
  } else
    content = (
      <section className="workout-home" aria-label="Today's workout">
        <div className="home-grid">
          <div className="home-primary">
            {currentActive && (
              <div className="resume">
                <p className="eyebrow">
                  {activePlanned?.status === "ended"
                    ? "SAVE PENDING"
                    : "ACTIVE WORKOUT"}
                </p>
                <strong>{currentActive.name}</strong>
                <small>
                  {activePlanned ? (
                    <LiveResumeElapsed session={activePlanned} />
                  ) : runningLegacy ? (
                    `${progress(runningLegacy).done} of ${progress(runningLegacy).total} done`
                  ) : null}
                </small>
                <button
                  className="primary wide-button"
                  onClick={() => setView({ name: "active" })}
                >
                  Resume workout
                </button>
              </div>
            )}
            <TodayCard
              onStart={startRef}
              onView={(ref) => viewRef(ref, { name: "home" })}
              onPlanDay={(day) => setView({ name: "plan", focusDay: day })}
              onOpenPlan={() => setView({ name: "plan" })}
            />
          </div>
          <div className="home-secondary">
            <p className="eyebrow section-gap home-workouts-eyebrow">
              WORKOUTS
            </p>
            <button
              type="button"
              className="quick-launch-card"
              onClick={() => setQuickOpen(true)}
            >
              <span className="quick-launch-icon" aria-hidden="true">
                ⚡
              </span>
              <span className="quick-launch-text">
                <strong>Quick workout</strong>
                <small>Generate a Strength, Cardio, or Mobility circuit</small>
              </span>
              <span className="row-chevron" aria-hidden="true">
                ›
              </span>
            </button>
            <div className="home-actions">
              <button
                className={currentActive ? "secondary big" : "primary big"}
                onClick={() => createPlanned(undefined, { name: "home" })}
              >
                <span aria-hidden="true">＋</span>
                Design new
              </button>
              <button
                className="secondary big"
                onClick={() => setView({ name: "templates" })}
              >
                <span aria-hidden="true">↺</span>
                Open previous
                <small>{templates.length + data.planned.length} saved</small>
              </button>
            </div>
            <button className="link-button" onClick={() => setLibrary(true)}>
              Exercise library · {data.exercises.length}
            </button>
            {history.length > 0 && (
              <>
                <p className="eyebrow section-gap">RECENT</p>
                <ul className="row-list">
                  {[...history]
                    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
                    .slice(0, 5)
                    .map((s) => (
                      <li key={s.id}>
                        <button
                          className="row-main"
                          onClick={() => setView({ name: "summary", id: s.id })}
                        >
                          <strong>{s.name}</strong>
                          <small>
                            {isPlannedSessionRecord(s)
                              ? `${formatDate(s.startedAt)} · ${formatElapsed(plannedElapsedMs(s, s.finishedAt ?? s.startedAt))}`
                              : `${formatDate(s.startedAt)} · ${s.occurrences.filter((o) => o.status === "completed").length} sets${s.status === "ended" ? " · ended early" : ""}`}
                          </small>
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </div>
        </div>
        <p className="footnote">
          Saved on this device only. Clearing browser data erases workouts. · v
          {pkg.version}
        </p>
      </section>
    );

  const summarySession =
    view.name === "summary"
      ? (history.find((s) => s.id === view.id) ??
        (active?.id === view.id ? active : undefined))
      : undefined;
  const isPinnedFullscreen =
    (view.name === "active" && Boolean(activePlanned)) ||
    Boolean(summarySession && isPlannedSessionRecord(summarySession));
  const showResumeBar =
    Boolean(currentActive) && view.name !== "active" && view.name !== "home";

  return (
    <div className={isPinnedFullscreen ? "workout workout-pinned" : "workout"}>
      {notices.length > 0 && (
        <ul className="notices">
          {notices.map((n) => (
            <li
              key={n.id}
              className={n.kind}
              role={n.kind === "error" ? "alert" : "status"}
            >
              <span>{n.text}</span>
              {n.retry && (
                <button
                  className="secondary small"
                  onClick={() => {
                    const pendingId =
                      activePlanned?.status === "ended"
                        ? activePlanned.id
                        : null;
                    const r = repo.retryUnsaved();
                    if (pendingId && r === "ok")
                      setView({ name: "summary", id: pendingId });
                  }}
                >
                  Retry
                </button>
              )}
              <button
                className="icon-button"
                aria-label="Dismiss message"
                onClick={() => repo.dismissNotice(n.id)}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {showResumeBar && currentActive && (
        <div className="resume-bar" role="region" aria-label="Active workout">
          <div className="resume-bar-info">
            <span className="eyebrow">
              {activePlanned?.status === "ended"
                ? "SAVE PENDING"
                : "ACTIVE WORKOUT"}
            </span>
            <strong>{currentActive.name}</strong>
          </div>
          <button
            className="primary small"
            onClick={() => setView({ name: "active" })}
          >
            Resume workout
          </button>
        </div>
      )}
      {content}
      <ExerciseLibrary open={library} onClose={() => setLibrary(false)} />
      <QuickWorkoutSheet
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onStart={startQuickPlanned}
      />
      <Confirm
        open={Boolean(blocked)}
        title="Workout in progress"
        message={blocked ?? ""}
        confirmLabel={currentActive ? "Resume workout" : "OK"}
        onCancel={() => setBlocked(null)}
        onConfirm={() => {
          setBlocked(null);
          if (currentActive) setView({ name: "active" });
        }}
      />
      <Confirm
        open={Boolean(leaving)}
        title="Discard changes?"
        message="Unsaved changes to this workout will be lost."
        confirmLabel="Discard"
        danger
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          if (leaving) setView(leaving);
          setLeaving(null);
        }}
      />
    </div>
  );
}

function LiveResumeElapsed({ session }: { session: PlannedSession }) {
  const [now, setNow] = useState(() => Date.now());
  const running = session.status === "active";
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [running]);
  const text = formatElapsed(
    plannedElapsedMs(
      session,
      running ? Math.max(now, Date.now()) : (session.finishedAt ?? now),
    ),
  );
  return (
    <>{running ? `Elapsed ${text}` : `Stopped at ${text} · retry to save`}</>
  );
}

function Missing({ onBack }: { onBack: () => void }) {
  return (
    <section>
      <p className="empty">This item is no longer available.</p>
      <button className="secondary" onClick={onBack}>
        Back
      </button>
    </section>
  );
}
