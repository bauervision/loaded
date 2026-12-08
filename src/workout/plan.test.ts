import { describe, expect, it } from "vitest";
import { block, ex, mondayExample, planId as id, template } from "./fixtures";
import {
  clonePlannedWorkout,
  daysUsing,
  dayPlan,
  emptySchedule,
  formatSet,
  formatSetSequence,
  move,
  resolveDay,
  setCircuitRounds,
  setDayPlan,
  uniqueCopyName,
  validatePlannedWorkout,
  viewTemplateAsPlan,
  type CircuitBlock,
} from "./plan";
import { isPlannedWorkout, isSchedule } from "./planSchema";

describe("weekly schedule", () => {
  it("keeps rest and unplanned distinct; absent days are unplanned", () => {
    let s = emptySchedule();
    expect(dayPlan(s, "mon")).toEqual({ status: "unplanned" });
    s = setDayPlan(s, "sun", { status: "rest" });
    expect(dayPlan(s, "sun")).toEqual({ status: "rest" });
    expect(dayPlan(s, "sat")).toEqual({ status: "unplanned" });
    s = setDayPlan(s, "sun", { status: "unplanned" });
    expect(s.days).toEqual({});
    expect(isSchedule(s)).toBe(true);
  });

  it("reuses one workout on several days and lists them Monday first", () => {
    let s = emptySchedule();
    s = setDayPlan(s, "thu", { status: "active", workoutId: "pw1" });
    s = setDayPlan(s, "mon", { status: "active", workoutId: "pw1" });
    s = setDayPlan(s, "tue", { status: "active", workoutId: "pw2" });
    expect(daysUsing(s, "pw1")).toEqual(["mon", "thu"]);
  });

  it("resolves both workout formats and reports missing references", () => {
    const tpl = template([block("b1", 3, [ex("a")])]);
    const planned = [mondayExample()];
    let s = setDayPlan(emptySchedule(), "mon", {
      status: "active",
      workoutId: "pw_monday",
    });
    s = setDayPlan(s, "wed", { status: "active", workoutId: tpl.id });
    s = setDayPlan(s, "fri", { status: "active", workoutId: "gone" });
    expect(resolveDay(s, "mon", planned, [tpl])).toMatchObject({
      status: "active",
      format: "planned",
    });
    expect(resolveDay(s, "wed", planned, [tpl])).toMatchObject({
      status: "active",
      format: "template",
    });
    expect(resolveDay(s, "fri", planned, [tpl])).toEqual({
      status: "missing",
      workoutId: "gone",
    });
  });

  it("rejects malformed schedules", () => {
    expect(isSchedule({ days: { funday: { status: "rest" } } })).toBe(false);
    expect(isSchedule({ days: { mon: { status: "active" } } })).toBe(false);
    expect(isSchedule({ days: { mon: { status: "nap" } } })).toBe(false);
  });
});

