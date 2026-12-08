import { useEffect, useRef, useState } from "react";
import { Confirm, Modal, RepsInput, WeightInput } from "./Controls";
import {
  currentOccurrence,
  currentRound,
  nextOccurrence,
  prefill,
  progress,
  roundKeyOf,
  type Performance,
} from "./engine";
import { formatWeight } from "./format";
import { elapsedMs, formatElapsed } from "./timer";
import type { Occurrence, WorkoutSession } from "./types";
import { useWorkout } from "./useWorkout";
import { parseReps, parseWeight } from "./validation";

/** Minimum gap between completion taps; engine ids guard duplicates too. */
const TAP_LOCK_MS = 400;

export default function ActiveWorkout({
  session,
  onFinished,
  onHome,
}: {
  session: WorkoutSession;
  onFinished: (id: string) => void;
  onHome: () => void;
}) {
  const [, repo] = useWorkout();
  const current = currentOccurrence(session);
  const [confirm, setConfirm] = useState<"skip" | "end" | null>(null);
  const [roundOpen, setRoundOpen] = useState(false);
  const [values, setValues] = useState({ reps: "", weight: "" });
  const lastTap = useRef(Number.NEGATIVE_INFINITY);
  const sets = session.type === "sets";

  // Prefill whenever the current occurrence changes.
  const currentId = current?.id;
  const [prefilledFor, setPrefilledFor] = useState<string | undefined>();
  if (current && prefilledFor !== currentId) {
    const p = prefill(repo.sessions(), current);
    setPrefilledFor(currentId);
    setValues({ reps: String(p.reps), weight: String(p.weight) });
  }

  if (!current) return null;
  const next = nextOccurrence(session);
  const { done, total } = progress(session);
  const block = session.blocks[current.blockIndex];
  const reps = parseReps(values.reps);
  const weight = parseWeight(values.weight);
  const valid = reps.ok && weight.ok;
  const remainingInBlock = session.occurrences.filter(
    (o) => o.blockId === current.blockId && o.status === "pending",
  ).length;

  const guard = () => {
    const now = performance.now();
    if (now - lastTap.current < TAP_LOCK_MS) return false;
    lastTap.current = now;
    return true;
  };
  const after = (result: WorkoutSession | null) => {
    if (result && result.status !== "active") onFinished(result.id);
  };
  const completeSet = () => {
    if (!reps.ok || !weight.ok || !guard()) return;
    after(
      repo.completeOccurrence(current.id, {
        reps: reps.value,
        weight: weight.value,
      }),
    );
  };

  return (
    <section className="active" aria-label="Active workout">
      <div className="active-head">
        <div className="active-name">
          <span className="live-badge">
            <span aria-hidden="true" />
            ACTIVE
          </span>
          <h2>{session.name}</h2>
        </div>
        <Timer session={session} />
      </div>

      <div className="progress" aria-label={`${done} of ${total} done`}>
        <div
          className="progress-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label="Workout progress"
        >
          <span style={{ width: `${(done / total) * 100}%` }} />
        </div>
        <p>
          {sets ? "Exercise" : "Superset"} {current.blockIndex + 1} of{" "}
          {session.blocks.length}
          <span>·</span>
          {sets ? "Set" : "Round"} {current.round} of {block.rounds}
        </p>
      </div>

      <div className="current" aria-live="polite">
        {!sets && <p className="eyebrow">{current.blockName.toUpperCase()}</p>}
        <h3 className="current-name">{current.exercise.name}</h3>
        <p className="muted">
          Target {current.targetReps} reps
          {current.targetWeight !== null &&
            ` · ${formatWeight(current.targetWeight)}`}
        </p>
      </div>

      <div className="log-grid">
        <RepsInput
          value={values.reps}
          target={current.targetReps}
          onChange={(r) => setValues((v) => ({ ...v, reps: r }))}
        />
        <WeightInput
          value={values.weight}
          onChange={(w) => setValues((v) => ({ ...v, weight: w }))}
        />
      </div>

      <button
        className="primary complete-button"
        disabled={!valid}
        onClick={completeSet}
      >
        {sets ? "Complete set" : "Set completed"}
      </button>

      <p className="up-next">
        <span className="eyebrow">UP NEXT</span>{" "}
        {next ? describeNext(current, next) : "Finish workout"}
      </p>

      <div className="action-row">
        {!sets && (
          <button className="secondary" onClick={() => setRoundOpen(true)}>
            Complete round
          </button>
        )}
        <button className="secondary" onClick={() => setConfirm("skip")}>
          {sets ? "Skip exercise" : "Skip superset"}
        </button>
      </div>
      <div className="active-foot">
        <button className="link-button" onClick={onHome}>
          ‹ Workout home
        </button>
        <button
          className="link-button danger-text"
          onClick={() => setConfirm("end")}
        >
          End workout
        </button>
      </div>

      {roundOpen && (
        <RoundSheet
          session={session}
          current={current}
          currentValues={values}
          onClose={() => setRoundOpen(false)}
          onConfirm={(key, entries) => {
            setRoundOpen(false);
            // Deliberate dialog action; the round key makes repeats a no-op.
            after(repo.completeRound(key, entries));
          }}
        />
      )}
      <Confirm
        open={confirm === "skip"}
        title={sets ? "Skip exercise?" : "Skip to next superset?"}
        message={`${remainingInBlock} remaining ${remainingInBlock === 1 ? "entry" : "entries"} in ${sets ? current.exercise.name : current.blockName} will be marked skipped. Recorded sets are kept.`}
        confirmLabel="Skip"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          after(repo.skipBlock(current.blockId));
        }}
      />
      <Confirm
        open={confirm === "end"}
        title="End workout early?"
        message="Recorded sets are saved to history. Remaining work is marked skipped."
        confirmLabel="End workout"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          after(repo.endWorkout());
        }}
      />
    </section>
  );
}

