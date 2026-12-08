import {
  changePlate,
  emptyCounts,
  totalWeight,
  type Counts,
  type Plate,
  type Preferences,
} from "./calculator";
export type Motion = {
  id: number;
  kind: "add" | "remove" | "clear";
  weight: number;
};
export type WorkoutState = {
  counts: Counts;
  preferences: Preferences;
  motion: Motion | null;
};
export type Action =
  | { type: "plate"; plate: Plate; removing: boolean }
  | { type: "clear" }
  | { type: "bar" }
  | { type: "mode"; mode: Preferences["plateMode"] };
export function initialWorkout(preferences: Preferences): WorkoutState {
  return { counts: emptyCounts(), preferences, motion: null };
}
export function workoutReducer(
  state: WorkoutState,
  action: Action,
): WorkoutState {
  if (action.type === "mode")
    return {
      ...state,
      preferences: { ...state.preferences, plateMode: action.mode },
    };
  let counts = state.counts;
  let preferences = state.preferences;
  if (action.type === "plate")
    counts = changePlate(
      counts,
      action.plate,
      preferences.plateMode,
      action.removing,
    );
  if (action.type === "clear") counts = emptyCounts();
  if (action.type === "bar")
    preferences = { ...preferences, barEnabled: !preferences.barEnabled };
  const delta =
    totalWeight(counts, preferences.barEnabled) -
    totalWeight(state.counts, state.preferences.barEnabled);
  if (!delta) return state;
  return {
    counts,
    preferences,
    motion: {
      id: (state.motion?.id ?? 0) + 1,
      kind: action.type === "clear" ? "clear" : delta > 0 ? "add" : "remove",
      weight: Math.abs(delta),
    },
  };
}
