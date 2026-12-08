import { test, expect, type Locator, type Page } from "@playwright/test";
import { mondayExample } from "../src/workout/fixtures";
import { cloneBlock, type PlannedWorkout } from "../src/workout/plan";

const KEYS = {
  planned: "loaded.workout.plannedWorkouts.v1",
  schedule: "loaded.workout.schedule.v1",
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

async function pick(page: Page, name: RegExp) {
  const dialog = page.getByRole("dialog", { name: "Choose exercise" });
  await dialog.getByRole("button", { name }).click();
  await expect(dialog).toBeHidden();
}

async function setTarget(
  item: Locator,
  label: string,
  weight: string | null,
  reps: "fixed" | "amrap",
  count?: string,
) {
  if (weight !== null) {
    await item.getByLabel(`${label} weight`).selectOption("weight");
    await item.getByLabel(`${label} pounds`).fill(weight);
  }
  await item.getByLabel(`${label} reps`).selectOption(reps);
  if (count) await item.getByLabel(`${label} rep count`).fill(count);
}

test("build the example Monday workout, assign it and plan a rest day", async ({
  page,
}) => {
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  const today = page.getByRole("region", { name: "Today's plan" });
  await expect(today.getByText("TODAY · MONDAY")).toBeVisible();
  await expect(
    today.getByRole("heading", { name: "Nothing planned" }),
  ).toBeVisible();
  // Nothing is written to a fresh profile.
  expect(await stored(page, KEYS.schedule)).toBeNull();

  await today.getByRole("button", { name: "Plan Monday" }).click();
  const sheet = page.getByRole("dialog", { name: "Monday" });
  await sheet.getByRole("button", { name: "Workout", exact: true }).click();
  await sheet
    .getByRole("button", { name: "＋ Create workout for Monday" })
    .click();

  await expect(
    page.getByText("Will be planned for Monday when saved."),
  ).toBeVisible();
  await page.getByLabel("Workout name").fill("Strength Training");

  // Strength circuit — 3 rounds.
  await page.getByRole("button", { name: "＋ Circuit" }).click();
  const circuit = page.locator(".edit-block").nth(0);
  await circuit.getByLabel("Block name").fill("Strength circuit");
  await expect(circuit.getByRole("group", { name: "Rounds" })).toContainText(
    "3",
  );
  await circuit.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Military Press/);
  const press = circuit.locator(".edit-item", { hasText: "Military Press" });
  await press.getByRole("button", { name: "＋ Warmup set" }).click();
  await setTarget(press, "Military Press warmup 1", "110", "fixed", "15");
  for (const [round, lb] of [
    [1, "130"],
    [2, "140"],
    [3, "150"],
  ] as const)
    await setTarget(press, `Military Press round ${round}`, lb, "amrap");

  await circuit.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Bench Press/);
  const bench = circuit.locator(".edit-item", { hasText: "Bench Press" });
  await bench.getByRole("button", { name: "＋ Warmup set" }).click();
  await setTarget(bench, "Bench Press warmup 1", "150", "fixed", "20");
  for (const [round, lb] of [
    [1, "180"],
    [2, "190"],
    [3, "200"],
  ] as const)
    await setTarget(bench, `Bench Press round ${round}`, lb, "amrap");

  // Rows and triceps: outlined without targets.
  await circuit.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Bent-over Row/);
  await circuit.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Tricep Pull Down/);

  // Isolation.
  await page.getByRole("button", { name: "＋ Exercises" }).click();
  const isolation = page.locator(".edit-block").nth(1);
  await isolation.getByLabel("Block name").fill("Isolation");
  await isolation.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Rear Delt Extension/);
  await isolation.getByRole("button", { name: "＋ Add exercise" }).click();
  await pick(page, /^Dumbbell Curl/);

  // Cardio: 100 kicks on pads.
  await page.getByRole("button", { name: "＋ Cardio" }).click();
  const cardio = page.locator(".edit-block").nth(2);
  await cardio.getByRole("button", { name: "＋ Add activity" }).click();
  await pick(page, /^Kicks on Pads/);
  await cardio.getByLabel("Kicks on Pads target").selectOption("reps");
  await cardio.getByLabel("Kicks on Pads reps").fill("100");

  // Mobility: library movement with a user-entered hold.
  await page.getByRole("button", { name: "＋ Mobility" }).click();
  const stretch = page.locator(".edit-block").nth(3);
  await stretch.getByRole("button", { name: "＋ Add movement" }).click();
  await pick(page, /^Hamstring Stretch/);
  await stretch.getByLabel("Hamstring Stretch target").selectOption("hold");
  await stretch.getByLabel("Hamstring Stretch hold seconds").fill("45");

  // A chosen but empty target blocks saving instead of inventing a value.
  const rows = circuit.locator(".edit-item", { hasText: "Bent-over Row" });
  await rows.getByLabel("Bent-over Row round 1 reps").selectOption("fixed");
  await expect(rows.getByLabel("Bent-over Row round 1 rep count")).toHaveValue(
    "",
  );
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(
    page.getByText("Fix the highlighted numbers before saving"),
  ).toBeVisible();
  await rows.getByLabel("Bent-over Row round 1 reps").selectOption("unset");

  await page.getByRole("button", { name: "Save workout" }).click();
  const review = page.getByRole("region", { name: "Review Strength Training" });
  await expect(
    review.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(review.getByText("On the weekly plan: Monday.")).toBeVisible();
  await expect(
    review.getByText("Warmup (before round 1)").first(),
  ).toBeVisible();
  await expect(review.getByText("110 lb × 15 reps")).toBeVisible();
  await expect(review.getByText("130 → 140 → 150 lb × AMRAP")).toBeVisible();
  await expect(review.getByText("150 lb × 20 reps")).toBeVisible();
  await expect(review.getByText("180 → 190 → 200 lb × AMRAP")).toBeVisible();
  // Rows, triceps, rear delts and biceps: outlined, no invented targets.
  await expect(review.getByText("Target not set")).toHaveCount(4);
  await expect(review.getByText("100 reps")).toBeVisible();
  await expect(review.getByText("Hold 45 s")).toBeVisible();
  // Planned workouts can now be started from review while keeping Edit available.
  await expect(
    review.getByRole("button", { name: "Start workout" }),
  ).toBeVisible();

  // Rest day for Sunday from the weekly plan.
  await review.getByRole("button", { name: "‹ Weekly plan" }).click();
  await page.getByRole("button", { name: "Sunday: Unplanned. Change" }).click();
  await page
    .getByRole("dialog", { name: "Sunday" })
    .getByRole("button", { name: "Rest" })
    .click();
  await page
    .getByRole("dialog", { name: "Sunday" })
    .getByRole("button", { name: "Done" })
    .click();
  await expect(
    page.getByRole("button", { name: "Sunday: Rest day. Change" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Saturday: Unplanned. Change" }),
  ).toBeVisible();

  // Survives reload; ordering and targets preserved.
  await page.reload();
  const schedule = await stored(page, KEYS.schedule);
  const [workout] = (await stored(page, KEYS.planned)) as PlannedWorkout[];
  expect(schedule.days).toEqual({
    mon: { status: "active", workoutId: workout.id },
    sun: { status: "rest" },
  });
  expect(workout.blocks.map((b) => b.name)).toEqual([
    "Strength circuit",
    "Isolation",
    "Cardio",
    "Mobility",
  ]);
  const items = workout.blocks[0].items.map((x) =>
    x.kind === "strength" ? x.exercise.name : x.name,
  );
  expect(items).toEqual([
    "Military Press",
    "Bench Press",
    "Bent-over Row",
    "Tricep Pull Down",
  ]);
  await expect(
    today.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  await expect(today.getByText(/Strength circuit/)).toBeVisible();

  // Viewing another day never changes the plan.
  await today.getByRole("button", { name: "Sunday" }).click();
  await expect(today.getByText("VIEWING · SUNDAY")).toBeVisible();
  await expect(today.getByRole("heading", { name: "Rest day" })).toBeVisible();
  await today.getByRole("button", { name: "Back to today" }).click();
  await today.getByRole("button", { name: "View workout" }).click();
  await expect(
    page.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();
  expect(await stored(page, KEYS.schedule)).toEqual(schedule);
});

test.describe("local day boundaries", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  test("today follows the device time zone, not UTC", async ({ page }) => {
    await seed(page, {
      [KEYS.schedule]: envelope({
        days: { mon: { status: "rest" } },
      }),
    });
    // 23:30 Monday in Los Angeles is already Tuesday in UTC.
    await page.clock.setFixedTime(new Date("2026-11-17T07:30:00Z"));
    await page.goto("/");
    const today = page.getByRole("region", { name: "Today's plan" });
    await expect(today.getByText("TODAY · MONDAY")).toBeVisible();
    await expect(
      today.getByRole("heading", { name: "Rest day" }),
    ).toBeVisible();
    // Local midnight.
    await page.clock.setFixedTime(new Date("2026-11-17T08:00:00Z"));
    await page.reload();
    await expect(today.getByText("TODAY · TUESDAY")).toBeVisible();
    await expect(
      today.getByRole("heading", { name: "Nothing planned" }),
    ).toBeVisible();
  });
});

test("missing workout references are recoverable", async ({ page }) => {
  await seed(page, {
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: "pw_deleted" } },
    }),
  });
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  const today = page.getByRole("region", { name: "Today's plan" });
  await expect(
    today.getByRole("heading", { name: "Workout missing" }),
  ).toBeVisible();
  await today.getByRole("button", { name: "Fix Monday" }).click();
  const sheet = page.getByRole("dialog", { name: "Monday" });
  await expect(sheet.getByText("is no longer available")).toBeVisible();
  await sheet.getByRole("button", { name: "Rest" }).click();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("button", { name: "Monday: Rest day. Change" }),
  ).toBeVisible();
  expect((await stored(page, KEYS.schedule)).days.mon).toEqual({
    status: "rest",
  });
});

