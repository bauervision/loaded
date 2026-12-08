import { test, expect, type Locator, type Page } from "@playwright/test";
import { startSession } from "../src/workout/engine";
import { block, ex, mondayExample, template } from "../src/workout/fixtures";
import type { PlannedWorkout, StrengthItem } from "../src/workout/plan";
import type { Exercise, WorkoutSession } from "../src/workout/types";

/** Isolated test storage only; written once per test, not on reload. */
const KEYS = {
  exercises: "loaded.workout.exercises.v1",
  planned: "loaded.workout.plannedWorkouts.v1",
  schedule: "loaded.workout.schedule.v1",
  history: "loaded.workout.history.v1",
};
const envelope = (data: unknown) =>
  JSON.stringify({ schema: 1, revision: 1, savedAt: 1, data });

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

/** "Push Day" recorded last week with Bench Press. */
function recordedSession(): WorkoutSession {
  const s = startSession(
    template([
      block("b1", 1, [[ex("seed_1_bench-press", "Bench Press"), 8, 185]]),
    ]),
    MONDAY.getTime() - 7 * 864e5,
    "ses_recorded",
  );
  return {
    ...s,
    status: "completed",
    finishedAt: s.startedAt + 1_800_000,
    occurrences: s.occurrences.map((o) => ({
      ...o,
      status: "completed",
      actualReps: 8,
      actualWeight: 185,
      completedAt: s.startedAt + 600_000,
    })),
  };
}

