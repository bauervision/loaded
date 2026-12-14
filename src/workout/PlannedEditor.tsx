import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Confirm, Stepper } from "./Controls";
import ExerciseLibrary from "./ExerciseLibrary";
import { newId } from "./ids";
import { currentPlannedNames, nameIndex } from "./names";
import { snapshot } from "./library";
import {
  BLOCK_LABELS,
  DISTANCE_UNITS,
  PLAN_LIMITS,
  WEEKDAY_NAMES,
  cloneBlock,
  daysUsing,
  describeBlock,
  formatCardioTarget,
  formatSetSequence,
  formatStretchTarget,
  itemName,
  linkNamedItem,
  listDays,
  move,
  newCardioItem,
  newPlanBlock,
  newStrengthItem,
  newStretchItem,
  setCircuitRounds,
  unsetSet,
  type BlockKind,
  type CardioItem,
  type CardioTarget,
  type DistanceUnit,
  type Load,
  type PlanBlock,
  type PlanItem,
  type PlannedWorkout,
  type RepTarget,
  type SetTarget,
  type StrengthItem,
  type StretchItem,
  type StretchTarget,
  type Weekday,
} from "./plan";
import type { Exercise } from "./types";
import { useWorkout } from "./useWorkout";

export type PlannedDraft = {
  workout: PlannedWorkout;
  /** updatedAt of the stored workout when editing began (conflict check). */
  baseUpdatedAt: number | null;
  /** Assign the saved workout to this day (create-and-assign). */
  assignTo?: Weekday;
};

type Validity = (key: string, ok: boolean) => void;

// ---- Small field components ----------------------------------------------

