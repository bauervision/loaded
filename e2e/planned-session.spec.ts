import { test, expect, type Locator, type Page } from "@playwright/test";
import { mondayExample } from "../src/workout/fixtures";
import { seedLibrary } from "../src/workout/library";
import {
  cloneBlock,
  newPlannedWorkout,
  type PlannedWorkout,
} from "../src/workout/plan";
import { newDraft, saveDraft } from "../src/workout/templates";

const KEYS = {
  planned: "loaded.workout.plannedWorkouts.v1",
  templates: "loaded.workout.templates.v1",
  schedule: "loaded.workout.schedule.v1",
  active: "loaded.workout.activeSession.v1",
  history: "loaded.workout.history.v1",
};

const envelope = (data: unknown) =>
  JSON.stringify({ schema: 1, revision: 1, savedAt: 1, data });

/** Writes isolated test storage once per test (not again on reload). */
async function seed(page: Page, entries: Record<string, string>) {
  await page.addInitScript((data) => {
    if (sessionStorage.getItem("seeded")) return;
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    sessionStorage.setItem("seeded", "1");
  }, entries);
}

const stored = (page: Page, key: string) =>
  page.evaluate((k) => {
    const raw = localStorage.getItem(k);
    return raw === null ? null : JSON.parse(raw).data;
  }, key);

/** Monday 2026-11-16, 09:00 local. */
const MONDAY = new Date(2026, 10, 16, 9, 0);

function longWorkout(): PlannedWorkout {
  const w = mondayExample();
  let n = 0;
  const id = (p: string) => `${p}_long${++n}`;
  return {
    ...w,
    name: "Monday Heavy Full-Body Strength Circuit",
    blocks: [
      ...w.blocks,
      ...w.blocks.map((b) => cloneBlock(b, id)),
      ...w.blocks.map((b) => cloneBlock(b, id)),
    ],
  };
}

async function expectFits(
  page: Page,
  label: string,
  width: number,
  height: number,
) {
  const dims = await page.evaluate(() => ({
    w: document.documentElement.scrollWidth,
    h: document.documentElement.scrollHeight,
  }));
  expect(dims.w, `${label}: horizontal overflow`).toBeLessThanOrEqual(width);
  expect(dims.h, `${label}: page scrolls`).toBeLessThanOrEqual(height);
  for (const button of await page.getByRole("button").all()) {
    if (!(await button.isVisible())) continue;
    const box = (await button.boundingBox())!;
    if (box.y + box.height < 0 || box.y > height) continue;
    expect(
      box.height,
      `${label}: ${await button.textContent()}`,
    ).toBeGreaterThanOrEqual(44);
    expect(
      box.width,
      `${label}: ${await button.textContent()}`,
    ).toBeGreaterThanOrEqual(44);
  }
}

