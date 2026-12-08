/**
 * Unit and repository tests for multi-circuit Quick workout generation,
 * per-circuit exercise counts, Next circuit navigation, and save-after-end.
 */
import { describe, expect, it } from "vitest";
import { seedLibrary } from "./library";
import { itemName } from "./plan";
import { setPlannedBlockIndex, type PlannedSession } from "./plannedSession";
import { isPlannedSession, isPlannedWorkout } from "./planSchema";
import {
  adjustQuickCircuitSize,
  defaultCircuitSizes,
  formatQuickWorkoutName,
  generateQuickWorkout,
  resizeCircuitSizes,
  resizeQuickWorkout,
  shuffleUnlockedQuickCircuits,
} from "./quickWorkout";
import { WorkoutRepository } from "./repository";
import { KEYS, memoryStore, type KeyValueStore } from "./storage";

function setup(store: KeyValueStore = memoryStore(), start = 10_000) {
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

describe("quickWorkout multi-circuit generator", () => {
  const library = seedLibrary(1_000);
  const detRng = () => 0.42;

  it("formats singular and plural circuit names and resizes circuit count lists", () => {
    expect(formatQuickWorkoutName("Mobility", 1)).toBe("Mobility: 1 circuit");
    expect(formatQuickWorkoutName("Mobility", 2)).toBe("Mobility: 2 circuits");
    expect(formatQuickWorkoutName("Strength", 3)).toBe("Strength: 3 circuits");
    expect(defaultCircuitSizes(2)).toEqual([3, 3]);
    expect(resizeCircuitSizes([3, 2], 3)).toEqual([3, 2, 3]);
    expect(resizeCircuitSizes([3, 2, 2], 2)).toEqual([3, 2]);
  });

  it("generates distinct exercises across multiple circuits with custom per-circuit counts and no countdowns", () => {
    let n = 0;
    const id = (p: string) => `${p}_${++n}`;

    // Mobility: 3 circuits with [3, 2, 2] = 7 distinct mobility exercises!
    const mobility = generateQuickWorkout({
      category: "Mobility",
      circuitSizes: [3, 2, 2],
      exercises: library,
      now: 1_000,
      id,
      rng: detRng,
    })!;
    expect(isPlannedWorkout(mobility)).toBe(true);
    expect(mobility.name).toBe("Mobility: 3 circuits");
    expect(mobility.blocks.map((b) => b.name)).toEqual([
      "Circuit 1",
      "Circuit 2",
      "Circuit 3",
    ]);
    expect(mobility.blocks.map((b) => b.items.length)).toEqual([3, 2, 2]);
    // All 7 mobility exercises are unique across the 3 circuits, with no forced countdown targets.
    const allNames = mobility.blocks.flatMap((b) => b.items.map(itemName));
    expect(new Set(allNames).size).toBe(7);
    for (const block of mobility.blocks) {
      expect(block.timing).toEqual({
        minutes: null,
        restSeconds: null,
        roundRestSeconds: null,
      });
      for (const item of block.items) {
        if (item.kind !== "strength") expect(item.target.kind).toBe("unset");
      }
    }

    // Strength: 2 circuits of 3 exercises each, valid CircuitBlocks.
    const strength = generateQuickWorkout({
      category: "Strength",
      circuitSizes: [3, 3],
      exercises: library,
      now: 1_000,
      id,
      rng: detRng,
    })!;
    expect(isPlannedWorkout(strength)).toBe(true);
    expect(strength.blocks).toHaveLength(2);
    expect(strength.blocks.map((b) => b.items.length)).toEqual([3, 3]);
    const strengthIds = strength.blocks.flatMap((b) =>
      b.items.map((x) => (x.kind === "strength" ? x.exercise.id : "")),
    );
    expect(new Set(strengthIds).size).toBe(6);

    // Cardio: 2 circuits of [3, 2].
    const cardio = generateQuickWorkout({
      category: "Cardio",
      circuitSizes: [3, 2],
      exercises: library,
      now: 1_000,
      id,
      rng: detRng,
    })!;
    expect(isPlannedWorkout(cardio)).toBe(true);
    expect(cardio.blocks.map((b) => b.items.length)).toEqual([3, 2]);
  });

  it("adjusts a single circuit size and resizes circuits without scrambling untouched circuits", () => {
    let n = 0;
    const id = (p: string) => `${p}_${++n}`;
    const base = generateQuickWorkout({
      category: "Mobility",
      circuitSizes: [3, 3],
      exercises: library,
      now: 1_000,
      id,
      rng: detRng,
    })!;
    const c1Before = base.blocks[0].items.map(itemName);

    // Shrink Circuit 2 from 3 -> 2: Circuit 1 stays identical!
    const shrunk = adjustQuickCircuitSize(
      base,
      1,
      2,
      "Mobility",
      library,
      id,
      detRng,
    );
    expect(shrunk.blocks[0].items.map(itemName)).toEqual(c1Before);
    expect(shrunk.blocks[1].items).toHaveLength(2);

    // Add Circuit 3: Circuits 1 and 2 stay intact!
    const grown = resizeQuickWorkout(
      shrunk,
      3,
      "Mobility",
      library,
      id,
      detRng,
    );
    expect(grown.name).toBe("Mobility: 3 circuits");
    expect(grown.blocks).toHaveLength(3);
    expect(grown.blocks[0].items.map(itemName)).toEqual(c1Before);
    expect(grown.blocks[1].items).toHaveLength(2);
    expect(grown.blocks[2].items).toHaveLength(3);
  });

  it("shuffles only unlocked circuits, preserving locked circuits, sizes, and non-overlap", () => {
    let n = 0;
    const id = (p: string) => `${p}_${++n}`;
    let seed = 1;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const initial = generateQuickWorkout({
      category: "Strength",
      circuitSizes: [3, 2, 2],
      exercises: library,
      now: 1_000,
      id,
      rng,
    })!;
    const c1Initial = initial.blocks[0].items.map(itemName);
    const c2Initial = initial.blocks[1].items.map(itemName);
    const c3Initial = initial.blocks[2].items.map(itemName);

    // Lock Circuit 1 and shuffle -> Circuit 1 untouched, Circuit 2 & 3 refreshed without duplicating Circuit 1.
    const step1 = shuffleUnlockedQuickCircuits(
      initial,
      new Set([initial.blocks[0].id]),
      "Strength",
      library,
      id,
      rng,
    );
    expect(step1.blocks[0]).toBe(initial.blocks[0]);
    expect(step1.blocks[0].items.map(itemName)).toEqual(c1Initial);
    expect(step1.blocks.map((b) => b.items.length)).toEqual([3, 2, 2]);
    expect(step1.blocks.map((b) => b.id)).toEqual(
      initial.blocks.map((b) => b.id),
    );
    const c2Step1 = step1.blocks[1].items.map(itemName);
    const c3Step1 = step1.blocks[2].items.map(itemName);
    expect(c2Step1).not.toEqual(c2Initial);
    expect(c3Step1).not.toEqual(c3Initial);
    expect(new Set([...c1Initial, ...c2Step1, ...c3Step1]).size).toBe(7);

    // Now lock Circuit 1 AND Circuit 3 -> only Circuit 2 shuffles, still disjoint from 1 & 3.
    const step2 = shuffleUnlockedQuickCircuits(
      step1,
      new Set([step1.blocks[0].id, step1.blocks[2].id]),
      "Strength",
      library,
      id,
      rng,
    );
    expect(step2.blocks[0]).toBe(step1.blocks[0]);
    expect(step2.blocks[2]).toBe(step1.blocks[2]);
    const c2Step2 = step2.blocks[1].items.map(itemName);
    expect(c2Step2).toHaveLength(2);
    expect(c2Step2).not.toEqual(c2Step1);
    expect(new Set([...c1Initial, ...c2Step2, ...c3Step1]).size).toBe(7);

    // Lock all 3 -> returns the exact same workout untouched.
    const allLocked = shuffleUnlockedQuickCircuits(
      step2,
      new Set(step2.blocks.map((b) => b.id)),
      "Strength",
      library,
      id,
      rng,
    );
    expect(allLocked).toBe(step2);

    // Small library fallback: 7 Mobility exercises with [3, 2, 2], C1 & C3 locked.
    // Shuffling C2 still gives fresh exercises rather than staying stuck on the same 2.
    const mob = generateQuickWorkout({
      category: "Mobility",
      circuitSizes: [3, 2, 2],
      exercises: library,
      now: 1_000,
      id,
      rng,
    })!;
    const mobC1 = mob.blocks[0].items.map(itemName);
    const mobC2 = mob.blocks[1].items.map(itemName);
    const mobC3 = mob.blocks[2].items.map(itemName);
    const mobShuffled = shuffleUnlockedQuickCircuits(
      mob,
      new Set([mob.blocks[0].id, mob.blocks[2].id]),
      "Mobility",
      library,
      id,
      rng,
    );
    expect(mobShuffled.blocks[0].items.map(itemName)).toEqual(mobC1);
    expect(mobShuffled.blocks[2].items.map(itemName)).toEqual(mobC3);
    const mobC2Next = mobShuffled.blocks[1].items.map(itemName);
    expect(new Set(mobC2Next).size).toBe(2);
    expect(mobC2Next).not.toEqual(mobC2);
  });

  it("returns null when no exercises exist in the chosen category", () => {
    const strengthOnly = library.filter((e) => !e.category);
    expect(
      generateQuickWorkout({
        category: "Mobility",
        circuitSizes: [3, 3],
        exercises: strengthOnly,
        now: 1_000,
        id: (p) => `${p}_1`,
        rng: detRng,
      }),
    ).toBeNull();
  });
});

describe("Quick workout & Next circuit persistence in WorkoutRepository", () => {
  it("advances circuits manually, persists active circuit across reload, and saves optionally after ending", () => {
    const store = memoryStore();
    const { repo, reopen, tick } = setup(store, 50_000);
    let n = 0;
    const generated = generateQuickWorkout({
      category: "Mobility",
      circuitSizes: [3, 2, 2],
      exercises: repo.getState().exercises,
      now: 50_000,
      id: (p) => `${p}_${++n}`,
      rng: () => 0.25,
    })!;

    const started = repo.startQuickPlannedWorkout(generated);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.session.quick).toBe(true);
    expect(started.session.blocks).toHaveLength(3);
    expect(isPlannedSession(started.session)).toBe(true);
    expect(store.data[KEYS.planned]).toBeUndefined();

    // Advance manually from Circuit 1 -> Circuit 2; survives reload without touching startedAt.
    tick(5 * 60_000);
    repo.setPlannedBlock(1);
    const reloaded = reopen().getState().active as PlannedSession;
    expect(reloaded.currentBlockIndex).toBe(1);
    expect(reloaded.startedAt).toBe(50_000);
    // Out-of-bounds index clamps cleanly and tracks outgoing block elapsed time.
    expect(
      setPlannedBlockIndex(reloaded, 99, 50_000 + 5 * 60_000).currentBlockIndex,
    ).toBe(2);

    tick(7 * 60_000);
    const ended = repo.endPlannedWorkout();
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(repo.getState().active).toBeNull();
    expect(repo.getState().planned).toHaveLength(0);

    // Save afterwards with custom name -> preserves all 3 circuits with [3, 2, 2] items.
    const saved = repo.saveSessionAsPlanned(
      ended.session.id,
      "Morning Mobility Flow",
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.workout.name).toBe("Morning Mobility Flow");
    expect(saved.workout.blocks.map((b) => b.items.length)).toEqual([3, 2, 2]);
    expect(reopen().getState().planned).toHaveLength(1);
  });

  it("rejects blank custom names when saving from summary", () => {
    const { repo, tick } = setup();
    let n = 0;
    const generated = generateQuickWorkout({
      category: "Cardio",
      circuitSizes: [3],
      exercises: repo.getState().exercises,
      now: 10_000,
      id: (p) => `${p}_${++n}`,
      rng: () => 0.5,
    })!;
    const started = repo.startQuickPlannedWorkout(generated);
    if (!started.ok) throw new Error("start failed");
    tick(30_000);
    const ended = repo.endPlannedWorkout();
    if (!ended.ok) throw new Error("end failed");

    const bad = repo.saveSessionAsPlanned(ended.session.id, "   ");
    expect(bad.ok).toBe(false);
    expect(repo.getState().planned).toHaveLength(0);
  });

  it("blocks starting a Quick workout while another session is active", () => {
    const { repo } = setup();
    let n = 0;
    const first = generateQuickWorkout({
      category: "Strength",
      circuitSizes: [3, 3],
      exercises: repo.getState().exercises,
      now: 10_000,
      id: (p) => `${p}_${++n}`,
      rng: () => 0.1,
    })!;
    const second = generateQuickWorkout({
      category: "Mobility",
      circuitSizes: [3, 3],
      exercises: repo.getState().exercises,
      now: 10_000,
      id: (p) => `${p}_${++n}`,
      rng: () => 0.9,
    })!;
    const r1 = repo.startQuickPlannedWorkout(first);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const r2 = repo.startQuickPlannedWorkout(second);
    expect(r2).toEqual({ ok: false, reason: "active", existing: r1.session });
  });
});