/** Number entry with its own text; invalid text is flagged, never saved. */
function NumField({
  label,
  value,
  onChange,
  onValidity,
  decimal,
  min = 0,
  max,
  placeholder = "—",
  visibleLabel,
  required,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  onValidity: Validity;
  decimal?: boolean;
  min?: number;
  max: number;
  placeholder?: string;
  visibleLabel?: string;
  /** Blank is invalid; 0 stands for "not entered yet" and shows blank. */
  required?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(
    value === null || (required && value === 0) ? "" : String(value),
  );
  const parse = (t: string): number | null | undefined => {
    const s = t.trim();
    if (!s) return required ? undefined : null;
    const re = decimal ? /^\d+(\.\d{1,2})?$|^\.\d{1,2}$/ : /^\d+$/;
    if (!re.test(s)) return undefined;
    const n = Number(s);
    return n >= min && n <= max ? n : undefined;
  };
  const invalid = parse(text) === undefined;
  useEffect(() => {
    onValidity(id, !invalid);
  }, [id, invalid, onValidity]);
  useEffect(() => () => onValidity(id, true), [id, onValidity]);
  return (
    <span className="num-field">
      {visibleLabel && (
        <label className="mini-label" htmlFor={id}>
          {visibleLabel}
        </label>
      )}
      <input
        id={id}
        className="num compact-num"
        inputMode={decimal ? "decimal" : "numeric"}
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const p = parse(e.target.value);
          if (p !== undefined) onChange(p);
        }}
      />
    </span>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <select
      className="select"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Move up / move down / remove: accessible reordering without dragging. */
function OrderButtons({
  label,
  index,
  count,
  onMove,
  onRemove,
  onDuplicate,
}: {
  label: string;
  index: number;
  count: number;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}) {
  return (
    <div className="order-buttons">
      <button
        className="icon-button"
        aria-label={`Move ${label} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        className="icon-button"
        aria-label={`Move ${label} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
      {onDuplicate && (
        <button
          className="icon-button"
          aria-label={`Duplicate ${label}`}
          onClick={onDuplicate}
        >
          ⧉
        </button>
      )}
      <button
        className="icon-button danger-text"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
      >
        ✕
      </button>
    </div>
  );
}

// ---- Sets -----------------------------------------------------------------

const LOAD_OPTIONS = [
  ["unset", "Weight not set"],
  ["weight", "Weight (lb)"],
  ["bodyweight", "Bodyweight"],
] as const;
const REP_OPTIONS = [
  ["unset", "Reps not set"],
  ["fixed", "Reps"],
  ["range", "Rep range"],
  ["amrap", "AMRAP"],
] as const;

function SetRow({
  label,
  set,
  onChange,
  onRemove,
  onValidity,
}: {
  label: string;
  set: SetTarget;
  onChange: (set: SetTarget) => void;
  onRemove?: () => void;
  onValidity: Validity;
}) {
  const setLoad = (kind: Load["kind"]) =>
    onChange({
      ...set,
      load: kind === "weight" ? { kind, lb: 0 } : { kind },
    });
  const setRepsKind = (kind: RepTarget["kind"]) => {
    const r: RepTarget =
      kind === "fixed"
        ? { kind, reps: 0 }
        : kind === "range"
          ? { kind, min: 0, max: 0 }
          : kind === "amrap"
            ? { kind, goal: null }
            : { kind };
    onChange({ ...set, reps: r });
  };
  const r = set.reps;
  const max = PLAN_LIMITS.reps;
  return (
    <li className="set-row">
      <div className="set-row-head">
        <span className="set-label">{label}</span>
        {onRemove && (
          <button
            className="icon-button"
            aria-label={`Remove ${label}`}
            onClick={onRemove}
          >
            ✕
          </button>
        )}
      </div>
      <div className="set-fields">
        <span className="field-pair">
          <Select
            label={`${label} weight`}
            value={set.load.kind}
            options={LOAD_OPTIONS}
            onChange={setLoad}
          />
          {set.load.kind === "weight" && (
            <NumField
              key={`${set.id}-lb`}
              label={`${label} pounds`}
              value={set.load.lb}
              required
              decimal
              min={0.01}
              max={100_000}
              placeholder="lb"
              onValidity={onValidity}
              onChange={(lb) =>
                onChange({ ...set, load: { kind: "weight", lb: lb ?? 0 } })
              }
            />
          )}
        </span>
        <span className="field-pair">
          <Select
            label={`${label} reps`}
            value={r.kind}
            options={REP_OPTIONS}
            onChange={setRepsKind}
          />
          {r.kind === "fixed" && (
            <NumField
              key={`${set.id}-reps`}
              label={`${label} rep count`}
              value={r.reps}
              required
              min={1}
              max={max}
              onValidity={onValidity}
              onChange={(reps) =>
                onChange({ ...set, reps: { kind: "fixed", reps: reps ?? 0 } })
              }
            />
          )}
          {r.kind === "range" && (
            <>
              <NumField
                key={`${set.id}-min`}
                label={`${label} minimum reps`}
                value={r.min}
                required
                min={1}
                max={max}
                onValidity={onValidity}
                onChange={(min) =>
                  onChange({ ...set, reps: { ...r, min: min ?? 0 } })
                }
              />
              <span aria-hidden="true">–</span>
              <NumField
                key={`${set.id}-max`}
                label={`${label} maximum reps`}
                value={r.max}
                required
                min={1}
                max={max}
                onValidity={onValidity}
                onChange={(m) =>
                  onChange({ ...set, reps: { ...r, max: m ?? 0 } })
                }
              />
            </>
          )}
          {r.kind === "amrap" && (
            <NumField
              key={`${set.id}-goal`}
              label={`${label} AMRAP goal (optional)`}
              value={r.goal}
              min={1}
              max={max}
              placeholder="goal"
              onValidity={onValidity}
              onChange={(goal) =>
                onChange({ ...set, reps: { kind: "amrap", goal } })
              }
            />
          )}
        </span>
      </div>
      {r.kind === "range" && r.min > r.max && (
        <span className="field-error">Minimum is above maximum</span>
      )}
      <input
        className="text-input note-input"
        aria-label={`${label} note`}
        placeholder="Note (optional)"
        maxLength={PLAN_LIMITS.notes}
        value={set.notes}
        onChange={(e) => onChange({ ...set, notes: e.target.value })}
      />
    </li>
  );
}

function StrengthEditor({
  item,
  circuit,
  onChange,
  onChangeExercise,
  onValidity,
}: {
  item: StrengthItem;
  circuit: boolean;
  onChange: (item: StrengthItem) => void;
  onChangeExercise: () => void;
  onValidity: Validity;
}) {
  const name = item.exercise.name;
  const setAt = (list: "warmup" | "working", i: number, s: SetTarget) =>
    onChange({ ...item, [list]: item[list].map((x, j) => (j === i ? s : x)) });
  const remove = (list: "warmup" | "working", i: number) =>
    onChange({ ...item, [list]: item[list].filter((_, j) => j !== i) });
  const add = (list: "warmup" | "working") =>
    onChange({ ...item, [list]: [...item[list], unsetSet(newId)] });
  return (
    <div className="item-body">
      <button className="exercise-select" onClick={onChangeExercise}>
        <span>{name}</span>
        <small>Change</small>
      </button>
      <p className="field-label">
        Warmup {circuit ? "· once, before round 1" : "· before working sets"}
      </p>
      {item.warmup.length > 0 && (
        <ol className="set-list">
          {item.warmup.map((s, i) => (
            <SetRow
              key={s.id}
              label={`${name} warmup ${i + 1}`}
              set={s}
              onValidity={onValidity}
              onChange={(next) => setAt("warmup", i, next)}
              onRemove={() => remove("warmup", i)}
            />
          ))}
        </ol>
      )}
      <button
        className="secondary small add-button"
        disabled={item.warmup.length >= PLAN_LIMITS.sets}
        onClick={() => add("warmup")}
      >
        ＋ Warmup set
      </button>
      <p className="field-label">
        {circuit ? "Working · one target per round" : "Working sets"}
      </p>
      {item.working.length > 0 && (
        <ol className="set-list">
          {item.working.map((s, i) => (
            <SetRow
              key={s.id}
              label={`${name} ${circuit ? "round" : "set"} ${i + 1}`}
              set={s}
              onValidity={onValidity}
              onChange={(next) => setAt("working", i, next)}
              onRemove={circuit ? undefined : () => remove("working", i)}
            />
          ))}
        </ol>
      )}
      {!circuit && (
        <button
          className="secondary small add-button"
          disabled={item.working.length >= PLAN_LIMITS.sets}
          onClick={() => add("working")}
        >
          ＋ Working set
        </button>
      )}
      <button
        type="button"
        className="timer-toggle-row"
        role="switch"
        aria-checked={Boolean(item.trackTime)}
        aria-label={`Add timer for ${name}`}
        onClick={() =>
          onChange({
            ...item,
            trackTime: item.trackTime ? undefined : true,
          })
        }
      >
        <span>
          <strong>Add timer</strong>
          <small>Track how long it takes to finish</small>
        </span>
        <span
          className={`switch ${item.trackTime ? "on" : ""}`}
          aria-hidden="true"
        >
          <span />
        </span>
      </button>
      <input
        className="text-input note-input"
        aria-label={`${name} notes`}
        placeholder="Exercise notes (optional)"
        maxLength={PLAN_LIMITS.notes}
        value={item.notes}
        onChange={(e) => onChange({ ...item, notes: e.target.value })}
      />
    </div>
  );
}

const CARDIO_OPTIONS = [
  ["unset", "Target not set"],
  ["reps", "Reps"],
  ["duration", "Duration"],
  ["distance", "Distance"],
] as const;
const STRETCH_OPTIONS = [
  ["unset", "Target not set"],
  ["hold", "Timed hold"],
  ["reps", "Reps"],
] as const;

function NamedItemEditor({
  item,
  index,
  onChange,
  onValidity,
  onChooseExercise,
}: {
  item: CardioItem | StretchItem;
  index: number;
  onChange: (item: CardioItem | StretchItem) => void;
  onValidity: Validity;
  onChooseExercise: () => void;
}) {
  const noun = item.kind === "cardio" ? "Activity" : "Movement";
  const label = item.name.trim() || `${noun} ${index + 1}`;
  const t = item.target;
  const setTarget = (target: CardioTarget | StretchTarget) =>
    onChange({ ...item, target } as CardioItem | StretchItem);
  const pickKind = (kind: string) => {
    if (kind === "unset") return setTarget({ kind: "unset" });
    if (kind === "reps") return setTarget({ kind: "reps", reps: 0 });
    if (kind === "duration") return setTarget({ kind: "duration", seconds: 0 });
    if (kind === "hold") return setTarget({ kind: "hold", seconds: 0 });
    setTarget({ kind: "distance", amount: 0, unit: "mi" });
  };
  return (
    <div className="item-body">
      {item.exercise ? (
        <button
          className="exercise-select"
          aria-label={`${item.name}: change exercise`}
          onClick={onChooseExercise}
        >
          <span>{item.name}</span>
          <small>Change</small>
        </button>
      ) : (
        // Saved before v0.6 as free text: kept as typed, never auto-matched.
        <div className="legacy-entry">
          <input
            className="text-input"
            aria-label={`${noun} ${index + 1} name`}
            maxLength={PLAN_LIMITS.name}
            value={item.name}
            onChange={(e) => onChange({ ...item, name: e.target.value })}
          />
          <p className="muted small-print">
            Typed entry, not linked to the exercise library.
          </p>
          <button
            className="secondary small"
            aria-label={`Choose ${label} from library`}
            onClick={onChooseExercise}
          >
            Choose from library
          </button>
        </div>
      )}
      <div className="set-fields">
        <span className="field-pair">
          <Select
            label={`${label} target`}
            value={t.kind}
            options={item.kind === "cardio" ? CARDIO_OPTIONS : STRETCH_OPTIONS}
            onChange={pickKind}
          />
          {t.kind === "reps" && (
            <NumField
              key={`${item.id}-reps`}
              label={`${label} reps`}
              value={t.reps}
              required
              min={1}
              max={PLAN_LIMITS.reps}
              placeholder="reps"
              onValidity={onValidity}
              onChange={(reps) => setTarget({ kind: "reps", reps: reps ?? 0 })}
            />
          )}
          {t.kind === "duration" && (
            <NumField
              key={`${item.id}-dur`}
              label={`${label} minutes`}
              value={Math.round(t.seconds / 60)}
              required
              min={1}
              max={PLAN_LIMITS.seconds / 60}
              placeholder="min"
              visibleLabel="min"
              onValidity={onValidity}
              onChange={(m) =>
                setTarget({ kind: "duration", seconds: (m ?? 0) * 60 })
              }
            />
          )}
          {t.kind === "hold" && (
            <NumField
              key={`${item.id}-hold`}
              label={`${label} hold seconds`}
              value={t.seconds}
              required
              min={1}
              max={PLAN_LIMITS.seconds}
              placeholder="sec"
              visibleLabel="sec"
              onValidity={onValidity}
              onChange={(s) => setTarget({ kind: "hold", seconds: s ?? 0 })}
            />
          )}
          {t.kind === "distance" && (
            <>
              <NumField
                key={`${item.id}-dist`}
                label={`${label} distance`}
                value={t.amount}
                required
                decimal
                min={0.01}
                max={PLAN_LIMITS.distance}
                onValidity={onValidity}
                onChange={(amount) => setTarget({ ...t, amount: amount ?? 0 })}
              />
              <Select<DistanceUnit>
                label={`${label} distance unit`}
                value={t.unit}
                options={DISTANCE_UNITS.map((u) => [u, u] as const)}
                onChange={(unit) => setTarget({ ...t, unit })}
              />
            </>
          )}
        </span>
      </div>
      <button
        type="button"
        className="timer-toggle-row"
        role="switch"
        aria-checked={Boolean(item.trackTime)}
        aria-label={`Add timer for ${label}`}
        onClick={() =>
          onChange({
            ...item,
            trackTime: item.trackTime ? undefined : true,
          } as CardioItem | StretchItem)
        }
      >
        <span>
          <strong>Add timer</strong>
          <small>Track how long it takes to finish</small>
        </span>
        <span
          className={`switch ${item.trackTime ? "on" : ""}`}
          aria-hidden="true"
        >
          <span />
        </span>
      </button>
      <input
        className="text-input note-input"
        aria-label={`${label} notes`}
        placeholder="Notes (optional)"
        maxLength={PLAN_LIMITS.notes}
        value={item.notes}
        onChange={(e) => onChange({ ...item, notes: e.target.value })}
      />
    </div>
  );
}

// ---- Blocks ---------------------------------------------------------------

function itemSummary(block: PlanBlock, i: number): string {
  const x = block.items[i];
  const base =
    x.kind === "strength"
      ? x.working.length
        ? formatSetSequence(x.working)
        : x.warmup.length
          ? "Warmup only"
          : "Target not set"
      : x.kind === "cardio"
        ? formatCardioTarget(x.target)
        : formatStretchTarget(x.target);
  return x.trackTime ? `${base} · Timed` : base;
}

function BlockEditor({
  block,
  index,
  count,
  expanded,
  onToggle,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
  onPickExercise,
  onValidity,
  openItems,
  toggleItem,
}: {
  block: PlanBlock;
  index: number;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (block: PlanBlock) => void;
  onMove: (delta: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onPickExercise: (itemIndex: number | null) => void;
  onValidity: Validity;
  /** Expanded item ids (shared with the editor so new items open). */
  openItems: Set<string>;
  toggleItem: (id: string, open?: boolean) => void;
}) {
  const label = block.name.trim() || `block ${index + 1}`;
  const nameId = useId();
  const items = block.items as PlanBlock["items"];
  const setItems = (next: PlanBlock["items"]) =>
    onChange({ ...block, items: next } as PlanBlock);
  const setItem = (i: number, x: PlanBlock["items"][number]) =>
    setItems(items.map((y, j) => (j === i ? x : y)) as PlanBlock["items"]);
  const timing = block.timing;
  const restLabel =
    block.kind === "exercises" ? "Rest between sets" : "Rest between exercises";
  return (
    <li className={`edit-block kind-${block.kind}`}>
      <div className="edit-block-head">
        <button
          className="block-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="caret" aria-hidden="true">
            {expanded ? "▾" : "▸"}
          </span>
          <span className="block-toggle-text">
            <strong>{block.name || BLOCK_LABELS[block.kind]}</strong>
            <small>{describeBlock(block)}</small>
          </span>
        </button>
        <OrderButtons
          label={label}
          index={index}
          count={count}
          onMove={onMove}
          onDuplicate={onDuplicate}
          onRemove={onRemove}
        />
      </div>
      {expanded && (
        <div className="edit-block-body">
          <label className="field-label" htmlFor={nameId}>
            Block name
          </label>
          <input
            id={nameId}
            className="text-input"
            value={block.name}
            maxLength={PLAN_LIMITS.name}
            onChange={(e) =>
              onChange({ ...block, name: e.target.value } as PlanBlock)
            }
          />
          {block.kind === "circuit" && (
            <Stepper
              label="Rounds"
              value={block.rounds}
              min={PLAN_LIMITS.rounds[0]}
              max={PLAN_LIMITS.rounds[1]}
              onChange={(n) => onChange(setCircuitRounds(block, n, newId))}
            />
          )}
          <p className="field-label">Planned timing · optional</p>
          <div className="timing-grid">
            <NumField
              label={`${label} block target minutes`}
              visibleLabel="Block target (min)"
              value={timing.minutes}
              min={1}
              max={PLAN_LIMITS.minutes}
              onValidity={onValidity}
              onChange={(minutes) =>
                onChange({
                  ...block,
                  timing: { ...timing, minutes },
                } as PlanBlock)
              }
            />
            <NumField
              label={`${label} ${restLabel.toLowerCase()} seconds`}
              visibleLabel={`${restLabel} (sec)`}
              value={timing.restSeconds}
              max={PLAN_LIMITS.seconds}
              onValidity={onValidity}
              onChange={(restSeconds) =>
                onChange({
                  ...block,
                  timing: { ...timing, restSeconds },
                } as PlanBlock)
              }
            />
            {block.kind === "circuit" && (
              <NumField
                label={`${label} rest between rounds seconds`}
                visibleLabel="Rest between rounds (sec)"
                value={timing.roundRestSeconds}
                max={PLAN_LIMITS.seconds}
                onValidity={onValidity}
                onChange={(roundRestSeconds) =>
                  onChange({
                    ...block,
                    timing: { ...timing, roundRestSeconds },
                  })
                }
              />
            )}
          </div>
          {items.length > 0 && (
            <ol className="edit-items">
              {items.map((x, i) => {
                const open = openItems.has(x.id);
                const name =
                  itemName(x).trim() ||
                  `${x.kind === "cardio" ? "Activity" : "Movement"} ${i + 1}`;
                return (
                  <li key={x.id} className="edit-item">
                    <div className="edit-item-head">
                      <button
                        className="block-toggle"
                        aria-expanded={open}
                        aria-label={`${name}: ${itemSummary(block, i)}. ${open ? "Collapse" : "Edit targets"}`}
                        onClick={() => toggleItem(x.id)}
                      >
                        <span className="caret" aria-hidden="true">
                          {open ? "▾" : "▸"}
                        </span>
                        <span className="block-toggle-text">
                          <strong>{name}</strong>
                          <small>{itemSummary(block, i)}</small>
                        </span>
                      </button>
                      <OrderButtons
                        label={name}
                        index={i}
                        count={items.length}
                        onMove={(d) =>
                          setItems(
                            move<PlanItem>(items, i, d) as PlanBlock["items"],
                          )
                        }
                        onRemove={() =>
                          setItems(
                            items.filter(
                              (_, j) => j !== i,
                            ) as PlanBlock["items"],
                          )
                        }
                      />
                    </div>
                    {open &&
                      (x.kind === "strength" ? (
                        <StrengthEditor
                          item={x}
                          circuit={block.kind === "circuit"}
                          onValidity={onValidity}
                          onChange={(next) => setItem(i, next)}
                          onChangeExercise={() => onPickExercise(i)}
                        />
                      ) : (
                        <NamedItemEditor
                          item={x}
                          index={i}
                          onValidity={onValidity}
                          onChange={(next) => setItem(i, next)}
                          onChooseExercise={() => onPickExercise(i)}
                        />
                      ))}
                  </li>
                );
              })}
            </ol>
          )}
          <button
            className="secondary wide-button"
            disabled={items.length >= PLAN_LIMITS.items}
            onClick={() => onPickExercise(null)}
          >
            ＋ Add{" "}
            {block.kind === "cardio"
              ? "activity"
              : block.kind === "stretch"
                ? "movement"
                : "exercise"}
          </button>
        </div>
      )}
    </li>
  );
}

// ---- Editor -----------------------------------------------------------------

const ADDABLE: BlockKind[] = ["circuit", "exercises", "cardio", "stretch"];

export default function PlannedEditor({
  draft,
  onChange,
  onCancel,
  onSaved,
}: {
  draft: PlannedDraft;
  onChange: (draft: PlannedDraft) => void;
  onCancel: () => void;
  onSaved: (workout: PlannedWorkout) => void;
}) {
  const [{ planned, schedule, exercises }, repo] = useWorkout();
  // Show current library names (a rename made in the picker appears at once).
  // Any edit carries them into the draft; saving refreshes them anyway.
  const names = useMemo(() => nameIndex(exercises), [exercises]);
  const w = useMemo(
    () => currentPlannedNames(draft.workout, names),
    [draft.workout, names],
  );
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(w.blocks.length === 1 ? [w.blocks[0].id] : []),
  );
  const [picking, setPicking] = useState<null | {
    block: number;
    item: number | null;
  }>(null);
  const [invalid, setInvalid] = useState<Record<string, true>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [failed, setFailed] = useState<PlannedWorkout | null>(null);
  const [confirm, setConfirm] = useState<null | {
    title: string;
    message: string;
  }>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const nameId = useId();
  const onValidity = useStableValidity(setInvalid);
  const days = w.id ? daysUsing(schedule, w.id) : [];
  // The picker starts on the category that suits the block; any can be shown.
  const pickingKind = picking ? w.blocks[picking.block]?.kind : undefined;
  const pickerCategory =
    pickingKind === "cardio"
      ? "Cardio"
      : pickingKind === "stretch"
        ? "Mobility"
        : "Strength";

  const setWorkout = (patch: Partial<PlannedWorkout>) =>
    onChange({ ...draft, workout: { ...w, ...patch } });
  const setBlocks = (blocks: PlanBlock[]) => setWorkout({ blocks });
  const setBlock = (i: number, b: PlanBlock) =>
    setBlocks(w.blocks.map((x, j) => (j === i ? b : x)));
  /** Toggle (or force) expansion of a block or item id. */
  const toggle = (id: string, open?: boolean) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const addBlock = (kind: BlockKind) => {
    const b = newPlanBlock(kind, newId);
    setExpanded((s) => new Set(s).add(b.id));
    setBlocks([...w.blocks, b]);
  };

  const pickExercise = (e: Exercise) => {
    if (!picking) return;
    const b = w.blocks[picking.block];
    setPicking(null);
    if (b.kind === "cardio" || b.kind === "stretch") {
      const items: (CardioItem | StretchItem)[] = b.items;
      if (picking.item === null) {
        const item =
          b.kind === "cardio"
            ? newCardioItem(snapshot(e), newId)
            : newStretchItem(snapshot(e), newId);
        toggle(item.id, true);
        setBlock(picking.block, { ...b, items: [...items, item] } as PlanBlock);
      } else {
        // Targets and notes stay; only the exercise (and its name) changes.
        const index = picking.item;
        setBlock(picking.block, {
          ...b,
          items: items.map((x, j) =>
            j === index ? linkNamedItem(x, snapshot(e)) : x,
          ),
        } as PlanBlock);
      }
      return;
    }
    if (picking.item === null) {
      // Circuits get one (unset) target per round; exercises start with none.
      const sets = b.kind === "circuit" ? b.rounds : 0;
      const item = newStrengthItem(snapshot(e), sets, newId);
      toggle(item.id, true);
      setBlock(picking.block, {
        ...b,
        items: [...b.items, item],
      } as PlanBlock);
    } else {
      const index = picking.item;
      setBlock(picking.block, {
        ...b,
        items: b.items.map((x, j) =>
          j === index ? { ...x, exercise: snapshot(e) } : x,
        ),
      } as PlanBlock);
    }
    setPicking(null);
  };

  const save = (confirmed = false) => {
    if (Object.keys(invalid).length) {
      setErrors(["Fix the highlighted numbers before saving"]);
      return;
    }
    if (!confirmed) {
      const stored = planned.find((p) => p.id === w.id);
      if (stored && stored.updatedAt !== draft.baseUpdatedAt)
        return setConfirm({
          title: "Workout changed elsewhere",
          message: `"${stored.name}" was modified after you started editing. Replace it with your version?`,
        });
    }
    setConfirm(null);
    const result = repo.savePlanned(w, draft.assignTo);
    if (!result.ok) return setErrors(result.errors);
    setErrors([]);
    if (result.saved === "failed") {
      // Keep editing the stored copy so a retry never creates a duplicate.
      onChange({
        ...draft,
        workout: result.workout,
        baseUpdatedAt: result.workout.updatedAt,
        assignTo: undefined,
      });
      setFailed(result.workout);
      return;
    }
    onSaved(result.workout);
  };

  const retry = () => {
    if (repo.retryUnsaved() === "ok" && failed) {
      setFailed(null);
      onSaved(failed);
    }
  };

  return (
    <section className="plan-editor" aria-label="Workout editor">
      <div className="view-head">
        <button className="link-button" onClick={onCancel}>
          ‹ Back
        </button>
        <span className="eyebrow">{w.id ? "EDIT WORKOUT" : "NEW WORKOUT"}</span>
      </div>
      {draft.assignTo && (
        <p className="muted">
          Will be planned for {WEEKDAY_NAMES[draft.assignTo]} when saved.
        </p>
      )}
      {days.length > 1 && (
        <p className="reuse-note" role="note">
          Planned on {listDays(days)}. Changes apply to every day. Use Duplicate
          on the workout page for a separate variation.
        </p>
      )}
      <label className="field-label" htmlFor={nameId}>
        Workout name
      </label>
      <input
        id={nameId}
        className="text-input"
        value={w.name}
        maxLength={PLAN_LIMITS.name}
        placeholder="e.g. Strength Training"
        onChange={(e) => setWorkout({ name: e.target.value })}
      />
      <button
        type="button"
        className="timer-toggle-row"
        role="switch"
        aria-checked={Boolean(w.timed)}
        onClick={() => setWorkout({ timed: w.timed ? undefined : true })}
      >
        <span>
          <strong>Timed workout</strong>
          <small>
            {w.timed
              ? "Speed goal — finishing faster beats your previous time"
              : "Standard pace — staying longer counts as more work"}
          </small>
        </span>
        <span className={`switch ${w.timed ? "on" : ""}`} aria-hidden="true">
          <span />
        </span>
      </button>
      <div className="timing-grid">
        <NumField
          label="Workout target minutes"
          visibleLabel={
            w.timed
              ? "Target time to beat (min) · optional"
              : "Workout target (min) · optional"
          }
          value={w.plannedMinutes}
          min={1}
          max={PLAN_LIMITS.minutes}
          onValidity={onValidity}
          onChange={(plannedMinutes) => setWorkout({ plannedMinutes })}
        />
      </div>
      <p className="muted small-print">
        Durations are planned targets, not cutoffs. Leave any target blank to
        fill it in later.
      </p>

      <p className="field-label">Blocks · in order</p>
      {w.blocks.length === 0 ? (
        <p className="muted">Add a block to start outlining this workout.</p>
      ) : (
        <ol className="edit-blocks">
          {w.blocks.map((b, i) => (
            <BlockEditor
              key={b.id}
              block={b}
              index={i}
              count={w.blocks.length}
              expanded={expanded.has(b.id)}
              onToggle={() => toggle(b.id)}
              onChange={(next) => setBlock(i, next)}
              onMove={(d) => setBlocks(move(w.blocks, i, d))}
              onDuplicate={() => {
                const copy = cloneBlock(b, newId);
                copy.name = `${b.name} (copy)`.slice(0, PLAN_LIMITS.name);
                const blocks = [...w.blocks];
                blocks.splice(i + 1, 0, copy);
                setBlocks(blocks);
              }}
              onRemove={() =>
                b.items.length
                  ? setRemoving(i)
                  : setBlocks(w.blocks.filter((_, j) => j !== i))
              }
              onPickExercise={(item) => setPicking({ block: i, item })}
              onValidity={onValidity}
              openItems={expanded}
              toggleItem={toggle}
            />
          ))}
        </ol>
      )}
      <div className="add-blocks" role="group" aria-label="Add a block">
        {ADDABLE.map((k) => (
          <button
            key={k}
            className="secondary"
            disabled={w.blocks.length >= PLAN_LIMITS.blocks}
            onClick={() => addBlock(k)}
          >
            ＋ {BLOCK_LABELS[k]}
          </button>
        ))}
      </div>

      <div className="editor-actions">
        {errors.length > 0 && (
          <ul className="form-errors" role="alert">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {failed ? (
          <>
            <p className="field-error" role="alert">
              Not saved to this device yet. Your edits are kept here.
            </p>
            <div className="action-row">
              <button className="primary" onClick={retry}>
                Retry save
              </button>
              <button className="secondary" onClick={onCancel}>
                Back
              </button>
            </div>
          </>
        ) : (
          <div className="action-row">
            <button className="primary" onClick={() => save()}>
              {w.id ? "Save changes" : "Save workout"}
            </button>
            <button className="secondary" onClick={onCancel}>
              Cancel
            </button>
          </div>
        )}
      </div>

      <ExerciseLibrary
        open={picking !== null}
        onClose={() => setPicking(null)}
        onPick={pickExercise}
        defaultCategory={pickerCategory}
      />
      <Confirm
        open={Boolean(confirm)}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel="Save"
        onCancel={() => setConfirm(null)}
        onConfirm={() => save(true)}
      />
      <Confirm
        open={removing !== null}
        title="Remove block?"
        message={
          removing !== null && w.blocks[removing]
            ? `"${w.blocks[removing].name}" and its ${w.blocks[removing].items.length} entries will be removed from this draft.`
            : ""
        }
        confirmLabel="Remove"
        danger
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null)
            setBlocks(w.blocks.filter((_, j) => j !== removing));
          setRemoving(null);
        }}
      />
    </section>
  );
}

/** Stable callback so field effects don't re-run on every render. */
function useStableValidity(
  setInvalid: (fn: (s: Record<string, true>) => Record<string, true>) => void,
): Validity {
  return useCallback<Validity>(
    (key, ok) =>
      setInvalid((s) => {
        if (ok === !s[key]) return s;
        const next = { ...s };
        if (ok) delete next[key];
        else next[key] = true;
        return next;
      }),
    [setInvalid],
  );
}