async function inViewport(locator: Locator, height: number) {
  const box = (await locator.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

async function noPageScroll(page: Page, width: number, height: number) {
  const dims = await page.evaluate(() => ({
    w: document.documentElement.scrollWidth,
    h: document.documentElement.scrollHeight,
  }));
  expect(dims.w).toBeLessThanOrEqual(width);
  expect(dims.h).toBeLessThanOrEqual(height);
}

for (const [width, height] of [
  [390, 844],
  [1366, 768],
]) {
  test(`rename from the library and the picker at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const w = mondayExample();
    await seed(page, {
      [KEYS.planned]: envelope([w]),
      [KEYS.schedule]: envelope({
        days: { mon: { status: "active", workoutId: w.id } },
      }),
      [KEYS.history]: envelope([recordedSession()]),
    });
    await page.clock.setFixedTime(MONDAY);
    await page.goto("/");
    const shot = (name: string) =>
      page.screenshot({
        path: `test-results/rename-${name}-${width}x${height}.png`,
      });
    const today = page.getByRole("region", { name: "Today's plan" });
    await expect(today.getByText(/Bench Press/)).toBeVisible();

    // Rename a Strength exercise used by the planned workout.
    await page.getByRole("button", { name: /^Exercise library ·/ }).click();
    const library = page.getByRole("dialog", { name: "Exercise library" });
    await library.getByLabel("Search exercises").fill("bench");
    await library.getByRole("button", { name: "Edit Bench Press" }).click();
    await expect(library.getByLabel("Name")).toHaveValue("Bench Press");
    await expect(
      library.getByRole("button", { name: "Strength", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await library.getByLabel("Name").fill("  Flat Bench Press ");
    await library.getByRole("button", { name: "Save exercise" }).click();
    await expect(library.locator(".library-message")).toHaveText(
      "Saved “Flat Bench Press”.",
    );
    await expect(library.getByLabel("Search exercises")).toHaveValue("bench");
    await expect(library.locator(".exercise-info strong")).toHaveText([
      "Flat Bench Press",
      "Incline Bench Press",
    ]);
    await library.getByRole("button", { name: "Close" }).click();

    // Planned views show the new name at once, without re-saving.
    await expect(today.getByText(/Flat Bench Press/)).toBeVisible();
    await today.getByRole("button", { name: "View workout" }).click();
    const review = page.getByRole("region", {
      name: "Review Strength Training",
    });
    const bench = review.locator(".plan-items > li", {
      hasText: "Flat Bench Press",
    });
    await expect(bench).toContainText("180 → 190 → 200 lb × AMRAP");
    await expect(review.getByText("Bench Press", { exact: true })).toHaveCount(
      0,
    );
    await shot("planned");
    const [plannedNow] = (await stored(page, KEYS.planned)) as PlannedWorkout[];
    expect(
      (plannedNow.blocks[0].items[1] as StrengthItem).exercise,
    ).toMatchObject({ id: "seed_1_bench-press", name: "Bench Press" });

    // Recorded history keeps the name it was performed under.
    await review.getByRole("button", { name: "‹ Today" }).click();
    await page.getByRole("button", { name: /^Push Day/ }).click();
    await expect(page.getByText(/Bench Press/).first()).toBeVisible();
    await expect(page.getByText(/Flat Bench Press/)).toHaveCount(0);
    await shot("history");
    await page.getByRole("button", { name: "Back to Today's Workout" }).click();

    // Edit from an open picker without losing the workout draft.
    await today.getByRole("button", { name: "View workout" }).click();
    await review.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Workout name").fill("Strength Training v2");
    const mobility = page.locator(".edit-block.kind-stretch");
    await mobility.locator(".block-toggle").first().click();
    await mobility.getByRole("button", { name: "＋ Add movement" }).click();
    const picker = page.getByRole("dialog", { name: "Choose exercise" });
    const mobilityFilter = picker.getByRole("button", {
      name: "Mobility",
      exact: true,
    });
    await expect(mobilityFilter).toHaveAttribute("aria-pressed", "true");
    await picker.getByLabel("Search exercises").fill("calf");

    // Edit opens in place; Cancel returns unchanged.
    await picker.getByRole("button", { name: "Edit Calf Stretch" }).click();
    await expect(picker).toBeVisible();
    await expect(picker.getByLabel("Name")).toHaveValue("Calf Stretch");
    await picker.getByLabel("Name").fill("Something Else");
    await picker.getByRole("button", { name: "Cancel" }).click();
    await expect(picker.getByLabel("Search exercises")).toHaveValue("calf");
    await expect(mobilityFilter).toHaveAttribute("aria-pressed", "true");
    await expect(
      picker.getByRole("button", { name: /^Calf Stretch/ }),
    ).toBeVisible();

    // Blank names are refused inline; a rename out of the search explains.
    await picker.getByRole("button", { name: "Edit Calf Stretch" }).click();
    await picker.getByLabel("Name").fill("   ");
    await picker.getByRole("button", { name: "Save exercise" }).click();
    await expect(picker.getByRole("alert")).toHaveText("Name is required");
    await picker.getByLabel("Name").fill("Wall Stretch");
    await shot("picker-edit");
    await picker.getByRole("button", { name: "Save exercise" }).click();
    await expect(picker.locator(".library-message")).toHaveText(
      "Saved “Wall Stretch”. It no longer matches the current search or filter.",
    );
    await expect(picker.getByLabel("Search exercises")).toHaveValue("calf");
    await expect(mobilityFilter).toHaveAttribute("aria-pressed", "true");
    await expect(
      picker.getByRole("button", { name: /^Wall Stretch/ }),
    ).toHaveCount(0);
    for (const control of [
      picker.getByLabel("Search exercises"),
      picker.getByRole("button", { name: "+ New" }),
      picker.getByRole("button", { name: "Close" }),
      mobilityFilter,
    ])
      await inViewport(control, height);
    await noPageScroll(page, width, height);
    await shot("picker-saved");

    // Results recompute with the saved name.
    await picker.getByLabel("Search exercises").fill("wall");
    await expect(
      picker.getByRole("button", { name: "Edit Wall Stretch" }),
    ).toBeVisible();
    const editBox = (await picker
      .getByRole("button", { name: "Edit Wall Stretch" })
      .boundingBox())!;
    expect(editBox.height).toBeGreaterThanOrEqual(44);
    expect(editBox.width).toBeGreaterThanOrEqual(44);
    await picker.getByRole("button", { name: "Close" }).click();

    // Nothing was added; the draft is intact and shows the new name.
    await expect(mobility).toContainText("0 movements");
    await expect(page.getByLabel("Workout name")).toHaveValue(
      "Strength Training v2",
    );
    const circuit = page.locator(".edit-block.kind-circuit");
    await circuit.locator(".block-toggle").first().click();
    await expect(
      circuit.getByRole("button", { name: /^Flat Bench Press: / }),
    ).toBeVisible();
    await inViewport(
      page.getByRole("button", { name: "Save changes" }),
      height,
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByRole("heading", { name: "Strength Training v2" }),
    ).toBeVisible();

    // Names persist across reload; same ids, no duplicate built-ins.
    await page.reload();
    const lib = (await stored(page, KEYS.exercises)) as Exercise[];
    expect(lib).toHaveLength(34);
    expect(lib.find((e) => e.id === "seed_34_calf-stretch")).toMatchObject({
      name: "Wall Stretch",
      category: "Mobility",
      equipment: "None",
    });
    expect(lib.find((e) => e.id === "seed_1_bench-press")!.name).toBe(
      "Flat Bench Press",
    );
    expect(lib.some((e) => e.name === "Calf Stretch")).toBe(false);
    expect(lib.some((e) => e.name === "Bench Press")).toBe(false);
    const history = (await stored(page, KEYS.history)) as WorkoutSession[];
    expect(history[0].occurrences[0].exercise.name).toBe("Bench Press");
  });
}

test("a failed rename keeps the draft and saves on retry", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      const fail = (window as unknown as { failLibrary?: boolean }).failLibrary;
      if (fail && key === "loaded.workout.exercises.v1")
        throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Exercise library ·/ }).click();
  const library = page.getByRole("dialog", { name: "Exercise library" });
  await library.getByRole("button", { name: "Edit Squat" }).click();
  await library.getByLabel("Name").fill("Front Squat");
  await page.evaluate(() => {
    (window as unknown as { failLibrary: boolean }).failLibrary = true;
  });
  await library.getByRole("button", { name: "Save exercise" }).click();
  await expect(library.getByRole("alert")).toContainText(
    "Not saved to this device yet",
  );
  await expect(library.getByLabel("Name")).toHaveValue("Front Squat");
  await page.evaluate(() => {
    (window as unknown as { failLibrary: boolean }).failLibrary = false;
  });
  await library.getByRole("button", { name: "Retry save" }).click();
  await expect(library.locator(".library-message")).toHaveText(
    "Saved “Front Squat”.",
  );
  await page.reload();
  const lib = (await stored(page, KEYS.exercises)) as Exercise[];
  expect(lib.find((e) => e.id === "seed_3_squat")!.name).toBe("Front Squat");
});
