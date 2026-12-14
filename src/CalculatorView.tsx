import { useEffect, useReducer, useState } from "react";
import {
  browserStorage,
  PLATES,
  readPreferences,
  savePreferences,
  totalWeight,
} from "./calculator";
import PlateButton from "./PlateButton";
import Barbell from "./Barbell";
import { initialWorkout, workoutReducer } from "./workoutState";
/** The approved v0.3 calculator, unchanged apart from the shared header. */
export default function CalculatorView() {
  const [{ counts, preferences, motion }, dispatch] = useReducer(
    workoutReducer,
    undefined,
    () => initialWorkout(readPreferences(browserStorage())),
  );
  const [removing, setRemoving] = useState(false);
  useEffect(
    () => savePreferences(browserStorage(), preferences),
    [preferences],
  );
  const plateCount = PLATES.reduce((sum, plate) => sum + counts[plate], 0);
  return (
    <div className={removing ? "calculator removing" : "calculator"}>
      <div className="calc-hero">
        <section className="total-section" aria-label="Total loaded weight">
          <p className="eyebrow">TOTAL WEIGHT</p>
          <div
            className="total"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {totalWeight(counts, preferences.barEnabled)}
            <span>lb</span>
          </div>
          <p className="summary">
            {preferences.barEnabled ? "45 lb bar" : "No bar"}
            <span>·</span>
            {plateCount} physical {plateCount === 1 ? "plate" : "plates"}
          </p>
        </section>
        <Barbell
          counts={counts}
          mode={preferences.plateMode}
          barEnabled={preferences.barEnabled}
          motion={motion}
        />
        <button
          className="bar-control"
          role="switch"
          aria-checked={preferences.barEnabled}
          onClick={() => dispatch({ type: "bar" })}
        >
          <span>
            <strong>45 lb bar</strong>
            <small>Include bar weight</small>
          </span>
          <span
            className={`switch ${preferences.barEnabled ? "on" : ""}`}
            aria-hidden="true"
          >
            <span />
          </span>
        </button>
        <div className="segment" aria-label="Plate quantity">
          {(["pairs", "singles"] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={preferences.plateMode === mode}
              className={preferences.plateMode === mode ? "selected" : ""}
              onClick={() => dispatch({ type: "mode", mode })}
            >
              {mode === "pairs" ? "Pairs" : "Singles"}{" "}
              <span>×{mode === "pairs" ? 2 : 1}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="calc-pad">
        <section className="plates-section" aria-label="Load plates">
          <div className="plate-heading">
            <strong>{removing ? "− REMOVE PLATES" : "+ ADD PLATES"}</strong>
            <span>
              {preferences.plateMode === "pairs"
                ? "2 plates per tap"
                : "1 plate per tap"}
            </span>
          </div>
          <div className="plate-grid">
            {PLATES.map((plate) => (
              <PlateButton
                key={plate}
                plate={plate}
                count={counts[plate]}
                mode={preferences.plateMode}
                removing={removing}
                onTap={() => dispatch({ type: "plate", plate, removing })}
              />
            ))}
          </div>
        </section>
        <footer>
          <button
            className="remove-toggle"
            aria-pressed={removing}
            onClick={() => setRemoving((r) => !r)}
          >
            <span aria-hidden="true">{removing ? "−" : "＋"}</span>
            {removing ? "Remove mode ON" : "Remove mode"}
          </button>
          <button
            className="clear"
            disabled={plateCount === 0}
            onClick={() => dispatch({ type: "clear" })}
          >
            Clear plates
          </button>
        </footer>
        <p className="footnote">
          {removing
            ? "Tap a plate to remove. Switch off to add."
            : "Tap a plate to load. Every plate counts."}
        </p>
      </div>
    </div>
  );
}
