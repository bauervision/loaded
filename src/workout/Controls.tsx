import { useEffect, useId, useRef, type ReactNode } from "react";
import { MAX_REPS, parseReps, parseWeight } from "./validation";

/** Native modal dialog: focus trapping, Escape and backdrop come for free. */
export function Modal({
  open,
  title,
  onClose,
  children,
  wide,
  className,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={["sheet", wide && "wide", className].filter(Boolean).join(" ")}
      aria-labelledby={titleId}
      // React re-propagates `close` from nested dialogs; handle only our own.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            <button
              className="icon-button"
              aria-label="Close"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}

export function Confirm({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <p className="sheet-text">{message}</p>
      <div className="sheet-actions">
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button className={danger ? "danger" : "primary"} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="stepper-row">
        <button
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <output aria-live="polite">{value}</output>
        <button
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

/** Whole-number reps: slider for speed, text field for precision. */
export function RepsInput({
  value,
  onChange,
  target,
  label = "Reps",
}: {
  value: string;
  onChange: (value: string) => void;
  target: number;
  label?: string;
}) {
  const id = useId();
  const parsed = parseReps(value);
  const current = parsed.ok ? parsed.value : 0;
  const max = Math.min(MAX_REPS, Math.max(30, target * 2, current));
  return (
    <div className="log-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="log-row">
        <input
          type="range"
          min={0}
          max={max}
          step={1}
          value={current}
          aria-label={`${label} slider`}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          id={id}
          className="num"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          aria-invalid={!parsed.ok}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {!parsed.ok && <span className="field-error">{parsed.error}</span>}
    </div>
  );
}

/** Pounds as entered; ±5 stepper plus direct entry. */
export function WeightInput({
  value,
  onChange,
  label = "Weight (lb)",
  compact,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  compact?: boolean;
}) {
  const id = useId();
  const parsed = parseWeight(value);
  const step = (delta: number) => {
    const base = parsed.ok ? parsed.value : 0;
    onChange(String(Math.max(0, Math.round((base + delta) * 100) / 100)));
  };
  return (
    <div className="log-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="log-row weight-row">
        {!compact && (
          <button
            aria-label="Decrease weight by 5 pounds"
            disabled={parsed.ok && parsed.value <= 0}
            onClick={() => step(-5)}
          >
            −5
          </button>
        )}
        <input
          id={id}
          className="num"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={!parsed.ok}
          onChange={(e) => onChange(e.target.value)}
        />
        {!compact && (
          <button
            aria-label="Increase weight by 5 pounds"
            onClick={() => step(5)}
          >
            +5
          </button>
        )}
      </div>
      {!parsed.ok && <span className="field-error">{parsed.error}</span>}
    </div>
  );
}
