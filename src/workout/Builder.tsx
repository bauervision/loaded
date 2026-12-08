import { useState } from "react";
import { Confirm, Stepper } from "./Controls";
import ExerciseLibrary from "./ExerciseLibrary";
import { currentName, nameIndex } from "./names";
import { snapshot } from "./library";
import {
  changeType,
  LIMITS,
  setBlockCount,
  setExerciseCount,
  type TemplateDraft,
} from "./templates";
import type { Block, BlockExercise, WorkoutTemplate } from "./types";
import { useWorkout } from "./useWorkout";
import { parseWeight } from "./validation";

export default function Builder({
  draft,
  onChange,
  onCancel,
  onSaved,
}: {
  draft: TemplateDraft;
  onChange: (draft: TemplateDraft) => void;
  onCancel: () => void;
  onSaved: (template: WorkoutTemplate) => void;
}) {
  const [{ exercises, templates }, repo] = useWorkout();
  const [index, setIndex] = useState(0);
  const [picking, setPicking] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<null | {
    title: string;
    message: string;
    mode: "update" | "new";
  }>(null);
  const limits = LIMITS[draft.type];
  const at = Math.min(index, draft.blocks.length - 1);
  const block = draft.blocks[at];
  const superset = draft.type === "superset";
  const libraryIds = new Set(exercises.map((e) => e.id));
  // Show current library names; the draft keeps ids and is refreshed on save.
  const names = nameIndex(exercises);

  const setBlock = (next: Block) =>
    onChange({
      ...draft,
      blocks: draft.blocks.map((b, i) => (i === at ? next : b)),
    });
  const setExercise = (i: number, patch: Partial<BlockExercise>) =>
    setBlock({
      ...block,
      exercises: block.exercises.map((x, j) =>
        j === i ? { ...x, ...patch } : x,
      ),
    });

  const save = (mode: "update" | "new", confirmed = false) => {
    if (!confirmed) {
      const stored = templates.find((t) => t.id === draft.id);
      if (
        mode === "update" &&
        stored &&
        stored.updatedAt !== draft.baseUpdatedAt
      )
        return setConfirm({
          mode,
          title: "Workout changed elsewhere",
          message: `"${stored.name}" was modified after you started editing. Replace it with your version?`,
        });
      const clash = templates.find(
        (t) =>
          t.name.toLowerCase() === draft.name.trim().toLowerCase() &&
          (mode === "new" || t.id !== draft.id),
      );
      if (clash)
        return setConfirm({
          mode,
          title: "Name already used",
          message: `A workout named "${clash.name}" exists. Save this as a separate workout? The existing one is not changed.`,
        });
    }
    setConfirm(null);
    const result = repo.saveTemplate(draft, mode);
    if ("errors" in result) setErrors(result.errors);
    else onSaved(result.template);
  };

  return (
    <section className="builder" aria-label="Workout builder">
      <div className="view-head">
        <button className="link-button" onClick={onCancel}>
          ‹ Back
        </button>
        <span className="eyebrow">
          {draft.id ? "EDIT WORKOUT" : "NEW WORKOUT"}
        </span>
      </div>

      <label className="field-label" htmlFor="workout-name">
        Workout name
      </label>
      <input
        id="workout-name"
        className="text-input"
        value={draft.name}
        maxLength={60}
        placeholder="e.g. Push Day"
        onChange={(e) => onChange({ ...draft, name: e.target.value })}
      />

      <div className="segment" aria-label="Workout type">
        {(["superset", "sets"] as const).map((type) => (
          <button
            key={type}
            aria-pressed={draft.type === type}
            className={draft.type === type ? "selected" : ""}
            onClick={() => onChange(changeType(draft, type, exercises))}
          >
            {type === "superset" ? "Supersets" : "Sets"}
          </button>
        ))}
      </div>

      <div className="builder-row">
        <Stepper
          label={superset ? "Supersets" : "Exercises"}
          value={draft.blocks.length}
          min={limits.blocks[0]}
          max={limits.blocks[1]}
          onChange={(n) => onChange(setBlockCount(draft, n, exercises))}
        />
        <button
          className="timer-pref"
          role="switch"
          aria-checked={draft.timerEnabled}
          onClick={() =>
            onChange({ ...draft, timerEnabled: !draft.timerEnabled })
          }
        >
          <span className="field-label">Timer</span>
          <span
            className={`switch ${draft.timerEnabled ? "on" : ""}`}
            aria-hidden="true"
          >
            <span />
          </span>
        </button>
      </div>

      {draft.blocks.length > 1 && (
        <div className="block-chips" role="group" aria-label="Blocks">
          {draft.blocks.map((b, i) => (
            <button
              key={b.id}
              aria-label={`Edit ${b.name || `block ${i + 1}`}`}
              aria-current={i === at ? "step" : undefined}
              className={i === at ? "selected" : ""}
              onClick={() => setIndex(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}

      <div
        className="block-editor"
        aria-label={`Block ${at + 1} of ${draft.blocks.length}`}
      >
        <div className="block-title">
          <span className="eyebrow">
            {superset ? "SUPERSET" : "EXERCISE"} {at + 1} OF{" "}
            {draft.blocks.length}
          </span>
        </div>
        {superset && (
          <>
            <label className="field-label" htmlFor="block-name">
              Superset name
            </label>
            <input
              id="block-name"
              className="text-input"
              value={block.name}
              maxLength={40}
              onChange={(e) => setBlock({ ...block, name: e.target.value })}
            />
          </>
        )}
        <div className="builder-row">
          <Stepper
            label={superset ? "Rounds" : "Sets"}
            value={block.rounds}
            min={limits.rounds[0]}
            max={limits.rounds[1]}
            onChange={(rounds) => setBlock({ ...block, rounds })}
          />
          {superset && (
            <Stepper
              label="Exercises"
              value={block.exercises.length}
              min={limits.exercises[0]}
              max={limits.exercises[1]}
              onChange={(n) => setBlock(setExerciseCount(block, n, exercises))}
            />
          )}
        </div>
        <ol className="block-exercises">
          {block.exercises.map((x, i) => {
            const weight =
              x.targetWeight === null ? "" : String(x.targetWeight);
            return (
              <li key={`${block.id}-${i}`}>
                <button
                  className="exercise-select"
                  aria-label={`Exercise ${i + 1}: ${currentName(x.exercise, names) || "choose"}`}
                  onClick={() => setPicking(i)}
                >
                  <span>
                    {currentName(x.exercise, names) || "Choose exercise"}
                  </span>
                  <small>
                    {x.exercise.id && !libraryIds.has(x.exercise.id)
                      ? "Not in library"
                      : "Change"}
                  </small>
                </button>
                <div className="target-row">
                  <Stepper
                    label="Target reps"
                    value={x.targetReps}
                    min={LIMITS.reps[0]}
                    max={LIMITS.reps[1]}
                    onChange={(targetReps) => setExercise(i, { targetReps })}
                  />
                  <div className="log-field">
                    <label className="field-label" htmlFor={`tw-${at}-${i}`}>
                      Target lb
                    </label>
                    <TargetWeight
                      id={`tw-${at}-${i}`}
                      initial={weight}
                      onValue={(targetWeight) =>
                        setExercise(i, { targetWeight })
                      }
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        {draft.blocks.length > 1 && (
          <div className="pager">
            <button
              className="secondary"
              disabled={at === 0}
              onClick={() => setIndex(at - 1)}
            >
              ‹ Previous
            </button>
            <button
              className="secondary"
              disabled={at === draft.blocks.length - 1}
              onClick={() => setIndex(at + 1)}
            >
              Next ›
            </button>
          </div>
        )}
      </div>

      {errors.length > 0 && (
        <ul className="form-errors" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="builder-actions">
        <button
          className="primary"
          onClick={() => save(draft.id ? "update" : "new")}
        >
          {draft.id ? "Save changes" : "Save workout"}
        </button>
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
        {draft.id && (
          <button className="secondary" onClick={() => save("new")}>
            Save as new
          </button>
        )}
      </div>

      <ExerciseLibrary
        open={picking !== null}
        onClose={() => setPicking(null)}
        defaultCategory="Strength"
        onPick={(e) =>
          picking !== null && setExercise(picking, { exercise: snapshot(e) })
        }
      />
      <Confirm
        open={Boolean(confirm)}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel="Save"
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && save(confirm.mode, true)}
      />
    </section>
  );
}

/** Optional target: blank means none. Invalid text is shown, not saved. */
function TargetWeight({
  id,
  initial,
  onValue,
}: {
  id: string;
  initial: string;
  onValue: (value: number | null) => void;
}) {
  const [text, setText] = useState(initial);
  const parsed = parseWeight(text);
  const invalid = text.trim() !== "" && !parsed.ok;
  return (
    <>
      <input
        id={id}
        className="num"
        inputMode="decimal"
        placeholder="—"
        autoComplete="off"
        value={text}
        aria-invalid={invalid}
        onChange={(e) => {
          const value = e.target.value;
          setText(value);
          if (!value.trim()) onValue(null);
          else {
            const p = parseWeight(value);
            if (p.ok) onValue(p.value);
          }
        }}
      />
      {invalid && <span className="field-error">Invalid weight</span>}
    </>
  );
}
