import { useState } from "react";
import { Confirm } from "./Controls";
import { formatDate, formatWeight } from "./format";
import {
  daysUsing,
  deleteMessage,
  describePlannedWorkout,
  distinguishRows,
  type Weekday,
} from "./plan";

import { describeTemplate, sortTemplates } from "./templates";
import type { WorkoutTemplate } from "./types";
import { useWorkout, useWorkoutView } from "./useWorkout";

type Row = {
  format: "template" | "planned";
  id: string;
  name: string;
  detail: string;
  updatedAt: number;
};

export function TemplateList({
  onBack,
  onOpen,
  onStart,
  onEdit,
  onOpenPlanned,
  onEditPlanned,
}: {
  onBack: () => void;
  onOpen: (id: string) => void;
  onStart: (id: string) => void;
  onEdit: (id: string) => void;
  onOpenPlanned: (id: string) => void;
  onEditPlanned: (id: string) => void;
}) {
  const [{ templates, planned, schedule }, repo] = useWorkoutView();
  const [deleting, setDeleting] = useState<(Row & { days: Weekday[] }) | null>(
    null,
  );
  const listed: Row[] = [
    ...sortTemplates(templates).map((t) => ({
      format: "template" as const,
      id: t.id,
      name: t.name,
      detail: describeTemplate(t),
      updatedAt: t.updatedAt,
    })),
    ...planned.map((w) => ({
      format: "planned" as const,
      id: w.id,
      name: w.name,
      detail: `Planned · ${describePlannedWorkout(w)}`,
      updatedAt: w.updatedAt,
    })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
  const rows = distinguishRows(listed, schedule);
  return (
    <section aria-label="Saved workouts">
      <div className="view-head">
        <button className="link-button" onClick={onBack}>
          ‹ Back
        </button>
        <span className="eyebrow">SAVED WORKOUTS</span>
      </div>
      {rows.length === 0 ? (
        <p className="empty">
          No saved workouts yet. Design one to get started.
        </p>
      ) : (
        <ul className="row-list saved-list">
          {rows.map((t) => {
            const planned = t.format === "planned";
            return (
              <li key={t.id}>
                <button
                  className="row-main"
                  aria-label={`Open ${t.name}`}
                  onClick={() => (planned ? onOpenPlanned : onOpen)(t.id)}
                >
                  <strong>{t.name}</strong>
                  <small>
                    {t.detail} · {formatDate(t.updatedAt)}
                  </small>
                </button>
                <div className="saved-actions">
                  <button
                    className="secondary small"
                    aria-label={`Edit ${t.name}`}
                    onClick={() => (planned ? onEditPlanned : onEdit)(t.id)}
                  >
                    Edit
                  </button>
                  <button
                    className="secondary small danger-text"
                    aria-label={`Delete ${t.name}`}
                    onClick={() =>
                      setDeleting({ ...t, days: repo.daysUsing(t.id) })
                    }
                  >
                    Delete
                  </button>
                  {planned ? (
                    <button
                      className="secondary small"
                      aria-label={`View ${t.name}`}
                      onClick={() => onOpenPlanned(t.id)}
                    >
                      View
                    </button>
                  ) : (
                    <button
                      className="primary small"
                      aria-label={`Start ${t.name}`}
                      onClick={() => onStart(t.id)}
                    >
                      Start
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Confirm
        open={Boolean(deleting)}
        title="Delete workout?"
        message={deleting ? deleteMessage(deleting.name, deleting.days) : ""}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting?.format === "planned") repo.deletePlanned(deleting.id);
          else if (deleting) repo.deleteTemplate(deleting.id);
          setDeleting(null);
        }}
      />
    </section>
  );
}

export function TemplateReview({
  template,
  backLabel = "Saved",
  onBack,
  onStart,
  onEdit,
  onDeleted,
}: {
  template: WorkoutTemplate;
  backLabel?: string;
  onBack: () => void;
  onStart: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [{ schedule }, repo] = useWorkout();
  const [deleting, setDeleting] = useState(false);
  const days = daysUsing(schedule, template.id);
  const sets = template.type === "sets";
  return (
    <section aria-label={`Review ${template.name}`}>
      <div className="view-head">
        <button className="link-button" onClick={onBack}>
          ‹ {backLabel}
        </button>
        <span className="eyebrow">REVIEW</span>
      </div>
      <h2 className="view-title">{template.name}</h2>
      <p className="muted">
        {describeTemplate(template)} · Timer{" "}
        {template.timerEnabled ? "on" : "off"} · Updated{" "}
        {formatDate(template.updatedAt)}
      </p>
      <ol className="review-blocks">
        {template.blocks.map((b) => (
          <li key={b.id}>
            <strong>
              {sets ? b.exercises[0].exercise.name : b.name}
              <small>
                {" "}
                · {b.rounds} {sets ? "sets" : "rounds"}
              </small>
            </strong>
            <ul>
              {b.exercises.map((x, i) => (
                <li key={i}>
                  {!sets && <span>{x.exercise.name}</span>}
                  <span className="muted">
                    {x.targetReps} reps
                    {x.targetWeight !== null &&
                      ` · ${formatWeight(x.targetWeight)}`}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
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
            // The copy is newest, so it appears first in the saved list.
            repo.duplicateTemplate(template.id);
            onBack();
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
      <Confirm
        open={deleting}
        title="Delete workout?"
        message={deleteMessage(template.name, days)}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          repo.deleteTemplate(template.id);
          onDeleted();
        }}
      />
    </section>
  );
}