test("reuse across days, separate copy, and delete warnings", async ({
  page,
}) => {
  const w = mondayExample();
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: {
        mon: { status: "active", workoutId: w.id },
        thu: { status: "active", workoutId: w.id },
      },
    }),
  });
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  await page.getByRole("button", { name: "Weekly plan" }).click();
  await page
    .getByRole("button", { name: "Thursday: Strength Training. Change" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Thursday" });
  await expect(sheet.getByText(/Also planned on Monday/)).toBeVisible();
  await sheet
    .getByRole("button", { name: "Use a separate copy on Thursday" })
    .click();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("button", {
      name: "Thursday: Thursday's Circuit. Change",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Monday: Strength Training. Change" }),
  ).toBeVisible();

  // Editing the original shows where it is planned.
  await page.getByRole("button", { name: "‹ Back" }).click();
  await page.getByRole("button", { name: "Open previous" }).click();
  await expect(page.getByText("Planned · 4 blocks").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Delete Strength Training", exact: true })
    .click();
  const confirm = page.getByRole("dialog", { name: "Delete workout?" });
  await expect(confirm).toContainText("It is planned on Monday");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(await stored(page, KEYS.planned)).toHaveLength(2);
});

test("save failures keep edits and offer retry", async ({ page }) => {
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Weekly plan" })
    .or(page.getByRole("button", { name: "Plan Monday" }))
    .first()
    .click();
  const sheet = page.getByRole("dialog", { name: "Monday" });
  await sheet.getByRole("button", { name: "Workout", exact: true }).click();
  await sheet
    .getByRole("button", { name: "＋ Create workout for Monday" })
    .click();
  await page.getByLabel("Workout name").fill("Mobility and Cardio");
  await page.getByRole("button", { name: "＋ Cardio" }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    (window as unknown as { restore: () => void }).restore = () => {
      Storage.prototype.setItem = original;
    };
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("loaded.workout.")) throw new Error("disk full");
      return original.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByText("Not saved to this device yet")).toBeVisible();
  await expect(page.getByLabel("Workout name")).toHaveValue(
    "Mobility and Cardio",
  );
  await page.evaluate(() =>
    (window as unknown as { restore: () => void }).restore(),
  );
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(
    page.getByRole("heading", { name: "Mobility and Cardio" }),
  ).toBeVisible();
  expect(await stored(page, KEYS.planned)).toHaveLength(1);
  expect((await stored(page, KEYS.schedule)).days.mon.status).toBe("active");
});

/** A long workout: the example with its blocks repeated. */
function longWorkout(): PlannedWorkout {
  const w = mondayExample();
  let n = 0;
  const id = (p: string) => `${p}_long${++n}`;
  return {
    ...w,
    name: "Strength Training With A Deliberately Long Workout Title",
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

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [1366, 768],
  [1440, 900],
]) {
  test(`plan views fit ${width}x${height} with a long workout`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const w = longWorkout();
    await seed(page, {
      [KEYS.planned]: envelope([w]),
      [KEYS.schedule]: envelope({
        days: {
          mon: { status: "active", workoutId: w.id },
          sun: { status: "rest" },
        },
      }),
    });
    await page.clock.setFixedTime(MONDAY);
    await page.goto("/");
    const shot = (name: string) =>
      page.screenshot({
        path: `test-results/plan-${name}-${width}x${height}.png`,
      });
    await expectFits(page, "today", width, height);
    await inViewport(
      page.getByRole("tab", { name: "Today's Workout" }),
      height,
    );
    await inViewport(
      page.getByRole("button", { name: "View workout" }),
      height,
    );
    await shot("today");

    await page.getByRole("button", { name: "View workout" }).click();
    await expectFits(page, "review", width, height);
    await inViewport(
      page.getByRole("tab", { name: "Weight Calculator" }),
      height,
    );
    await inViewport(
      page.getByRole("button", { name: "Edit", exact: true }),
      height,
    );
    await shot("review");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    // Expand every block and every item.
    for (;;) {
      const closed = page.locator(
        ".plan-editor .block-toggle[aria-expanded='false']",
      );
      if ((await closed.count()) === 0) break;
      await closed.first().click();
    }
    await expectFits(page, "editor expanded", width, height);
    await inViewport(
      page.getByRole("button", { name: "Save changes" }),
      height,
    );
    await shot("editor");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: w.name })).toBeVisible();

    await page.getByRole("button", { name: "‹ Today" }).click();
    await page.getByRole("button", { name: "Weekly plan" }).click();
    await expectFits(page, "weekly plan", width, height);
    await page.getByRole("button", { name: /^Monday: / }).click();
    await expectFits(page, "day sheet", width, height);
    await inViewport(
      page.getByRole("dialog").getByRole("button", { name: "Done" }),
      height,
    );
    await shot("day");
  });
}