describe("planned workouts", () => {
  it("represents circuit warmups once and per-round working targets", () => {
    const w = mondayExample();
    expect(validatePlannedWorkout(w)).toEqual([]);
    expect(isPlannedWorkout(w)).toBe(true);
    const circuit = w.blocks[0] as CircuitBlock;
    expect(circuit.rounds).toBe(3);
    const [press, bench, rows] = circuit.items;
    expect(press.warmup).toHaveLength(1);
    expect(press.working.map((s) => s.load)).toEqual([
      { kind: "weight", lb: 130 },
      { kind: "weight", lb: 140 },
      { kind: "weight", lb: 150 },
    ]);
    expect(formatSet(press.warmup[0])).toBe("110 lb × 15 reps");
    expect(formatSetSequence(press.working)).toBe("130 → 140 → 150 lb × AMRAP");
    expect(formatSetSequence(bench.working)).toBe("180 → 190 → 200 lb × AMRAP");
    // Rows have no targets and none are invented.
    expect(rows.warmup).toEqual([]);
    expect(formatSetSequence(rows.working)).toBe("Target not set");
  });

  it("keeps targets when rounds change; new rounds start unset", () => {
    const circuit = mondayExample().blocks[0] as CircuitBlock;
    const four = setCircuitRounds(circuit, 4, id);
    expect(four.items[0].working.slice(0, 3)).toEqual(circuit.items[0].working);
    expect(four.items[0].working[3].load).toEqual({ kind: "unset" });
    expect(four.items[0].warmup).toEqual(circuit.items[0].warmup);
    const two = setCircuitRounds(circuit, 2, id);
    expect(two.items.every((x) => x.working.length === 2)).toBe(true);
  });

  it("allows outlines, bodyweight and rep ranges; rejects bad targets", () => {
    const w = mondayExample();
    const circuit = w.blocks[0] as CircuitBlock;
    circuit.items[2].working[0] = {
      ...circuit.items[2].working[0],
      load: { kind: "bodyweight" },
      reps: { kind: "range", min: 8, max: 12 },
    };
    expect(validatePlannedWorkout(w)).toEqual([]);
    expect(formatSet(circuit.items[2].working[0])).toBe(
      "Bodyweight × 8–12 reps",
    );
    circuit.items[2].working[0].reps = { kind: "range", min: 12, max: 8 };
    expect(validatePlannedWorkout(w).join()).toMatch(/minimum/);
    expect(validatePlannedWorkout({ ...mondayExample(), name: " " })).toEqual([
      "Name your workout",
    ]);
  });

  it("never accepts invented zero targets once a target type is chosen", () => {
    const w = mondayExample();
    const rows = (w.blocks[0] as CircuitBlock).items[2];
    rows.working[0] = { ...rows.working[0], load: { kind: "weight", lb: 0 } };
    expect(validatePlannedWorkout(w).join()).toMatch(/enter a weight/);
    rows.working[0] = {
      ...rows.working[0],
      load: { kind: "unset" },
      reps: { kind: "fixed", reps: 0 },
    };
    expect(validatePlannedWorkout(w).join()).toMatch(/enter reps/);
    const kicks = mondayExample();
    const cardio = kicks.blocks[2];
    if (cardio.kind !== "cardio") throw new Error("fixture");
    cardio.items[0].target = { kind: "duration", seconds: 0 };
    expect(validatePlannedWorkout(kicks).join()).toMatch(/enter the target/);
    expect(isPlannedWorkout(kicks)).toBe(false);
  });

  it("moves entries without losing any", () => {
    expect(move(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(move(["a", "b", "c"], 2, -2)).toEqual(["c", "a", "b"]);
    expect(move(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });

  it("duplicates independently with fresh ids but the same exercises", () => {
    const source = mondayExample();
    const copy = clonePlannedWorkout(source, "Copy", 5, id);
    expect(copy.id).not.toBe(source.id);
    const a = source.blocks[0] as CircuitBlock;
    const b = copy.blocks[0] as CircuitBlock;
    expect(b.id).not.toBe(a.id);
    expect(b.items[0].id).not.toBe(a.items[0].id);
    expect(b.items[0].working[0].id).not.toBe(a.items[0].working[0].id);
    expect(b.items[0].exercise).toEqual(a.items[0].exercise);
    b.items[0].working[0].load = { kind: "weight", lb: 999 };
    expect(a.items[0].working[0].load).toEqual({ kind: "weight", lb: 130 });
    expect(uniqueCopyName("Leg", ["Leg (copy)"])).toBe("Leg (copy 2)");
  });

  it("views an existing superset template without converting it", () => {
    const tpl = template([block("b1", 3, [[ex("a", "A"), 8, 100], ex("b")])]);
    const before = structuredClone(tpl);
    const view = viewTemplateAsPlan(tpl);
    expect(view.blocks[0]).toMatchObject({ kind: "circuit", rounds: 3 });
    expect(
      formatSetSequence((view.blocks[0] as CircuitBlock).items[0].working),
    ).toBe("100 lb × 8 reps");
    expect(tpl).toEqual(before);
  });
});
