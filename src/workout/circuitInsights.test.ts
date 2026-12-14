import { describe, expect, it } from "vitest";
import {
  activeCircuitCue,
  activeItemTimerBenchmark,
  analyzeSessionCircuits,
  analyzeSessionItemTimers,
  describeNaturalDelta,
  formatCompactDuration,
  getCircuitHistory,
  workoutCoachingAlerts,
} from "./circuitInsights";
import {
  newPlanBlock,
  newPlannedWorkout,
  type CardioBlock,
  type PlannedWorkout,
} from "./plan";
import {
  adjustPlannedBlockRounds,
  endPlannedSession,
  setPlannedBlockIndex,
  startPlannedItemTimer,
  startPlannedSession,
  stopPlannedItemTimer,
  type PlannedSession,
} from "./plannedSession";

const MIN = 60_000;

function makeWorkout(
  id: string,
  name: string,
  blockDefs: { id: string; name: string }[],
): PlannedWorkout {
  let seq = 0;
  return {
    ...newPlannedWorkout(1_000),
    id,
    name,
    blocks: blockDefs.map((def) => {
      const base = newPlanBlock(
        "cardio",
        (p) => `${p}_${++seq}`,
      ) as CardioBlock;
      return { ...base, id: def.id, name: def.name };
    }),
  };
}

function recordSession(
  workout: PlannedWorkout,
  sessionId: string,
  startedAt: number,
  perBlock: { durationMs: number; rounds?: number }[],
): PlannedSession {
  let s = startPlannedSession(workout, startedAt, sessionId);
  let now = startedAt;
  perBlock.forEach((entry, idx) => {
    if (idx > 0) s = setPlannedBlockIndex(s, idx, now);
    if (entry.rounds) s = adjustPlannedBlockRounds(s, idx, entry.rounds);
    now += entry.durationMs;
  });
  return endPlannedSession(s, now);
}

