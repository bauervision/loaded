import { useState } from "react";
import { workoutCoachingAlerts } from "./circuitInsights";
import { Confirm, Modal } from "./Controls";
import { formatDate } from "./format";
import {
  NOT_SET,
  WEEKDAYS,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  dayStatusText,
  daysUsing,
  deleteMessage,
  describeBlock,
  describePlannedWorkout,
  distinguishRows,
  describeTiming,
  formatCardioTarget,
  formatSet,
  formatSetSequence,
  formatStretchTarget,
  itemName,
  listDays,
  resolveDay,
  type PlanBlock,
  type PlannedWorkout,
  type ResolvedDay,
  type StrengthItem,
  type Weekday,
} from "./plan";
import { describeTemplate, sortTemplates } from "./templates";
import { useLocalDay } from "./useLocalDay";
import { useWorkout, useWorkoutView } from "./useWorkout";

/** Blocks previewed on Today; the full list is one tap away. */
const TODAY_PREVIEW = 4;

/** A schedule target the user can open: either workout format. */
export type WorkoutRef = { format: "planned" | "template"; id: string };

function useDay(day: Weekday): ResolvedDay {
  const [{ schedule, planned, templates }] = useWorkoutView();
  return resolveDay(schedule, day, planned, templates);
}

// ---- Today ------------------------------------------------------------------

export function TodayCard({
  onStart,
  onView,
  onPlanDay,
  onOpenPlan,
}: {
  onStart: (ref: WorkoutRef) => void;
  onView: (ref: WorkoutRef) => void;
  onPlanDay: (day: Weekday) => void;
  onOpenPlan: () => void;
}) {
  const today = useLocalDay();
  const [picked, setPicked] = useState<Weekday | null>(null);
  const day = picked ?? today;
  const resolved = useDay(day);
  const isToday = day === today;
  return (
    <section className="today-card" aria-label="Today's plan">
      <div className="today-head">
        <p className="eyebrow">
          {isToday ? "TODAY" : "VIEWING"} · {WEEKDAY_NAMES[day].toUpperCase()}
        </p>
        {!isToday && (
          <button className="link-button" onClick={() => setPicked(null)}>
            Back to today
          </button>
        )}
      </div>
      <div className="day-chips" role="group" aria-label="View another day">
        {WEEKDAYS.map((d) => (
          <button
            key={d}
            aria-label={`${WEEKDAY_NAMES[d]}${d === today ? " (today)" : ""}`}
            aria-pressed={d === day}
            className={[
              d === day ? "selected" : "",
              d === today ? "is-today" : "",
            ]
              .join(" ")
              .trim()}
            onClick={() => setPicked(d === today ? null : d)}
          >
            {WEEKDAY_SHORT[d]}
          </button>
        ))}
      </div>
      <DayBody
        day={day}
        resolved={resolved}
        onStart={onStart}
        onView={onView}
        onPlanDay={onPlanDay}
        onOpenPlan={onOpenPlan}
      />
    </section>
  );
}

