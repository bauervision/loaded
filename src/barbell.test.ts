import { describe, expect, it } from "vitest";
import { allocatePlates, stackGeometry } from "./barbellLayout";
import { changePlate, emptyCounts, totalWeight } from "./calculator";
import { initialWorkout, workoutReducer } from "./workoutState";

describe("barbell allocation", () => {
  it("orders mirrored stacks from center out regardless of tap order", () => {
    let counts = emptyCounts();
    for (const plate of [5, 25, 10, 45] as const)
      counts = changePlate(counts, plate, "pairs", false);
    const { left, right } = allocatePlates(counts, "pairs");
    expect(left.map((group) => group.plate)).toEqual([45, 25, 10, 5]);
    expect(right).toEqual(left);
  });
  it("shows all singles on the right, including even counts", () => {
    expect(
      allocatePlates({ ...emptyCounts(), 45: 2, 5: 1 }, "singles"),
    ).toEqual({
      left: [],
      right: [
        { plate: 45, count: 2 },
        { plate: 5, count: 1 },
      ],
    });
  });
  it("splits mixed counts with odd extras on the right and preserves inventory", () => {
    const counts = { 5: 1, 10: 4, 25: 3, 45: 2 };
    const { left, right } = allocatePlates(counts, "pairs");
    expect(left).toEqual([
      { plate: 45, count: 1 },
      { plate: 25, count: 1 },
      { plate: 10, count: 2 },
    ]);
    expect(right).toEqual([
      { plate: 45, count: 1 },
      { plate: 25, count: 2 },
      { plate: 10, count: 2 },
      { plate: 5, count: 1 },
    ]);
    for (const mode of ["pairs", "singles"] as const) {
      const sides = allocatePlates(counts, mode);
      expect(
        [...sides.left, ...sides.right].reduce(
          (sum, g) => sum + g.plate * g.count,
          0,
        ),
      ).toBe(totalWeight(counts, false));
    }
    expect(counts).toEqual({ 5: 1, 10: 4, 25: 3, 45: 2 });
  });
  it("bounds rendering work and stack width for huge counts without losing quantities", () => {
    const groups = allocatePlates(
      { 5: 10000, 10: 10000, 25: 10000, 45: 10000 },
      "singles",
    ).right;
    const geometry = stackGeometry(groups);
    expect(geometry.reduce((sum, g) => sum + g.shown, 0)).toBe(12);
    expect(geometry.reduce((sum, g) => sum + g.width, 0)).toBeLessThanOrEqual(
      112,
    );
    expect(geometry.every((g) => g.count === 10000)).toBe(true);
  });
});

describe("atomic workout updates and motion", () => {
  const fresh = () => initialWorkout({ barEnabled: true, plateMode: "pairs" });
  it("adds instantly and scales by actual pair/single weight", () => {
    let state = workoutReducer(fresh(), {
      type: "plate",
      plate: 45,
      removing: false,
    });
    expect(state.motion).toEqual({ id: 1, kind: "add", weight: 90 });
    expect(totalWeight(state.counts, true)).toBe(135);
    const counts = state.counts;
    state = workoutReducer(state, { type: "mode", mode: "singles" });
    expect(state.counts).toBe(counts);
    expect(state.motion?.id).toBe(1);
    state = workoutReducer(state, { type: "plate", plate: 5, removing: false });
    expect(state.motion).toEqual({ id: 2, kind: "add", weight: 5 });
  });
  it("removes upward, leaves no-op removals and empty clears untouched", () => {
    let state = fresh();
    expect(workoutReducer(state, { type: "clear" })).toBe(state);
    expect(
      workoutReducer(state, { type: "plate", plate: 5, removing: true }),
    ).toBe(state);
    state = workoutReducer(state, { type: "mode", mode: "singles" });
    state = workoutReducer(state, { type: "plate", plate: 5, removing: false });
    state = workoutReducer(state, { type: "mode", mode: "pairs" });
    expect(
      workoutReducer(state, { type: "plate", plate: 5, removing: true }),
    ).toBe(state);
    state = workoutReducer(state, { type: "mode", mode: "singles" });
    state = workoutReducer(state, { type: "plate", plate: 5, removing: true });
    expect(state.motion).toEqual({ id: 2, kind: "remove", weight: 5 });
  });
  it("clears upward and preserves bar preferences", () => {
    let state = workoutReducer(fresh(), {
      type: "plate",
      plate: 25,
      removing: false,
    });
    state = workoutReducer(state, { type: "clear" });
    expect(state.motion).toEqual({ id: 2, kind: "clear", weight: 50 });
    expect(state.counts).toEqual(emptyCounts());
    expect(state.preferences.barEnabled).toBe(true);
    expect(workoutReducer(state, { type: "clear" })).toBe(state);
  });
  it("toggles bar weight immediately with opposite directions", () => {
    let state = workoutReducer(fresh(), { type: "bar" });
    expect(state.motion).toEqual({ id: 1, kind: "remove", weight: 45 });
    expect(totalWeight(state.counts, state.preferences.barEnabled)).toBe(0);
    state = workoutReducer(state, { type: "bar" });
    expect(state.motion).toEqual({ id: 2, kind: "add", weight: 45 });
  });
  it("replaces motion without queues or lost rapid updates", () => {
    let state = fresh();
    for (let i = 0; i < 100; i++)
      state = workoutReducer(state, {
        type: "plate",
        plate: 45,
        removing: false,
      });
    expect(state.counts[45]).toBe(200);
    expect(totalWeight(state.counts, true)).toBe(9045);
    expect(state.motion).toEqual({ id: 100, kind: "add", weight: 90 });
  });
});