async function inViewport(locator: Locator, height: number) {
  const box = (await locator.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

test("start from Today and from review with collapsible reference, no pause or set logging", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  const plannedBefore = await stored(page, KEYS.planned);
  const scheduleBefore = await stored(page, KEYS.schedule);

  // Start from Today's assigned workout.
  const today = page.getByRole("region", { name: "Today's plan" });
  await expect(
    today.getByRole("button", { name: "Start workout" }),
  ).toBeVisible();
  await expect(
    today.getByRole("button", { name: "View workout" }),
  ).toBeVisible();
  await today.getByRole("button", { name: "Start workout" }).click();

  const active = page.getByRole("region", { name: "Active workout" });
  await expect(
    active.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(active.getByRole("timer")).toHaveText("00:00");
  await expect(
    active.getByRole("button", { name: "End workout" }),
  ).toBeVisible();
  // Scope boundaries: no pause button, no set completion or actual-result inputs.
  await expect(active.getByRole("button", { name: /Pause/i })).toHaveCount(0);
  await expect(
    active.getByRole("button", { name: /Set completed|Complete set/i }),
  ).toHaveCount(0);
  await expect(active.locator("input")).toHaveCount(0);

  // Reference drawer opens cleanly and is readable & collapsible (including unset targets).
  await active.getByRole("button", { name: /^Workout plan/ }).click();
  const ref = active.getByLabel("Workout reference");
  await expect(ref.getByText("Military Press")).toBeVisible();
  await expect(ref.getByText("Target not set").first()).toBeVisible();
  const circuitToggle = ref.getByRole("button", { name: /Strength circuit/ });
  await expect(circuitToggle).toHaveAttribute("aria-expanded", "true");
  await circuitToggle.click();
  await expect(circuitToggle).toHaveAttribute("aria-expanded", "false");
  await expect(ref.getByText("Military Press")).toHaveCount(0);
  await circuitToggle.click();
  await expect(ref.getByText("Military Press")).toBeVisible();

  // Reusable workout and weekly schedule remain unchanged.
  expect(await stored(page, KEYS.planned)).toEqual(plannedBefore);
  expect(await stored(page, KEYS.schedule)).toEqual(scheduleBefore);

  // End without confirmation dialog; summary opens with duration and Back to home.
  await page.clock.fastForward("00:45");
  await active.getByRole("button", { name: "End workout" }).click();
  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(
    summary.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(summary.getByText("Workout ended.")).toBeVisible();
  await expect(summary.getByLabel("Duration 00:45")).toBeVisible();
  await expect(summary.getByText(/You worked out for/i)).toHaveCount(0);
  await expect(summary.getByText("PLANNED OUTLINE")).toHaveCount(0);
  // Must not claim exercises/sets were achieved.
  await expect(summary.getByText("Completed")).toHaveCount(0);
  await summary.getByRole("button", { name: "Back to home" }).click();

  // Start from saved planned-workout review (keeping Edit available).
  await today.getByRole("button", { name: "View workout" }).click();
  const review = page.getByRole("region", { name: "Review Strength Training" });
  await expect(
    review.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await review.getByRole("button", { name: "Start workout" }).click();
  await expect(
    page.getByRole("region", { name: "Active workout" }).getByRole("timer"),
  ).toHaveText("00:00");
});

test("duplicate Start taps create only one session", async ({ page }) => {
  const outline: PlannedWorkout = {
    ...newPlannedWorkout(1),
    id: "pw_outline",
    name: "Unfinished Outline",
    blocks: [],
  };
  await seed(page, {
    [KEYS.planned]: envelope([outline]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: outline.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: "Start workout" }).evaluate((el) => {
    for (let i = 0; i < 5; i++) (el as HTMLButtonElement).click();
  });
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
  const saved = await stored(page, KEYS.active);
  expect(saved.format).toBe("planned");
  expect(saved.plannedWorkoutId).toBe("pw_outline");
  expect(await stored(page, KEYS.history)).toBeNull();
  // Rapid duplicate tap should not produce a spurious conflict/return notice.
  await expect(page.locator(".notices li")).toHaveCount(0);
});

test("elapsed time survives tab switches, navigation, reload, H:MM:SS, and Recent history", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: "Start workout" }).click();
  await page.clock.fastForward("05:30");
  await expect(page.getByRole("timer")).toHaveText("05:30");

  // Returning home and switching to Calculator counts background time toward duration.
  await page.getByRole("button", { name: "‹ Workout home" }).click();
  await expect(page.getByText("ACTIVE WORKOUT")).toBeVisible();
  await expect(page.getByText("Elapsed 05:30")).toBeVisible();
  await page.getByRole("tab", { name: "Weight Calculator" }).click();
  await page.clock.fastForward("32:42");
  await page.getByRole("tab", { name: "Today's Workout" }).click();
  await expect(page.getByText("Elapsed 38:12")).toBeVisible();
  await page.getByRole("button", { name: "Weekly plan" }).click();
  await expect(
    page.getByRole("button", { name: "Resume workout" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Resume workout" }).click();
  await expect(page.getByRole("timer")).toHaveText("38:12");

  // Reloading after simulated background time recovers active workout and expands to H:MM:SS.
  await page.clock.fastForward("25:00");
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText("1:03:12");

  // End workout -> fullscreen summary displays exact duration clock without redundant sentence.
  await page.getByRole("button", { name: "End workout" }).click();
  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(summary.getByText("Workout ended.")).toBeVisible();
  await expect(summary.getByLabel("Duration 1:03:12")).toBeVisible();
  await expect(summary.getByText(/You worked out for/i)).toHaveCount(0);

  // Return home, reload -> no active workout resurrected; Recent opens saved summary.
  await summary.getByRole("button", { name: "Back to home" }).click();
  await page.reload();
  await expect(page.getByText("ACTIVE WORKOUT")).toHaveCount(0);
  const recentBtn = page
    .locator(".workout-home .row-list button")
    .filter({ hasText: "Strength Training" });
  await expect(recentBtn).toContainText("1:03:12");
  await recentBtn.click();
  await expect(
    page
      .getByRole("region", { name: "Workout summary" })
      .getByLabel("Duration 1:03:12"),
  ).toBeVisible();
  expect(await stored(page, KEYS.active)).toBeNull();
});

test("existing active planned or legacy workout prevents starting a second session", async ({
  page,
}) => {
  const first = mondayExample();
  const second: PlannedWorkout = {
    ...newPlannedWorkout(2),
    id: "pw_second",
    name: "Tuesday Mobility",
    blocks: [],
  };
  const legacy = saveDraft(
    [],
    { ...newDraft("superset", seedLibrary(1)), name: "Legacy Push" },
    seedLibrary(1),
    1,
    "new",
  ).template;
  await seed(page, {
    [KEYS.planned]: envelope([first, second]),
    [KEYS.templates]: envelope([legacy]),
    [KEYS.schedule]: envelope({
      days: {
        mon: { status: "active", workoutId: first.id },
        tue: { status: "active", workoutId: second.id },
      },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  // Start first planned workout, navigate to second workout's review, try Start.
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("button", { name: "‹ Workout home" }).click();
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: "View Tuesday Mobility" }).click();
  await page.getByRole("button", { name: "Start workout" }).click();

  // Returned to existing active session with brief explanation.
  const active = page.getByRole("region", { name: "Active workout" });
  await expect(
    active.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Returned to your active workout",
  );
  await active.getByRole("button", { name: "End workout" }).click();
  await page.getByRole("button", { name: "Back to home" }).click();

  // Start a legacy template, navigate home, try starting Today's planned workout.
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: "Start Legacy Push" }).click();
  await page.getByRole("button", { name: "‹ Workout home" }).click();
  await page.getByRole("button", { name: "Start workout" }).click();

  await expect(
    page.getByRole("heading", { name: "Legacy Push" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Returned to your active workout (“Legacy Push”)",
  );
  expect((await stored(page, KEYS.active)).name).toBe("Legacy Push");
});

test("cross-tab start and end stay consistent without duplicate history", async ({
  context,
}) => {
  const w = mondayExample();
  const page1 = await context.newPage();
  await page1.clock.setFixedTime(MONDAY);
  await seed(page1, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page1.goto("/");
  const page2 = await context.newPage();
  await page2.clock.setFixedTime(MONDAY);
  await page2.goto("/");

  // Start in tab 1 -> tab 2 reflects the active workout without starting a second.
  await page1.getByRole("button", { name: "Start workout" }).click();
  await expect(
    page1.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
  await expect(page2.getByText("ACTIVE WORKOUT")).toBeVisible();
  await page2.getByRole("button", { name: "Resume workout" }).click();
  await expect(
    page2.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();

  // End in tab 2 -> tab 1 drops out of contradictory active state; 1 history entry.
  await page2.getByRole("button", { name: "End workout" }).click();
  await expect(
    page2.getByRole("region", { name: "Workout summary" }),
  ).toBeVisible();
  await expect(
    page1.getByRole("region", { name: "Active workout" }),
  ).toHaveCount(0);
  expect(await stored(page1, KEYS.active)).toBeNull();
  expect(await stored(page1, KEYS.history)).toHaveLength(1);
});

test("start failure does not appear started; failed End keeps stop time on Retry", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  // Fail Start persistence.
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    const win = window as unknown as {
      failKey: string | null;
      restore: () => void;
    };
    win.failKey = "loaded.workout.activeSession.v1";
    win.restore = () => {
      win.failKey = null;
      Storage.prototype.setItem = orig;
    };
    Storage.prototype.setItem = function (key: string, value: string) {
      if (win.failKey && key === win.failKey)
        throw new DOMException("full", "QuotaExceededError");
      return orig.call(this, key, value);
    };
  });

  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not start");
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toHaveCount(0);
  expect(await stored(page, KEYS.active)).toBeNull();

  // Allow Start, advance 2m 15s, then fail End persistence on history write.
  await page.evaluate(() => {
    (window as unknown as { failKey: string | null }).failKey = null;
  });
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.clock.fastForward("02:15");
  await expect(page.getByRole("timer")).toHaveText("02:15");

  await page.evaluate(() => {
    (window as unknown as { failKey: string | null }).failKey =
      "loaded.workout.history.v1";
  });
  await page.getByRole("button", { name: "End workout" }).click();
  // Must NOT claim completion yet; timer freezes at 02:15 with Retry offered.
  await expect(
    page.getByRole("region", { name: "Workout summary" }),
  ).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveText("02:15");
  await expect(page.locator(".end-retry-box")).toContainText(
    "stop time is kept",
  );

  // Advance 5 more minutes before Retry -> duration must NOT extend!
  await page.clock.fastForward("05:00");
  await expect(page.getByRole("timer")).toHaveText("02:15");

  await page.evaluate(() => {
    (window as unknown as { restore: () => void }).restore();
  });
  await page
    .locator(".end-retry-box")
    .getByRole("button", { name: "Retry" })
    .click();

  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(summary.getByText("Workout ended.")).toBeVisible();
  await expect(summary.getByLabel("Duration 02:15")).toBeVisible();
  expect(await stored(page, KEYS.active)).toBeNull();
  expect(await stored(page, KEYS.history)).toHaveLength(1);
});

test("later workout edits and exercise renames leave session snapshots unchanged", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: "Start workout" }).click();
  await page.clock.fastForward("01:10");
  await page.getByRole("button", { name: "‹ Workout home" }).click();

  // Rename Military Press in the exercise library.
  await page.getByRole("button", { name: /Exercise library/ }).click();
  const dialog = page.getByRole("dialog", { name: "Exercise library" });
  await dialog.getByLabel("Search exercises").fill("Military Press");
  await dialog.getByRole("button", { name: "Edit Military Press" }).click();
  await dialog.getByLabel("Name").fill("Strict Press");
  await dialog.getByRole("button", { name: "Save exercise" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();

  // Edit the reusable planned workout's name while session is active.
  await page.getByRole("button", { name: "View workout" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Workout name").fill("Edited Strength Plan");
  await page.getByRole("button", { name: "Save changes" }).click();

  // Resume active workout: snapshot retains original workout name and exercise name.
  await page.getByRole("button", { name: "Resume workout" }).click();
  const active = page.getByRole("region", { name: "Active workout" });
  await expect(
    active.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await active.getByRole("button", { name: /^Workout plan/ }).click();
  await expect(active.getByText("Military Press")).toBeVisible();
  await expect(active.getByText("Strict Press")).toHaveCount(0);

  // End and verify completed history summary keeps original snapshot across reload.
  await active.getByRole("button", { name: "End workout" }).click();
  await page.getByRole("button", { name: "Back to home" }).click();
  await page.reload();
  await page
    .locator(".workout-home .row-list button")
    .filter({ hasText: "Strength Training" })
    .click();
  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(
    summary.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(summary.getByText("Military Press")).toBeVisible();
  await expect(summary.getByText("Strict Press")).toHaveCount(0);
});

test("fullscreen stage acquires Screen Wake Lock and switches animated gradient themes", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.addInitScript(() => {
    const tracker = { requested: 0, released: 0 };
    (window as unknown as { __wake: typeof tracker }).__wake = tracker;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          tracker.requested += 1;
          return {
            released: false,
            release: async () => {
              tracker.released += 1;
            },
            addEventListener: () => {},
            removeEventListener: () => {},
          };
        },
      },
    });
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: "Start workout" }).click();
  const stage = page.getByRole("region", { name: "Active workout" });
  await expect(stage.getByText("Screen awake")).toBeVisible();
  await expect(stage).toHaveAttribute("data-aura", "volt");

  // Cycle animated gradient themes.
  await stage.getByRole("button", { name: /Gradient theme: Volt/ }).click();
  await expect(stage).toHaveAttribute("data-aura", "pulse");
  await stage.getByRole("button", { name: /Gradient theme: Pulse/ }).click();
  await expect(stage).toHaveAttribute("data-aura", "ember");

  // Ending releases wake lock cleanly.
  await stage.getByRole("button", { name: "End workout" }).click();
  const wakeStats = await page.evaluate(
    () =>
      (window as unknown as { __wake: { requested: number; released: number } })
        .__wake,
  );
  expect(wakeStats.requested).toBeGreaterThanOrEqual(1);
  expect(wakeStats.released).toBeGreaterThanOrEqual(1);
});

test("multi-circuit timers, header rounds, auto theme cycling, giant timer, and auto-clearing toast", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const base = mondayExample();
  const workout: PlannedWorkout = {
    ...base,
    id: "pw_circuits_track",
    name: "Fight & Strength",
    blocks: [
      { ...base.blocks[0], id: "blk_kickpads", name: "Kick pads" },
      { ...base.blocks[1], id: "blk_legs", name: "Legs" },
    ],
  };
  await seed(page, {
    [KEYS.planned]: envelope([workout]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: workout.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  // --- Run 1: baseline (Kick pads 15:00 / 3 rounds, Legs 12:00 / 2 rounds) ---
  await page.getByRole("button", { name: "Start workout" }).click();
  const stage = page.getByRole("region", { name: "Active workout" });
  const circuitCard = stage.getByLabel("Current circuit");

  // Active clock is bumped +20% larger for easy distance reading.
  const timerFontSize = await stage
    .getByRole("timer")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(timerFontSize).toBeGreaterThanOrEqual(170);

  // Rounds stepper lives directly inside the Circuit header (no separate bulky row).
  await expect(
    circuitCard.locator(".chrono-circuit-head .circuit-stepper"),
  ).toBeVisible();
  await expect(stage).toHaveAttribute("data-aura", "volt");
  await expect(stage.getByTestId("circuit-timer")).toHaveText("00:00");
  await expect(circuitCard.getByLabel("Rounds completed: 0")).toBeVisible();

  await page.clock.fastForward("15:00");
  const addKickRound = circuitCard.getByRole("button", {
    name: "Add round for Kick pads",
  });
  await addKickRound.click();
  await addKickRound.click();
  await addKickRound.click();
  await expect(circuitCard.getByLabel("Rounds completed: 3")).toBeVisible();
  await expect(stage.getByTestId("circuit-timer")).toHaveText("15:00");

  // Advancing to Next circuit automatically cycles the background theme and starts its own timer.
  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(stage).toHaveAttribute("data-aura", "pulse");
  await expect(circuitCard.getByText("CIRCUIT 2 OF 2")).toBeVisible();
  await expect(stage.getByRole("timer")).toHaveText("15:00");
  await expect(stage.getByTestId("circuit-timer")).toHaveText("00:00");

  await page.clock.fastForward("12:00");
  const addLegRound = circuitCard.getByRole("button", {
    name: "Add round for Legs",
  });
  await addLegRound.click();
  await addLegRound.click();
  await expect(stage.getByTestId("circuit-timer")).toHaveText("12:00");
  await expect(stage.getByRole("timer")).toHaveText("27:00");

  await stage.getByRole("button", { name: "End workout" }).click();
  const summary1 = page.getByRole("region", { name: "Workout summary" });
  const breakdown1 = summary1.getByLabel("Circuit breakdown");
  await expect(breakdown1).toContainText("Kick pads");
  await expect(breakdown1).toContainText("15:00");
  await expect(breakdown1).toContainText("3 rounds");
  await expect(breakdown1).toContainText("Legs");
  await expect(breakdown1).toContainText("12:00");
  await expect(breakdown1).toContainText("2 rounds");
  await summary1.getByRole("button", { name: "Back to home" }).click();

  // --- Run 2: standard workout -> longer on Kick pads (18:00 = strong), shorter on Legs (08:00 = push) ---
  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Start workout" }).click();
  const toast = stage.getByRole("button", { name: "Circuit pace insight" });
  await expect(toast).toContainText(
    "Last time: 15:00 · 3 rounds — aim to match or stay with it longer",
  );
  // Toast auto-clears after 6 seconds so it never stays pinned on screen!
  await page.clock.fastForward("00:07");
  await expect(toast).toHaveCount(0);

  await page.clock.fastForward("17:53");
  await circuitCard
    .getByRole("button", { name: "Add round for Kick pads" })
    .click();
  await circuitCard
    .getByRole("button", { name: "Add round for Kick pads" })
    .click();
  await circuitCard
    .getByRole("button", { name: "Add round for Kick pads" })
    .click();

  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(stage).toHaveAttribute("data-aura", "pulse");
  await page.clock.fastForward("08:00");
  await circuitCard.getByRole("button", { name: "Add round for Legs" }).click();
  await circuitCard.getByRole("button", { name: "Add round for Legs" }).click();

  await stage.getByRole("button", { name: "End workout" }).click();
  const summary2 = page.getByRole("region", { name: "Workout summary" });
  const insights2 = summary2.getByLabel("Pace insights");
  await expect(insights2).toContainText(
    "Stayed longer on Kick pads (18:00 vs 15:00",
  );
  await expect(insights2).toContainText(
    "Legs was shorter (8:00 vs 12:00 last time) — try staying with it longer",
  );
  await summary2.getByRole("button", { name: "Back to home" }).click();

  // --- Run 3: toast clearly says HOW to improve (stay longer on Legs!) ---
  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(toast).toContainText("match it or stay even longer!");
  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(toast).toContainText(
    "Last time was 8:00 (4:00 shorter than 12:00) — stay with it longer today!",
  );
});

test("optional exercise timer tracks Kicks on pads 120 reps and compares performance in fullscreen celebration review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const base = mondayExample();
  const cardio = base.blocks[2];
  if (cardio.kind !== "cardio") throw new Error("expected cardio block");
  const workout: PlannedWorkout = {
    ...base,
    id: "pw_kicks_timed",
    name: "Pad Conditioning",
    blocks: [
      {
        ...cardio,
        id: "blk_pads",
        name: "Pad work",
        items: [
          {
            ...cardio.items[0],
            id: "item_kicks_120",
            name: "Kicks on pads",
            target: { kind: "reps", reps: 120 },
          },
        ],
      },
    ],
  };
  await seed(page, {
    [KEYS.planned]: envelope([workout]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: workout.id } },
    }),
  });
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  // Enable "Add timer" on Kicks on pads inside the workout editor.
  await page.getByRole("button", { name: "View workout" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: /^Kicks on pads:/ }).click();
  const toggle = page.getByRole("switch", {
    name: "Add timer for Kicks on pads",
  });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Save changes" }).click();

  // --- Week 1: complete 120 kicks in 15:00 ---
  await page.getByRole("button", { name: "Start workout" }).click();
  const stage = page.getByRole("region", { name: "Active workout" });
  await stage
    .getByRole("button", { name: "Start timer for Kicks on pads" })
    .click();
  await page.clock.fastForward("15:00");
  await stage
    .getByRole("button", { name: "Stop timer for Kicks on pads" })
    .click();
  await expect(stage.getByLabel("Kicks on pads timer 15:00")).toBeVisible();
  await stage.getByRole("button", { name: "End workout" }).click();

  // Review is fullscreen with celebration particles, clock, timed breakdown, and no Planned outline.
  const summary1 = page.getByRole("region", { name: "Workout summary" });
  const sumBox = (await summary1.boundingBox())!;
  expect(sumBox.width).toBe(1366);
  expect(sumBox.height).toBe(768);
  await expect(summary1.locator(".summary-particle")).toHaveCount(18);
  await expect(summary1.getByLabel("Duration 15:00")).toBeVisible();
  await expect(summary1.getByText(/You worked out for/i)).toHaveCount(0);
  await expect(summary1.getByText("PLANNED OUTLINE")).toHaveCount(0);
  await expect(summary1.getByLabel("Timed exercises")).toContainText(
    "Kicks on pads · 120 reps",
  );
  await expect(summary1.getByLabel("Timed exercises")).toContainText(
    "Baseline set",
  );
  await summary1.getByRole("button", { name: "Back to home" }).click();

  // --- Week 2: faster by 2 minutes (13:00 vs 15:00) ---
  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(stage.getByLabel("Current circuit")).toContainText("Beat 15:00");
  await stage
    .getByRole("button", { name: "Start timer for Kicks on pads" })
    .click();
  await page.clock.fastForward("13:00");
  await stage
    .getByRole("button", { name: "Stop timer for Kicks on pads" })
    .click();
  await stage.getByRole("button", { name: "End workout" }).click();

  const summary2 = page.getByRole("region", { name: "Workout summary" });
  await expect(summary2.getByLabel("Timed exercises")).toContainText(
    "You improved your time by 2 minutes!",
  );
  await summary2.getByRole("button", { name: "Back to home" }).click();

  // --- Week 3: almost a full minute behind last week (13:52 vs 13:00) ---
  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Start workout" }).click();
  await stage
    .getByRole("button", { name: "Start timer for Kicks on pads" })
    .click();
  await page.clock.fastForward("13:52");
  await stage
    .getByRole("button", { name: "Stop timer for Kicks on pads" })
    .click();
  await stage.getByRole("button", { name: "End workout" }).click();

  const summary3 = page.getByRole("region", { name: "Workout summary" });
  await expect(summary3.getByLabel("Timed exercises")).toContainText(
    "You were almost a full minute behind last time's performance",
  );
});

test("Design new opens Circuit/Exercises/Cardio/Mobility editor with Timed workout option", async ({
  page,
}) => {
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: "Design new" }).click();
  const editor = page.getByRole("region", { name: "Workout editor" });
  await expect(editor).toBeVisible();
  for (const label of [
    "＋ Circuit",
    "＋ Exercises",
    "＋ Cardio",
    "＋ Mobility",
  ]) {
    await expect(editor.getByRole("button", { name: label })).toBeVisible();
  }

  await editor.getByLabel("Workout name").fill("Timed Conditioning");
  await editor.getByRole("switch", { name: /Timed workout/ }).click();
  await editor.getByLabel("Workout target minutes").fill("20");
  await editor.getByRole("button", { name: "＋ Cardio" }).click();
  await editor.getByRole("button", { name: "Save workout" }).click();

  await expect(
    page.getByRole("heading", { name: "Timed Conditioning" }),
  ).toBeVisible();
  await expect(page.getByText(/Timed challenge · Target 20 min/)).toBeVisible();
});

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [844, 390],
  [1366, 768],
  [1440, 900],
]) {
  test(`active planned workout pins timer and End button at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const w = longWorkout();
    await seed(page, {
      [KEYS.planned]: envelope([w]),
      [KEYS.schedule]: envelope({
        days: { mon: { status: "active", workoutId: w.id } },
      }),
    });
    await page.clock.install({ time: MONDAY });
    await page.clock.pauseAt(MONDAY);
    await page.goto("/");

    await inViewport(
      page.getByRole("button", { name: "Start workout" }),
      height,
    );
    await page.getByRole("button", { name: "Start workout" }).click();
    await expectFits(page, "active planned fullscreen", width, height);

    // Stage fills the entire viewport edge-to-edge.
    const stageBox = (await page
      .getByRole("region", { name: "Active workout" })
      .boundingBox())!;
    expect(stageBox.width).toBe(width);
    expect(stageBox.height).toBe(height);

    const timer = page.getByRole("timer");
    const endBtn = page.getByRole("button", { name: "End workout" });
    const homeBtn = page.getByRole("button", { name: "‹ Workout home" });
    await inViewport(timer, height);
    await inViewport(endBtn, height);
    await inViewport(homeBtn, height);

    // Open Workout plan drawer and scroll inside it; timer and End stay pinned!
    await page.getByRole("button", { name: /^Workout plan/ }).click();
    await expectFits(page, "active planned with plan open", width, height);
    const scroller = page
      .getByLabel("Workout reference")
      .locator(".planned-active-scroll");
    const scrollInfo = await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
      };
    });
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight);
    expect(scrollInfo.scrollTop).toBeGreaterThan(0);
    await inViewport(timer, height);
    await inViewport(endBtn, height);
    await expectFits(page, "active planned scrolled", width, height);

    // End and verify summary fits with Back to home visible.
    await page.clock.fastForward("38:12");
    await endBtn.click();
    await expectFits(page, "planned summary", width, height);
    await inViewport(
      page.getByRole("button", { name: "Back to home" }),
      height,
    );
  });
}