function DayBody({
  day,
  resolved,
  onStart,
  onView,
  onPlanDay,
  onOpenPlan,
}: {
  day: Weekday;
  resolved: ResolvedDay;
  onStart: (ref: WorkoutRef) => void;
  onView: (ref: WorkoutRef) => void;
  onPlanDay: (day: Weekday) => void;
  onOpenPlan: () => void;
}) {
  const name = WEEKDAY_NAMES[day];
  if (resolved.status === "rest")
    return (
      <div className="day-body">
        <h2 className="day-title">Rest day</h2>
        <p className="muted">{name} is planned as a rest day.</p>
        <button className="secondary wide-button" onClick={onOpenPlan}>
          Edit weekly plan
        </button>
      </div>
    );
  if (resolved.status === "unplanned")
    return (
      <div className="day-body">
        <h2 className="day-title">Nothing planned</h2>
        <p className="muted">{name} has no workout or rest day yet.</p>
        <button className="primary wide-button" onClick={() => onPlanDay(day)}>
          Plan {name}
        </button>
      </div>
    );
  if (resolved.status === "missing")
    return (
      <div className="day-body">
        <h2 className="day-title">Workout missing</h2>
        <p className="muted">
          The workout assigned to {name} was deleted or can't be read. Choose
          another workout, or mark the day as rest or unplanned.
        </p>
        <button className="primary wide-button" onClick={() => onPlanDay(day)}>
          Fix {name}
        </button>
      </div>
    );
  const w = resolved.workout;
  return (
    <div className="day-body">
      <h2 className="day-title">{w.name}</h2>
      <p className="muted">
        {[
          w.plannedMinutes !== null && `Planned ${w.plannedMinutes} min`,
          describePlannedWorkout(w),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {w.blocks.length > 0 && (
        <ol className="today-blocks">
          {w.blocks.slice(0, TODAY_PREVIEW).map((b) => (
            <li key={b.id}>
              <strong>{b.name}</strong>
              <small>
                {describeBlock(b)}
                {b.items.length > 0 && ` — ${b.items.map(itemName).join(", ")}`}
              </small>
            </li>
          ))}
        </ol>
      )}
      {w.blocks.length > TODAY_PREVIEW && (
        <p className="muted more-blocks">
          + {w.blocks.length - TODAY_PREVIEW} more block
          {w.blocks.length - TODAY_PREVIEW === 1 ? "" : "s"}
        </p>
      )}
      <button
        className="primary wide-button"
        onClick={() =>
          onStart({
            format: resolved.format,
            id: w.id,
          })
        }
      >
        Start workout
      </button>
      <div className="action-row">
        <button
          className="secondary"
          onClick={() =>
            onView({
              format: resolved.format,
              id: w.id,
            })
          }
        >
          View workout
        </button>
        <button className="secondary" onClick={onOpenPlan}>
          Weekly plan
        </button>
      </div>
    </div>
  );
}

// ---- Weekly plan ----------------------------------------------------------

export function WeeklyPlan({
  onBack,
  onView,
  onCreate,
  focusDay,
}: {
  onBack: () => void;
  onView: (ref: WorkoutRef) => void;
  onCreate: (assignTo: Weekday) => void;
  /** Open this day's sheet immediately (e.g. "Plan Tuesday"). */
  focusDay?: Weekday;
}) {
  const [{ schedule, planned, templates }] = useWorkoutView();
  const today = useLocalDay();
  const [editing, setEditing] = useState<Weekday | null>(focusDay ?? null);
  return (
    <section className="weekly-plan" aria-label="Weekly plan">
      <div className="view-head">
        <button className="link-button" onClick={onBack}>
          ‹ Back
        </button>
        <span className="eyebrow">WEEKLY PLAN</span>
      </div>
      <h2 className="view-title">Exercise plan</h2>
      <p className="muted">
        Repeats every week. Days you don't plan stay unplanned.
      </p>
      <ol className="row-list week-list">
        {WEEKDAYS.map((d) => {
          const r = resolveDay(schedule, d, planned, templates);
          const text = dayStatusText(r);
          return (
            <li key={d} className={`day-${r.status}`}>
              <button
                className="row-main"
                aria-label={`${WEEKDAY_NAMES[d]}: ${text}. Change`}
                onClick={() => setEditing(d)}
              >
                <strong>
                  {WEEKDAY_NAMES[d]}
                  {d === today && <span className="today-badge">Today</span>}
                </strong>
                <small>{text}</small>
              </button>
              <span className="row-chevron" aria-hidden="true">
                ›
              </span>
            </li>
          );
        })}
      </ol>
      <DaySheet
        day={editing}
        onClose={() => setEditing(null)}
        onView={(ref) => {
          setEditing(null);
          onView(ref);
        }}
        onCreate={(d) => {
          setEditing(null);
          onCreate(d);
        }}
      />
    </section>
  );
}

function DaySheet({
  day,
  onClose,
  onView,
  onCreate,
}: {
  day: Weekday | null;
  onClose: () => void;
  onView: (ref: WorkoutRef) => void;
  onCreate: (day: Weekday) => void;
}) {
  const [{ schedule, planned, templates }, repo] = useWorkoutView();
  const [choosing, setChoosing] = useState(false);
  const close = () => {
    setChoosing(false);
    onClose();
  };
  const r = day ? resolveDay(schedule, day, planned, templates) : null;
  const name = day ? WEEKDAY_NAMES[day] : "";
  const assignedId =
    r?.status === "active"
      ? r.workout.id
      : r?.status === "missing"
        ? r.workoutId
        : null;
  const showList =
    choosing || r?.status === "active" || r?.status === "missing";
  const others =
    day && assignedId
      ? daysUsing(schedule, assignedId).filter((d) => d !== day)
      : [];
  const rows = [
    ...planned.map((w) => ({
      format: "planned" as const,
      id: w.id,
      name: w.name,
      detail: describePlannedWorkout(w),
      updatedAt: w.updatedAt,
    })),
    ...sortTemplates(templates).map((t) => ({
      format: "template" as const,
      id: t.id,
      name: t.name,
      detail: describeTemplate(t),
      updatedAt: t.updatedAt,
    })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
  const options = distinguishRows(rows, schedule, formatDate);

  return (
    <Modal open={day !== null} title={name} onClose={close} wide>
      {day && r && (
        <>
          <div className="segment day-status" aria-label={`${name} plan`}>
            <button
              aria-pressed={r.status === "unplanned" && !choosing}
              className={
                r.status === "unplanned" && !choosing ? "selected" : ""
              }
              onClick={() => {
                setChoosing(false);
                repo.setDay(day, { status: "unplanned" });
              }}
            >
              Unplanned
            </button>
            <button
              aria-pressed={r.status === "rest" && !choosing}
              className={r.status === "rest" && !choosing ? "selected" : ""}
              onClick={() => {
                setChoosing(false);
                repo.setDay(day, { status: "rest" });
              }}
            >
              Rest
            </button>
            <button
              aria-pressed={showList}
              className={showList ? "selected" : ""}
              onClick={() => setChoosing(true)}
            >
              Workout
            </button>
          </div>
          {r.status === "missing" && (
            <p className="sheet-text warn-text" role="status">
              The workout assigned to {name} is no longer available. Choose
              another below.
            </p>
          )}
          {r.status === "active" && others.length > 0 && (
            <div className="reuse-note">
              <p>
                Also planned on {listDays(others)}. Editing{" "}
                <strong>{r.workout.name}</strong> changes it on every day.
              </p>
              {r.format === "planned" && (
                <button
                  className="secondary small"
                  onClick={() => repo.duplicatePlanned(r.workout.id, day)}
                >
                  Use a separate copy on {name}
                </button>
              )}
            </div>
          )}
          {showList && (
            <>
              <p className="field-label">Choose a workout</p>
              {options.length === 0 ? (
                <p className="muted">No workouts yet. Create one below.</p>
              ) : (
                <ul className="pick-list">
                  {options.map((o) => {
                    const selected = o.id === assignedId;
                    return (
                      <li key={o.id}>
                        <button
                          className={`pick ${selected ? "selected" : ""}`}
                          aria-pressed={selected}
                          onClick={() =>
                            repo.setDay(day, {
                              status: "active",
                              workoutId: o.id,
                            })
                          }
                        >
                          <strong>{o.name}</strong>
                          <small>{o.detail}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button
                className="secondary wide-button"
                onClick={() => {
                  setChoosing(false);
                  onCreate(day);
                }}
              >
                ＋ Create workout for {name}
              </button>
            </>
          )}
          <div className="sheet-actions">
            {r.status === "active" && (
              <button
                className="secondary"
                onClick={() => {
                  setChoosing(false);
                  onView({ format: r.format, id: r.workout.id });
                }}
              >
                View workout
              </button>
            )}
            <button className="primary" onClick={close}>
              Done
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---- Planned workout review --------------------------------------------------

function StrengthLines({
  item,
  circuit,
}: {
  item: StrengthItem;
  circuit: boolean;
}) {
  const noted = [...item.warmup, ...item.working].filter((s) => s.notes);
  const working = item.working;
  const label = circuit
    ? working.length === 1
      ? "Round 1"
      : `Rounds 1–${working.length}`
    : `${working.length} working set${working.length === 1 ? "" : "s"}`;
  return (
    <dl className="set-lines">
      {item.warmup.length > 0 && (
        <div>
          <dt>Warmup{circuit ? " (before round 1)" : ""}</dt>
          <dd>{item.warmup.map(formatSet).join(", ")}</dd>
        </div>
      )}
      {working.length > 0 ? (
        <div>
          <dt>{label}</dt>
          <dd className={formatSetSequence(working) === NOT_SET ? "unset" : ""}>
            {formatSetSequence(working)}
          </dd>
        </div>
      ) : (
        item.warmup.length === 0 && (
          <div>
            <dt>Sets</dt>
            <dd className="unset">{NOT_SET}</dd>
          </div>
        )
      )}
      {noted.map((s) => (
        <div key={s.id}>
          <dt>Note</dt>
          <dd>{s.notes}</dd>
        </div>
      ))}
      {item.notes && (
        <div>
          <dt>Notes</dt>
          <dd>{item.notes}</dd>
        </div>
      )}
    </dl>
  );
}

export function BlockDetail({ block }: { block: PlanBlock }) {
  const timing = describeTiming(block);
  return (
    <>
      {timing.length > 0 && <p className="muted">{timing.join(" · ")}</p>}
      {block.items.length === 0 ? (
        <p className="muted unset">Nothing added yet.</p>
      ) : (
        <ol className="plan-items">
          {block.items.map((x) => (
            <li key={x.id}>
              <strong>
                {itemName(x)}
                {x.kind === "strength" && (
                  <small> · {x.exercise.equipment}</small>
                )}
                {x.trackTime && <small className="timed-pill"> · Timed</small>}
              </strong>
              {x.kind === "strength" ? (
                <StrengthLines item={x} circuit={block.kind === "circuit"} />
              ) : (
                <p
                  className={`target-line ${x.target.kind === "unset" ? "unset" : ""}`}
                >
                  {x.kind === "cardio"
                    ? formatCardioTarget(x.target)
                    : formatStretchTarget(x.target)}
                  {x.notes && <small> · {x.notes}</small>}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

export function PlanBlocks({
  workout,
  blocks,
  emptyMessage = "No blocks yet. Edit the workout to add some.",
}: {
  workout?: Pick<PlannedWorkout, "blocks">;
  blocks?: PlanBlock[];
  emptyMessage?: string;
}) {
  const list = blocks ?? workout?.blocks ?? [];
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  if (list.length === 0) return <p className="empty">{emptyMessage}</p>;
  return (
    <ol className="plan-blocks">
      {list.map((b) => {
        const open = !collapsed.has(b.id);
        return (
          <li key={b.id} className={`plan-block kind-${b.kind}`}>
            <button
              className="block-toggle"
              aria-expanded={open}
              onClick={() =>
                setCollapsed((s) => {
                  const next = new Set(s);
                  if (open) next.add(b.id);
                  else next.delete(b.id);
                  return next;
                })
              }
            >
              <span className="caret" aria-hidden="true">
                {open ? "▾" : "▸"}
              </span>
              <span className="block-toggle-text">
                <strong>{b.name}</strong>
                <small>{describeBlock(b)}</small>
              </span>
            </button>
            {open && (
              <div className="plan-block-body">
                <BlockDetail block={b} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function PlannedWorkoutView({
  workout,
  onBack,
  backLabel,
  onStart,
  onEdit,
  onDuplicated,
  onDeleted,
}: {
  workout: PlannedWorkout;
  onBack: () => void;
  backLabel: string;
  onStart: () => void;
  onEdit: () => void;
  onDuplicated: (id: string) => void;
  onDeleted: () => void;
}) {
  const [{ schedule, history }, repo] = useWorkout();
  const [deleting, setDeleting] = useState(false);
  const days = daysUsing(schedule, workout.id);
  const alerts = workoutCoachingAlerts(workout, history);
  return (
    <section className="plan-view" aria-label={`Review ${workout.name}`}>
      <div className="view-head">
        <button className="link-button" onClick={onBack}>
          ‹ {backLabel}
        </button>
        <span className="eyebrow">WORKOUT</span>
      </div>
      <h2 className="view-title">{workout.name}</h2>
      <p className="muted">
        {[
          workout.timed && "Timed challenge",
          workout.plannedMinutes !== null &&
            (workout.timed
              ? `Target ${workout.plannedMinutes} min`
              : `Planned ${workout.plannedMinutes} min (target)`),
          describePlannedWorkout(workout),
          `Updated ${formatDate(workout.updatedAt)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="muted plan-days">
        {days.length === 0
          ? "Not on the weekly plan."
          : `On the weekly plan: ${listDays(days)}.`}
        {days.length > 1 && " Edits apply to every day it's planned."}
      </p>
      <button className="primary wide-button" onClick={onStart}>
        Start workout
      </button>
      <div className="action-row">
        <button className="secondary" onClick={onEdit}>
          Edit
        </button>
        <button
          className="secondary"
          onClick={() => {
            const id = repo.duplicatePlanned(workout.id);
            if (id) onDuplicated(id);
          }}
        >
          Duplicate
        </button>
        <button
          className="secondary danger-text"
          onClick={() => setDeleting(true)}
        >
          Delete
        </button>
      </div>
      {alerts.length > 0 && (
        <div className="summary-insights plan-coaching" aria-label="Pace notes">
          <p className="eyebrow">PACE NOTES</p>
          <ul>
            {alerts.map((a) => (
              <li key={a.blockId} className={`tone-${a.tone}`}>
                {a.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <PlanBlocks workout={workout} />
      <Confirm
        open={deleting}
        title="Delete workout?"
        message={deleteMessage(workout.name, days)}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          repo.deletePlanned(workout.id);
          onDeleted();
        }}
      />
    </section>
  );
}