function describeNext(current: Occurrence, next: Occurrence) {
  const name = next.exercise.name;
  if (next.blockId !== current.blockId) return `${name} · ${next.blockName}`;
  if (next.round !== current.round) return `${name} · round ${next.round}`;
  return name;
}

function Timer({ session }: { session: WorkoutSession }) {
  const [, repo] = useWorkout();
  const [now, setNow] = useState(() => Date.now());
  const { timer } = session;
  const running = timer.runningSince !== null;
  useEffect(() => {
    if (!running || !timer.visible) return;
    // Ticks only re-render; elapsed time comes from stored timestamps.
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    const wake = () => setNow(Date.now());
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [running, timer.visible]);
  if (!timer.visible)
    return (
      <button
        className="icon-button timer-show"
        aria-label="Show timer"
        onClick={() => repo.setTimerVisible(true)}
      >
        ⏱
      </button>
    );
  const elapsed = formatElapsed(elapsedMs(timer, Math.max(now, Date.now())));
  return (
    <div className="timer" role="group" aria-label="Workout timer">
      <span
        className={running ? "timer-value" : "timer-value paused"}
        role="timer"
        aria-label={`Elapsed ${elapsed}${running ? "" : ", paused"}`}
      >
        {elapsed}
      </span>
      <button
        className="icon-button"
        aria-label={running ? "Pause timer" : "Resume timer"}
        onClick={running ? repo.pauseTimer : repo.resumeTimer}
      >
        {running ? "❚❚" : "▶"}
      </button>
      <button
        className="icon-button"
        aria-label="Hide timer"
        onClick={() => repo.setTimerVisible(false)}
      >
        Hide
      </button>
    </div>
  );
}

type Row = { reps: string; weight: string };

function RoundSheet({
  session,
  current,
  currentValues,
  onClose,
  onConfirm,
}: {
  session: WorkoutSession;
  current: Occurrence;
  currentValues: Row;
  onClose: () => void;
  onConfirm: (key: string, entries: Record<string, Performance>) => void;
}) {
  const [, repo] = useWorkout();
  const round = currentRound(session);
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      round
        .filter((o) => o.status === "pending")
        .map((o) => {
          if (o.id === current.id) return [o.id, currentValues];
          const p = prefill(repo.sessions(), o);
          return [o.id, { reps: String(p.reps), weight: String(p.weight) }];
        }),
    ),
  );
  const parsed = Object.entries(rows).map(([id, r]) => {
    const reps = parseReps(r.reps);
    const weight = parseWeight(r.weight);
    return { id, reps, weight };
  });
  const valid = parsed.every((p) => p.reps.ok && p.weight.ok);
  const confirm = () => {
    const entries: Record<string, Performance> = {};
    for (const p of parsed)
      if (p.reps.ok && p.weight.ok)
        entries[p.id] = { reps: p.reps.value, weight: p.weight.value };
    onConfirm(roundKeyOf(current), entries);
  };
  return (
    <Modal
      open
      title={`${current.blockName} · Round ${current.round}`}
      onClose={onClose}
      wide
    >
      <ul className="round-rows">
        {round.map((o) => (
          <li key={o.id} className={o.status}>
            <span className="round-name">
              {o.exercise.name}
              <small>
                {o.status === "completed"
                  ? `Done · ${o.actualReps} reps · ${formatWeight(o.actualWeight)}`
                  : `Target ${o.targetReps}`}
              </small>
            </span>
            {o.status === "pending" && (
              <span className="round-inputs">
                <RowInput
                  label={`${o.exercise.name} reps`}
                  suffix="reps"
                  value={rows[o.id].reps}
                  invalid={!parseReps(rows[o.id].reps).ok}
                  onChange={(reps) =>
                    setRows((r) => ({ ...r, [o.id]: { ...r[o.id], reps } }))
                  }
                />
                <RowInput
                  label={`${o.exercise.name} weight in pounds`}
                  suffix="lb"
                  decimal
                  value={rows[o.id].weight}
                  invalid={!parseWeight(rows[o.id].weight).ok}
                  onChange={(weight) =>
                    setRows((r) => ({ ...r, [o.id]: { ...r[o.id], weight } }))
                  }
                />
              </span>
            )}
            {o.status === "completed" && (
              <span className="done-mark" aria-label="Completed">
                ✓
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="sheet-actions">
        <button className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={!valid} onClick={confirm}>
          Complete round
        </button>
      </div>
    </Modal>
  );
}

function RowInput({
  label,
  suffix,
  value,
  invalid,
  decimal,
  onChange,
}: {
  label: string;
  suffix: string;
  value: string;
  invalid: boolean;
  decimal?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="row-input">
      <input
        className="num"
        aria-label={label}
        inputMode={decimal ? "decimal" : "numeric"}
        autoComplete="off"
        value={value}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      />
      <small aria-hidden="true">{suffix}</small>
    </label>
  );
}
