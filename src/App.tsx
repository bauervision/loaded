import { useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import CalculatorView from "./CalculatorView";
import { PwaUpdateBar } from "./PwaUpdateBar";
import { usePwaUpdater } from "./usePwaUpdater";
import Wordmark from "./Wordmark";
import WorkoutTab from "./workout/WorkoutTab";

const TABS = [
  { id: "workout", label: "Workout", name: "Today's Workout" },
  { id: "calculator", label: "Calculator", name: "Weight Calculator" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const PULL_THRESHOLD_PX = 72;

export default function App() {
  // Today's Workout is the landing view; the selection is not persisted.
  const [tab, setTab] = useState<Tab>("workout");
  const updater = usePwaUpdater();
  const [pullPx, setPullPx] = useState(0);
  const pullStart = useRef<{ x: number; y: number } | null>(null);
  const refs = useRef<Record<Tab, HTMLButtonElement | null>>({
    workout: null,
    calculator: null,
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = tab === "workout" ? "calculator" : "workout";
    const target =
      event.key === "Home"
        ? "workout"
        : event.key === "End"
          ? "calculator"
          : next;
    setTab(target);
    refs.current[target]?.focus();
  };

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || updater.checking) return;
    const panel = e.currentTarget;
    if (panel.scrollTop > 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("dialog, .chrono-stage, input[type='range']")) return;
    pullStart.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!pullStart.current || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - pullStart.current.x);
    const dy = e.touches[0].clientY - pullStart.current.y;
    if (dy <= 0 || dx > dy) {
      if (pullPx !== 0) setPullPx(0);
      return;
    }
    if (e.currentTarget.scrollTop > 0) {
      pullStart.current = null;
      setPullPx(0);
      return;
    }
    setPullPx(Math.min(110, Math.round(dy * 0.65)));
  };

  const onTouchEnd = () => {
    if (!pullStart.current) return;
    const triggered = pullPx >= PULL_THRESHOLD_PX;
    pullStart.current = null;
    setPullPx(0);
    if (triggered) void updater.checkNow();
  };

  return (
    <div className="app">
      <header>
        <Wordmark />
        <div
          className="tabs"
          role="tablist"
          aria-label="Sections"
          onKeyDown={onKeyDown}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              id={`tab-${t.id}`}
              role="tab"
              aria-label={t.name}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <PwaUpdateBar updater={updater} />
      {pullPx > 14 && (
        <div className="pull-indicator" aria-hidden="true">
          {pullPx >= PULL_THRESHOLD_PX
            ? "Release to check for updates"
            : "Pull down to check for updates"}
        </div>
      )}
      <main>
        {/* Both panels stay mounted so switching tabs never resets state. */}
        {TABS.map((t) => (
          <div
            key={t.id}
            id={`panel-${t.id}`}
            role="tabpanel"
            aria-labelledby={`tab-${t.id}`}
            hidden={tab !== t.id}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchEnd}
          >
            {t.id === "workout" ? <WorkoutTab /> : <CalculatorView />}
          </div>
        ))}
      </main>
    </div>
  );
}