describe("circuitInsights pace monitoring and coaching", () => {
  it("treats timed workouts as speed goals (faster is better) and coaches clearly", () => {
    const workout: PlannedWorkout = {
      ...makeWorkout("pw_muay", "Pad Work", [
        { id: "blk_kicks", name: "Kick pads" },
        { id: "blk_core", name: "Core finisher" },
      ]),
      timed: true,
      plannedMinutes: 20,
    };

    // Week 1: Kick pads took 15 min (5 rounds), Core 5 min.
    const week1 = recordSession(workout, "pses_1", 100_000, [
      { durationMs: 15 * MIN, rounds: 5 },
      { durationMs: 5 * MIN, rounds: 3 },
    ]);
    const analysis1 = analyzeSessionCircuits(week1, [week1]);
    expect(analysis1.hasTrackedData).toBe(true);
    expect(analysis1.circuits[0].status).toBe("first");

    // Week 2: Kick pads took 18 min (5 rounds) — +3:00 slower!
    const week2 = recordSession(workout, "pses_2", 10_000_000, [
      { durationMs: 18 * MIN, rounds: 5 },
      { durationMs: 5 * MIN, rounds: 3 },
    ]);
    const analysis2 = analyzeSessionCircuits(week2, [week1, week2]);
    expect(analysis2.circuits[0].status).toBe("slower");
    expect(analysis2.circuits[0].tone).toBe("push");
    expect(analysis2.circuits[0].badge).toBe("+3:00 slower");
    expect(analysis2.circuits[0].message).toMatch(/aim to finish faster/i);
    expect(
      analysis2.highlights.some((h) => /over your 20 min target/i.test(h.text)),
    ).toBe(true);
    expect(
      analysis2.highlights.some((h) =>
        /Kick pads finished slower.*18:00.*15:00/i.test(h.text),
      ),
    ).toBe(true);

    // Week 3: Starting Kick pads immediately communicates to finish faster today.
    const week3Start = startPlannedSession(workout, 20_000_000, "pses_3");
    const cueAtStart = activeCircuitCue(
      week3Start,
      0,
      [week1, week2],
      20_000_000,
    );
    expect(cueAtStart?.tone).toBe("push");
    expect(cueAtStart?.text).toMatch(
      /18:00.*\+3:00 slower than 15:00.*finish faster today/i,
    );

    // Pre-workout review also surfaces the coaching note.
    const alerts = workoutCoachingAlerts(workout, [week1, week2]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].tone).toBe("push");
    expect(alerts[0].text).toMatch(/Kick pads.*finish faster/i);

    // Live overrun on timed workout urges finishing faster.
    const cueLiveOverrun = activeCircuitCue(
      week3Start,
      0,
      [week1, week2],
      20_000_000 + 20 * MIN,
    );
    expect(cueLiveOverrun?.tone).toBe("push");
    expect(cueLiveOverrun?.text).toMatch(
      /Running \+3:30 past your 16:30 usual.*finish faster/i,
    );
  });

  it("treats standard non-timed workouts as longer-is-better with clear guidance", () => {
    const workout = makeWorkout("pw_str", "Upper & Lower", [
      { id: "blk_chest", name: "Chest" },
      { id: "blk_legs", name: "Legs" },
    ]);

    const run1 = recordSession(workout, "pses_1", 1_000_000, [
      { durationMs: 12 * MIN },
      { durationMs: 12 * MIN },
    ]);
    const run2 = recordSession(workout, "pses_2", 2_000_000, [
      { durationMs: 12 * MIN },
      { durationMs: 12 * MIN },
    ]);
    // Run 3: stayed longer on Chest (16 min = strong) and cut Legs short (8 min = push).
    const run3 = recordSession(workout, "pses_3", 3_000_000, [
      { durationMs: 16 * MIN },
      { durationMs: 8 * MIN },
    ]);

    const analysis = analyzeSessionCircuits(run3, [run1, run2, run3]);
    expect(analysis.circuits[0]).toMatchObject({
      blockName: "Chest",
      tone: "strong",
      badge: "+4:00 longer",
    });
    expect(analysis.circuits[1]).toMatchObject({
      blockName: "Legs",
      tone: "push",
      badge: "-4:00 shorter",
    });
    expect(analysis.highlights.map((h) => h.tone)).toEqual(["strong", "push"]);
    expect(analysis.highlights[0].text).toMatch(
      /Stayed longer on Chest.*16:00.*12:00 avg/i,
    );
    expect(analysis.highlights[1].text).toMatch(
      /Legs was shorter.*staying with it longer/i,
    );

    // Next start on Legs explicitly tells user to stay with it longer!
    const run4 = startPlannedSession(workout, 4_000_000, "pses_4");
    const legsCue = activeCircuitCue(run4, 1, [run1, run2, run3], 4_000_000);
    expect(legsCue?.tone).toBe("push");
    expect(legsCue?.text).toMatch(/shorter.*stay with it longer today/i);

    // Passing usual duration on a standard workout celebrates extra work!
    const chestPassed = activeCircuitCue(
      run4,
      0,
      [run1, run2, run3],
      4_000_000 + 18 * MIN,
    );
    expect(chestPassed?.tone).toBe("strong");
    expect(chestPassed?.text).toMatch(/Passed your.*more work/i);

    // Viewing Run 2 later only compares against Run 1 (not future Run 3).
    const pastAnalysis = analyzeSessionCircuits(run2, [run1, run2, run3]);
    expect(pastAnalysis.circuits[0].status).toBe("steady");
    expect(pastAnalysis.circuits[1].status).toBe("steady");
  });

  it("compares pace per round when round counts differ", () => {
    const workout = makeWorkout("pw_rounds", "Round Work", [
      { id: "blk_1", name: "Kettlebell flow" },
    ]);
    // Last time: 4 rounds in 15:00 (3:45/rd).
    const run1 = recordSession(workout, "pses_1", 1_000_000, [
      { durationMs: 15 * MIN, rounds: 4 },
    ]);
    // This time: 5 rounds in 18:00 (3:36/rd) — more total time, but steady/faster per round!
    const run2 = recordSession(workout, "pses_2", 2_000_000, [
      { durationMs: 18 * MIN, rounds: 5 },
    ]);

    const analysis = analyzeSessionCircuits(run2, [run1, run2]);
    expect(analysis.circuits[0].status).toBe("steady");
    expect(analysis.circuits[0].message).toMatch(/5 rounds.*3:36\/rd/i);
  });

  it("matches named circuits across different workouts without confusing generic Circuit 1 blocks", () => {
    const wA = makeWorkout("pw_a", "Workout A", [
      { id: "a1", name: "Kick pads" },
      { id: "a2", name: "Circuit 1" },
    ]);
    const wB = makeWorkout("pw_b", "Workout B", [
      { id: "b1", name: "Kick Pads " },
      { id: "b2", name: "Circuit 1" },
    ]);

    const past = recordSession(wA, "pses_a", 1_000_000, [
      { durationMs: 10 * MIN },
      { durationMs: 8 * MIN },
    ]);

    // Named block "Kick Pads" matches across workouts.
    expect(getCircuitHistory([past], wB.id, wB.blocks[0])).toHaveLength(1);
    // Generic "Circuit 1" with no shared exercises does NOT cross-match another workout.
    expect(getCircuitHistory([past], wB.id, wB.blocks[1])).toHaveLength(0);
    // Generic "Circuit 1" DOES match within the same workout.
    expect(getCircuitHistory([past], wA.id, wA.blocks[1])).toHaveLength(1);
  });

  it("formats compact durations cleanly", () => {
    expect(formatCompactDuration(45_000)).toBe("45s");
    expect(formatCompactDuration(3 * MIN)).toBe("3:00");
    expect(formatCompactDuration(15 * MIN + 5_000)).toBe("15:05");
    expect(formatCompactDuration(65 * MIN)).toBe("1:05:00");
  });

  it("compares timed cardio goals with natural-language messages across weeks", () => {
    const workout = makeWorkout("pw_kicks", "Kick Conditioning", [
      { id: "blk_cardio", name: "Cardio" },
    ]);
    (workout.blocks[0] as CardioBlock).items = [
      {
        id: "item_kicks",
        kind: "cardio",
        exercise: {
          id: "seed_22_kicks",
          name: "Kicks on pads",
          equipment: "None",
        },
        name: "Kicks on pads",
        target: { kind: "reps", reps: 120 },
        notes: "",
        trackTime: true,
      },
    ];

    const runTimed = (id: string, at: number, itemDurMs: number) => {
      let s = startPlannedSession(workout, at, id);
      s = startPlannedItemTimer(s, "item_kicks", at);
      s = stopPlannedItemTimer(s, "item_kicks", at + itemDurMs);
      return endPlannedSession(s, at + itemDurMs + 10_000);
    };

    expect(describeNaturalDelta(52_000)).toBe("almost a full minute");
    expect(describeNaturalDelta(2 * MIN)).toBe("2 minutes");

    // Week 1: baseline 15:00
    const w1 = runTimed("pses_1", 1_000_000, 15 * MIN);
    const t1 = analyzeSessionItemTimers(w1, [w1]);
    expect(t1).toHaveLength(1);
    expect(t1[0].status).toBe("first");
    expect(t1[0].badge).toBe("Baseline set");

    // Week 2: 2 minutes faster (13:00 vs 15:00)
    const w2Start = startPlannedSession(workout, 2_000_000, "pses_2");
    expect(
      activeItemTimerBenchmark(w2Start, w2Start.itemTimers![0], [w1]),
    ).toBe("Beat 15:00");
    const w2 = runTimed("pses_2", 2_000_000, 13 * MIN);
    const t2 = analyzeSessionItemTimers(w2, [w1, w2]);
    expect(t2[0].status).toBe("faster");
    expect(t2[0].message).toMatch(/improved your time by 2 minutes/i);

    // Week 3: 52s slower than Week 2 (13:52 vs 13:00)
    const w3 = runTimed("pses_3", 3_000_000, 13 * MIN + 52_000);
    const t3 = analyzeSessionItemTimers(w3, [w1, w2, w3]);
    expect(t3[0].status).toBe("slower");
    expect(t3[0].message).toMatch(
      /almost a full minute behind last time's performance/i,
    );
  });
});
