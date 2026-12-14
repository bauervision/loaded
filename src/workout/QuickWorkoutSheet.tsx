import { useEffect, useState } from "react";
import { Modal, Stepper } from "./Controls";
import { newId } from "./ids";
import { itemName, type PlannedWorkout } from "./plan";
import {
  DEFAULT_QUICK_CIRCUITS,
  QUICK_MAX_CIRCUITS,
  QUICK_MAX_EXERCISES,
  QUICK_MIN_CIRCUITS,
  QUICK_MIN_EXERCISES,
  adjustQuickCircuitSize,
  defaultCircuitSizes,
  formatQuickWorkoutName,
  generateQuickWorkout,
  resizeQuickWorkout,
  shuffleUnlockedQuickCircuits,
} from "./quickWorkout";
import { EXERCISE_CATEGORIES, type ExerciseCategory } from "./types";
import { useWorkout } from "./useWorkout";

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="11"
        width="16"
        height="10"
        rx="2.5"
        fill={locked ? "currentColor" : "none"}
        fillOpacity={locked ? "0.24" : undefined}
      />
      {locked ? (
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      ) : (
        <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
      )}
    </svg>
  );
}

export default function QuickWorkoutSheet({
  open,
  onClose,
  onStart,
}: {
  open: boolean;
  onClose: () => void;
  onStart: (workout: PlannedWorkout) => void;
}) {
  const [{ exercises }] = useWorkout();
  const [category, setCategory] = useState<ExerciseCategory>("Strength");
  const [workout, setWorkout] = useState<PlannedWorkout | null>(null);
  const [lockedIds, setLockedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [trackTimers, setTrackTimers] = useState(false);
  const [timedWorkout, setTimedWorkout] = useState(false);

  // Generate a fresh workout each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setLockedIds(new Set());
    setTrackTimers(false);
    setTimedWorkout(false);
    setWorkout(
      generateQuickWorkout({
        category,
        circuitSizes: defaultCircuitSizes(DEFAULT_QUICK_CIRCUITS[category]),
        exercises,
        now: Date.now(),
        id: newId,
      }),
    );
    // Intentionally reset on open; category/count changes update via handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const circuitCount =
    workout?.blocks.length ?? DEFAULT_QUICK_CIRCUITS[category];
  const lockedCount = workout
    ? workout.blocks.filter((b) => lockedIds.has(b.id)).length
    : 0;
  const allLocked =
    !!workout &&
    workout.blocks.length > 0 &&
    lockedCount === workout.blocks.length;

  const pickCategory = (next: ExerciseCategory) => {
    setCategory(next);
    setLockedIds(new Set());
    setWorkout(
      generateQuickWorkout({
        category: next,
        circuitSizes: defaultCircuitSizes(DEFAULT_QUICK_CIRCUITS[next]),
        exercises,
        now: Date.now(),
        id: newId,
      }),
    );
  };

  const changeCircuitCount = (nextCount: number) => {
    const next = workout
      ? resizeQuickWorkout(workout, nextCount, category, exercises, newId)
      : generateQuickWorkout({
          category,
          circuitSizes: defaultCircuitSizes(nextCount),
          exercises,
          now: Date.now(),
          id: newId,
        });
    setWorkout(next);
    if (next) {
      const valid = new Set(next.blocks.map((b) => b.id));
      setLockedIds((prev) => {
        const pruned = new Set([...prev].filter((id) => valid.has(id)));
        return pruned.size === prev.size ? prev : pruned;
      });
    } else {
      setLockedIds(new Set());
    }
  };

  const changeCircuitSize = (circuitIndex: number, nextSize: number) => {
    setWorkout((prev) =>
      prev
        ? adjustQuickCircuitSize(
            prev,
            circuitIndex,
            nextSize,
            category,
            exercises,
            newId,
          )
        : prev,
    );
  };

  const toggleLock = (blockId: string) => {
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(blockId)) next.delete(blockId);
      else next.add(blockId);
      return next;
    });
  };

  const shuffleUnlocked = () => {
    setWorkout((prev) =>
      prev
        ? shuffleUnlockedQuickCircuits(
            prev,
            lockedIds,
            category,
            exercises,
            newId,
          )
        : generateQuickWorkout({
            category,
            circuitSizes: defaultCircuitSizes(DEFAULT_QUICK_CIRCUITS[category]),
            exercises,
            now: Date.now(),
            id: newId,
          }),
    );
  };

  const title = formatQuickWorkoutName(category, circuitCount);
  const previewEyebrow = allLocked
    ? "CIRCUITS · ALL LOCKED"
    : lockedCount > 0
      ? `CIRCUITS · ${lockedCount} LOCKED`
      : "GENERATED CIRCUITS";

  return (
    <Modal open={open} title="Quick workout" onClose={onClose} wide>
      <p className="sheet-text quick-intro">
        Generate circuits and move through them on your own time. Lock any
        circuit you want to keep before shuffling.
      </p>

      <p className="field-label">Workout type</p>
      <div
        className="segment quick-types"
        role="group"
        aria-label="Workout type"
      >
        {EXERCISE_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={category === c}
            className={category === c ? "selected" : ""}
            onClick={() => pickCategory(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="quick-rounds-row">
        <Stepper
          label="Circuits"
          value={circuitCount}
          min={QUICK_MIN_CIRCUITS}
          max={QUICK_MAX_CIRCUITS}
          onChange={changeCircuitCount}
        />
        <div className="quick-chips" role="group" aria-label="Circuit presets">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={circuitCount === n}
              className={circuitCount === n ? "selected" : ""}
              onClick={() => changeCircuitCount(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="timer-toggle-row quick-timer-toggle"
        role="switch"
        aria-checked={timedWorkout}
        onClick={() => setTimedWorkout((t) => !t)}
      >
        <span>
          <strong>Timed workout</strong>
          <small>
            {timedWorkout
              ? "Speed goal — aim to finish faster than last time"
              : "Standard pace — staying longer is better"}
          </small>
        </span>
        <span
          className={`switch ${timedWorkout ? "on" : ""}`}
          aria-hidden="true"
        >
          <span />
        </span>
      </button>

      <button
        type="button"
        className="timer-toggle-row quick-timer-toggle"
        role="switch"
        aria-checked={trackTimers}
        onClick={() => setTrackTimers((t) => !t)}
      >
        <span>
          <strong>Add exercise timers</strong>
          <small>Track completion time per exercise</small>
        </span>
        <span
          className={`switch ${trackTimers ? "on" : ""}`}
          aria-hidden="true"
        >
          <span />
        </span>
      </button>

      <div className="quick-preview" aria-live="polite">
        <div className="quick-preview-head">
          <div>
            <p className="eyebrow">{previewEyebrow}</p>
            <h3>{title}</h3>
          </div>
          <button
            type="button"
            className="secondary small"
            aria-label="Shuffle exercises"
            title={
              allLocked
                ? "Unlock a circuit to shuffle"
                : lockedCount > 0
                  ? "Shuffle unlocked circuits"
                  : "Shuffle exercises"
            }
            disabled={!workout || allLocked}
            onClick={shuffleUnlocked}
          >
            ↻ Shuffle
          </button>
        </div>

        {workout && workout.blocks.length > 0 ? (
          <ol className="quick-circuit-list">
            {workout.blocks.map((block, idx) => {
              const count = block.items.length;
              const locked = lockedIds.has(block.id);
              return (
                <li
                  key={block.id}
                  className={`quick-circuit-card${locked ? " locked" : ""}`}
                >
                  <div className="quick-circuit-head">
                    <strong>{block.name}</strong>
                    <div className="quick-circuit-controls">
                      <button
                        type="button"
                        className={`quick-lock-btn${locked ? " locked" : ""}`}
                        aria-pressed={locked}
                        aria-label={
                          locked ? `Unlock ${block.name}` : `Lock ${block.name}`
                        }
                        title={
                          locked ? `Unlock ${block.name}` : `Lock ${block.name}`
                        }
                        onClick={() => toggleLock(block.id)}
                      >
                        <LockIcon locked={locked} />
                      </button>
                      <div
                        className={`mini-stepper${locked ? " locked" : ""}`}
                        role="group"
                        aria-label={`${block.name} exercises`}
                      >
                        <button
                          type="button"
                          aria-label={`Fewer exercises in ${block.name}`}
                          disabled={locked || count <= QUICK_MIN_EXERCISES}
                          onClick={() => changeCircuitSize(idx, count - 1)}
                        >
                          −
                        </button>
                        <output>{count}</output>
                        <button
                          type="button"
                          aria-label={`More exercises in ${block.name}`}
                          disabled={locked || count >= QUICK_MAX_EXERCISES}
                          onClick={() => changeCircuitSize(idx, count + 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                  <ol className="quick-items">
                    {block.items.map((item) => (
                      <li key={item.id}>
                        <span>{itemName(item)}</span>
                        {item.kind === "strength" && (
                          <small>{item.exercise.equipment}</small>
                        )}
                      </li>
                    ))}
                  </ol>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="muted">
            No {category.toLowerCase()} exercises in your library yet. Add some
            in the Exercise library to generate a {category.toLowerCase()}{" "}
            workout.
          </p>
        )}
      </div>

      <div className="sheet-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!workout}
          onClick={() => {
            if (!workout) return;
            const ready: PlannedWorkout = {
              ...workout,
              ...(timedWorkout ? { timed: true } : {}),
              blocks: trackTimers
                ? workout.blocks.map(
                    (b) =>
                      ({
                        ...b,
                        items: b.items.map((x) => ({ ...x, trackTime: true })),
                      }) as typeof b,
                  )
                : workout.blocks,
            };
            onStart(ready);
          }}
        >
          Start workout
        </button>
      </div>
    </Modal>
  );
}
