import { describe, expect, it } from "vitest";
import { mondayExample } from "./fixtures";
import { move, newPlannedWorkout, type CircuitBlock } from "./plan";
import { WorkoutRepository } from "./repository";
import { KEYS, memoryStore, type KeyValueStore } from "./storage";
import { newDraft } from "./templates";

function setup(store: KeyValueStore = memoryStore(), start = 1_000) {
  let now = start;
  let n = 0;
  const make = () =>
    new WorkoutRepository(store, {
      now: () => now,
      id: (p) => `${p}_${++n}`,
    });
  return {
    store,
    repo: make(),
    reopen: make,
    tick: (ms: number) => (now += ms),
  };
}

const draftOf = (name = "Strength Training") => ({
  ...mondayExample(),
  id: "",
  name,
});

function saved(repo: WorkoutRepository, draft = draftOf()) {
  const r = repo.savePlanned(draft);
  if (!r.ok) throw new Error(r.errors.join());
  return r.workout;
}

describe("weekly plan persistence", () => {
  it("writes nothing until the user plans something", () => {
    const store = memoryStore();
    const { repo } = setup(store);
    expect(repo.getState().schedule).toEqual({ days: {} });
    expect(repo.getState().planned).toEqual([]);
    expect(store.data[KEYS.schedule]).toBeUndefined();
    expect(store.data[KEYS.planned]).toBeUndefined();
  });

  it("persists assignments, rest and unplanned distinctly", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    repo.setDay("mon", { status: "active", workoutId: w.id });
    repo.setDay("sun", { status: "rest" });
    const again = reopen().getState();
    expect(again.schedule.days).toEqual({
      mon: { status: "active", workoutId: w.id },
      sun: { status: "rest" },
    });
    expect(again.schedule.days.sat).toBeUndefined();
  });

  it("keeps each device profile's plan isolated", () => {
    const a = setup(memoryStore());
    const b = setup(memoryStore());
    a.repo.setDay("tue", { status: "rest" });
    expect(b.repo.getState().schedule.days).toEqual({});
    expect(b.reopen().getState().schedule.days).toEqual({});
    expect(a.reopen().getState().schedule.days.tue).toEqual({
      status: "rest",
    });
  });

  it("can assign while creating a workout", () => {
    const { repo, reopen } = setup();
    const r = repo.savePlanned(draftOf(), "mon");
    expect(r.ok).toBe(true);
    const state = reopen().getState();
    expect(state.schedule.days.mon).toEqual({
      status: "active",
      workoutId: state.planned[0].id,
    });
  });
});

describe("planned workouts in the repository", () => {
  it("round-trips the example with warmups and per-round targets", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    const loaded = reopen().getState().planned[0];
    expect(loaded).toEqual(w);
    const circuit = loaded.blocks[0] as CircuitBlock;
    expect(circuit.items[0].exercise.name).toBe("Military Press");
    expect(circuit.items[0].warmup).toHaveLength(1);
    expect(circuit.items[0].working).toHaveLength(3);
  });

  it("saves incomplete outlines", () => {
    const { repo, reopen } = setup();
    saved(repo, { ...newPlannedWorkout(0), name: "Mobility and Cardio" });
    expect(reopen().getState().planned[0].blocks).toEqual([]);
  });

  it("editing a shared workout changes every assigned day", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    repo.setDay("mon", { status: "active", workoutId: w.id });
    repo.setDay("thu", { status: "active", workoutId: w.id });
    expect(repo.daysUsing(w.id)).toEqual(["mon", "thu"]);
    const r = repo.savePlanned({ ...w, name: "Heavy Strength" });
    expect(r.ok && r.workout.id).toBe(w.id);
    const state = reopen().getState();
    expect(state.planned).toHaveLength(1);
    expect(state.planned[0].name).toBe("Heavy Strength");
    expect(state.planned[0].createdAt).toBe(w.createdAt);
  });

  it("duplicates into an independent copy and can reassign one day", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    repo.setDay("mon", { status: "active", workoutId: w.id });
    repo.setDay("thu", { status: "active", workoutId: w.id });
    const copyId = repo.duplicatePlanned(w.id, "thu")!;
    const copy = repo.getState().planned.find((x) => x.id === copyId)!;
    // A copy for a day takes that day's default name; the source keeps its own.
    expect(copy.name).toBe("Thursday's Circuit");
    repo.savePlanned({ ...copy, name: "Thursday Variation", blocks: [] });
    const state = reopen().getState();
    expect(state.planned.find((x) => x.id === w.id)!.blocks).toHaveLength(4);
    expect(state.schedule.days.mon).toEqual({
      status: "active",
      workoutId: w.id,
    });
    expect(state.schedule.days.thu).toEqual({
      status: "active",
      workoutId: copyId,
    });
  });

  it("persists block and exercise ordering", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    const circuit = w.blocks[0] as CircuitBlock;
    const reordered = {
      ...w,
      blocks: move(
        [
          { ...circuit, items: move(circuit.items, 3, -3) },
          ...w.blocks.slice(1),
        ],
        3,
        -3,
      ),
    };
    repo.savePlanned(reordered);
    const loaded = reopen().getState().planned[0];
    expect(loaded.blocks.map((b) => b.kind)).toEqual([
      "stretch",
      "circuit",
      "exercises",
      "cardio",
    ]);
    expect(
      (loaded.blocks[1] as CircuitBlock).items.map((x) => x.exercise.name),
    ).toEqual([
      "Tricep Pull Down",
      "Military Press",
      "Bench Press",
      "Bent-over Row",
    ]);
  });

  it("keeps a deleted workout's day as a recoverable missing reference", () => {
    const { repo, reopen } = setup();
    const w = saved(repo);
    repo.setDay("mon", { status: "active", workoutId: w.id });
    repo.deletePlanned(w.id);
    const state = reopen();
    expect(state.getState().schedule.days.mon).toEqual({
      status: "active",
      workoutId: w.id,
    });
    state.setDay("mon", { status: "rest" });
    expect(state.getState().schedule.days.mon).toEqual({ status: "rest" });
  });

  it("existing v0.5 workouts still load and can be assigned", () => {
    const { repo, reopen } = setup();
    const r = repo.saveTemplate(
      { ...newDraft("superset", repo.getState().exercises), name: "Push" },
      "new",
    );
    if (!("template" in r)) throw new Error("save failed");
    repo.setDay("wed", { status: "active", workoutId: r.template.id });
    const state = reopen().getState();
    expect(state.templates).toEqual([r.template]);
    expect(state.schedule.days.wed).toEqual({
      status: "active",
      workoutId: r.template.id,
    });
  });

  it("backs up a corrupt schedule instead of erasing it", () => {
    const store = memoryStore({ [KEYS.schedule]: "{not json" });
    const { repo } = setup(store);
    expect(repo.getState().schedule).toEqual({ days: {} });
    expect(
      Object.keys(store.data).some((k) =>
        k.startsWith(`${KEYS.schedule}.corrupt.`),
      ),
    ).toBe(true);
    expect(repo.getState().notices[0].text).toMatch(/weekly plan/);
  });

  it("keeps edits on a write failure and saves them on retry", () => {
    const base = memoryStore();
    let failing = false;
    const store: KeyValueStore = {
      getItem: base.getItem,
      removeItem: base.removeItem,
      setItem: (k, v) => {
        if (failing) throw new Error("disk");
        base.setItem(k, v);
      },
    };
    const { repo, reopen } = setup(store);
    failing = true;
    const r = repo.savePlanned(draftOf());
    expect(r.ok && r.saved).toBe("failed");
    repo.setDay("mon", { status: "rest" });
    expect(repo.getState().planned).toHaveLength(1);
    expect(repo.getState().notices.some((n) => n.retry)).toBe(true);
    expect(repo.retryUnsaved()).toBe("failed");
    failing = false;
    expect(repo.retryUnsaved()).toBe("ok");
    expect(repo.getState().notices.some((n) => n.retry)).toBe(false);
    const state = reopen().getState();
    expect(state.planned).toHaveLength(1);
    expect(state.schedule.days.mon).toEqual({ status: "rest" });
  });
});
