import { test, expect, type Page } from "@playwright/test";
import { seedLibrary } from "../src/workout/library";
import { newDraft, saveDraft, setBlockCount } from "../src/workout/templates";
import { openCalculator } from "./helpers";

const TEMPLATES_KEY = "loaded.workout.templates.v1";

const progress = (page: Page) =>
  page.getByRole("progressbar", { name: "Workout progress" });

/** Seeds a legacy superset/sets template and navigates to its review. */
async function designWorkout(
  page: Page,
  name: string,
  type: "Supersets" | "Sets" = "Supersets",
  supersets = 1,
) {
  const lib = seedLibrary(1);
  let draft = {
    ...newDraft(type === "Sets" ? "sets" : "superset", lib),
    name,
  };
  if (supersets > 1) draft = setBlockCount(draft, supersets, lib);
  const { template } = saveDraft([], draft, lib, Date.now(), "new");
  await page.evaluate(
    ([key, tpl]) => {
      const raw = localStorage.getItem(key);
      const parsed = raw
        ? JSON.parse(raw)
        : { schema: 1, revision: 0, savedAt: 0, data: [] };
      parsed.revision += 1;
      parsed.savedAt = Date.now();
      parsed.data = [...parsed.data, tpl];
      localStorage.setItem(key, JSON.stringify(parsed));
    },
    [TEMPLATES_KEY, template] as const,
  );
  await page.reload();
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: `Open ${name}` }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function startNewWorkout(page: Page, name = "Push Day") {
  await page.goto("/");
  await designWorkout(page, name);
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
}

test("Today's Workout is the default tab; calculator state survives tab switches", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("tab", { name: "Today's Workout" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Design new" })).toBeVisible();
  await openCalculator(page);
  await page.getByRole("button", { name: /Add two 45 pound/ }).click();
  await page.getByRole("button", { name: "Remove mode", exact: true }).click();
  await page.getByRole("tab", { name: "Today's Workout" }).click();
  await expect(page.getByRole("status")).toBeHidden();
  await page.getByRole("tab", { name: "Weight Calculator" }).click();
  await expect(page.getByRole("status")).toHaveText("135lb");
  await expect(
    page.getByRole("button", { name: "Remove mode ON" }),
  ).toBeVisible();
  // Arrow keys move between tabs.
  await page.getByRole("tab", { name: "Weight Calculator" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Today's Workout" }),
  ).toBeFocused();
});

test("library CRUD and exercise selection in the builder", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Exercise library · 34/ }).click();
  const dialog = page.getByRole("dialog", { name: "Exercise library" });
  await dialog.getByRole("button", { name: "+ New" }).click();
  await dialog.getByLabel("Name").fill("Sled Push");
  await dialog.getByLabel("Equipment").selectOption("Other");
  await dialog.getByRole("button", { name: "Add exercise" }).click();
  await dialog.getByRole("button", { name: "Edit Sled Push" }).click();
  await dialog.getByLabel("Name").fill("Heavy Sled Push");
  await dialog.getByRole("button", { name: "Save exercise" }).click();
  await dialog.getByRole("button", { name: "Delete Pull-up" }).click();
  await page
    .getByRole("dialog", { name: "Delete exercise?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(dialog.getByText("Pull-up", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(
    page.getByRole("button", { name: /Exercise library · 34/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Design new" }).click();
  await page.getByRole("button", { name: "＋ Circuit" }).click();
  await page.getByRole("button", { name: "＋ Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Choose exercise" });
  await picker.getByLabel("Search exercises").fill("sled");
  await picker.getByRole("button", { name: /^Heavy Sled Push/ }).click();
  await expect(
    page.getByRole("button", { name: /^Heavy Sled Push:/ }),
  ).toBeVisible();
  // Deleted exercises never seed back after reload.
  await page.reload();
  await page.getByRole("button", { name: /Exercise library/ }).click();
  await expect(page.getByText("Pull-up", { exact: true })).toHaveCount(0);
});

test("builder limits, block navigation, template edit/duplicate/delete", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Starter");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const more = page.getByRole("button", { name: "Increase supersets" });
  for (let i = 0; i < 3; i++) await more.click();
  await expect(more).toBeDisabled();
  await page.getByRole("button", { name: "Edit Superset 3" }).click();
  await page.getByLabel("Superset name").fill("Arms");
  await page.getByRole("button", { name: "Increase rounds" }).click();
  await page.getByRole("button", { name: "Edit Superset 1" }).click();
  await page.getByRole("button", { name: "Edit Arms" }).click();
  await expect(page.getByLabel("Superset name")).toHaveValue("Arms");
  await expect(
    page.getByRole("group", { name: "Rounds" }).locator("output"),
  ).toHaveText("4");
  await page.getByRole("button", { name: "Sets", exact: true }).click();
  const moreSets = page.getByRole("button", { name: "Increase exercises" });
  for (let i = 0; i < 12; i++)
    if (await moreSets.isEnabled()) await moreSets.click();
  await expect(
    page.getByRole("group", { name: "Exercises" }).locator("output"),
  ).toHaveText("10");
  await page.getByLabel("Workout name").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Name your workout")).toBeVisible();
  await page.getByLabel("Workout name").fill("Leg Day");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Leg Day" })).toBeVisible();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Workout name").fill("Leg Day v2");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Leg Day v2" })).toBeVisible();
  await page.getByRole("button", { name: "Duplicate" }).click();
  const rows = page.getByRole("button", { name: /^Open / });
  await expect(rows).toHaveText([/Leg Day v2 \(copy\)/, /Leg Day v2/]);
  await page
    .getByRole("button", { name: "Open Leg Day v2", exact: true })
    .click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("dialog", { name: "Delete workout?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(rows).toHaveText([/Leg Day v2 \(copy\)/]);
});

test("superset execution: set completed, complete round, skip, summary", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Chest", "Supersets", 2);
  await page.getByRole("button", { name: "Start workout" }).click();

  // Default superset 1: Bench Press + Incline Bench Press, 3 rounds.
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(
    "Bench Press",
  );
  await expect(page.getByText("Round 1 of 3")).toBeVisible();
  await expect(page.locator(".up-next")).toContainText("Incline Bench Press");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByLabel("Weight (lb)").fill("135");
  await page.getByRole("button", { name: "Set completed" }).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(
    "Incline Bench Press",
  );

  // Complete round keeps the individually completed bench set.
  await page.getByRole("button", { name: "Complete round" }).click();
  const sheet = page.getByRole("dialog", { name: "Superset 1 · Round 1" });
  await expect(sheet.getByText(/Done · 8 reps · 135 lb/)).toBeVisible();
  await sheet.getByLabel("Incline Bench Press reps").fill("6");
  await sheet.getByLabel("Incline Bench Press weight in pounds").fill("95");
  await sheet.getByRole("button", { name: "Complete round" }).click();
  await expect(page.getByText("Round 2 of 3")).toBeVisible();
  await expect(progress(page)).toHaveAttribute("aria-valuenow", "2");
  // Prefill from the latest recorded performance.
  await expect(page.getByLabel("Weight (lb)")).toHaveValue("135");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("8");

  await page.getByRole("button", { name: "Skip superset" }).click();
  await page
    .getByRole("dialog", { name: "Skip to next superset?" })
    .getByRole("button", { name: "Skip" })
    .click();
  await expect(page.getByText("Superset 2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Skip superset" }).click();
  await page
    .getByRole("dialog", { name: "Skip to next superset?" })
    .getByRole("button", { name: "Skip" })
    .click();

  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(
    summary.getByText("WORKOUT COMPLETE", { exact: false }),
  ).toBeVisible();
  await expect(
    summary.locator("dt", { hasText: "Completed" }).locator("+ dd"),
  ).toHaveText("2");
  await expect(
    summary.locator("dt", { hasText: "Skipped" }).locator("+ dd"),
  ).toHaveText("10");
  await expect(
    summary.locator("dt", { hasText: "Total reps" }).locator("+ dd"),
  ).toHaveText("14");
  await expect(summary.getByText("8 × 135 lb")).toBeVisible();
  await page.getByRole("button", { name: "Back to Today's Workout" }).click();
  await expect(page.getByRole("button", { name: /Chest/ })).toBeVisible();
});

test("standard sets mode repeats the exercise then advances", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Squats", "Sets");
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByText("Set 1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Complete set" }).click();
  await expect(page.getByText("Set 2 of 3")).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(
    "Bench Press",
  );
  await expect(
    page.getByRole("button", { name: "Complete round" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Skip exercise" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Skip" }).click();
  await expect(
    page.getByText("WORKOUT COMPLETE", { exact: false }),
  ).toBeVisible();
});

test("direct numeric input validation", async ({ page }) => {
  await startNewWorkout(page);
  const complete = page.getByRole("button", { name: "Set completed" });
  await page.getByLabel("Weight (lb)").fill("-5");
  await expect(page.getByText("Enter a weight of 0 or more")).toBeVisible();
  await expect(complete).toBeDisabled();
  await page.getByLabel("Weight (lb)").fill("0");
  await page.getByLabel("Reps", { exact: true }).fill("2.5");
  await expect(complete).toBeDisabled();
  await page.getByLabel("Reps", { exact: true }).fill("0");
  await page.getByLabel("Weight (lb)").fill("1205.5");
  await expect(complete).toBeEnabled();
  await page
    .getByRole("button", { name: "Increase weight by 5 pounds" })
    .click();
  await expect(page.getByLabel("Weight (lb)")).toHaveValue("1210.5");
  await page.getByLabel("Reps slider").fill("12");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("12");
});

test("rapid repeated taps record a single completion", async ({ page }) => {
  await startNewWorkout(page);
  await page.getByRole("button", { name: "Set completed" }).evaluate((el) => {
    for (let i = 0; i < 10; i++) (el as HTMLButtonElement).click();
  });
  await expect(progress(page)).toHaveAttribute("aria-valuenow", "1");
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("loaded.workout.activeSession.v1")!),
  );
  expect(
    stored.data.occurrences.filter(
      (o: { status: string }) => o.status === "completed",
    ),
  ).toHaveLength(1);
});

test("active session and timer recover after reload; pause/resume", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-30T09:00:00") });
  await startNewWorkout(page);
  await page.getByRole("button", { name: "Set completed" }).click();
  await page.clock.fastForward("01:05");
  await expect(page.getByRole("timer")).toHaveText("01:05");
  await page.getByRole("button", { name: "Pause timer" }).click();
  await page.clock.fastForward("05:00");
  await expect(page.getByRole("timer")).toHaveText("01:05");
  await page.reload();
  // Reload lands straight back in the active workout with progress intact.
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
  await expect(progress(page)).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByRole("timer")).toHaveText("01:05");
  await page.getByRole("button", { name: "Resume timer" }).click();
  await page.getByRole("button", { name: "Hide timer" }).click();
  await page.clock.fastForward("00:30");
  await page.reload();
  await page.getByRole("button", { name: "Show timer" }).click();
  await expect(page.getByRole("timer")).toHaveText("01:35");
  // Ending early archives the session with its recorded set.
  await page.getByRole("button", { name: "End workout" }).click();
  await page
    .getByRole("dialog", { name: "End workout early?" })
    .getByRole("button", { name: "End workout" })
    .click();
  await expect(page.getByText("ENDED EARLY", { exact: false })).toBeVisible();
  await expect(
    page.locator("dt", { hasText: "Time" }).locator("+ dd"),
  ).toHaveText("01:35");
});

test("resume from home and block starting a second workout", async ({
  page,
}) => {
  await startNewWorkout(page, "Pull Day");
  await page.getByRole("button", { name: "‹ Workout home" }).click();
  await expect(page.getByText("ACTIVE WORKOUT")).toBeVisible();
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: "Start Pull Day" }).click();
  const blocked = page.getByRole("dialog", { name: "Workout in progress" });
  await expect(blocked).toContainText(
    "Finish or end your active workout first",
  );
  await blocked.getByRole("button", { name: "Resume workout" }).click();
  await expect(
    page.getByRole("region", { name: "Active workout" }),
  ).toBeVisible();
});

test("corrupt storage is backed up and reported without breaking the app", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("loaded.workout.templates.v1", "{broken");
      localStorage.setItem(
        "loaded.preferences.v1",
        '{"barEnabled":false,"plateMode":"singles"}',
      );
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("saved workouts");
  const backups = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.includes(".corrupt.")),
  );
  expect(backups).toHaveLength(1);
  await page.getByRole("button", { name: "Design new" }).click();
  await page.getByLabel("Workout name").fill("Fresh Start");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(
    page.getByRole("heading", { name: "Fresh Start" }),
  ).toBeVisible();
  await openCalculator(page);
  await expect(page.getByRole("status")).toHaveText("0lb");
});

test("storage write failures are visible and work stays on screen", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("loaded.workout."))
        throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Design new" }).click();
  await page.getByLabel("Workout name").fill("Unsaved");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.locator(".notices [role='alert']")).toContainText(
    "storage is full",
  );
  await page.getByRole("button", { name: "Dismiss message" }).click();
  await expect(page.locator(".notices [role='alert']")).toHaveCount(0);
});

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [1366, 768],
  [1440, 900],
]) {
  test(`workout views fit ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const checkTargets = async () => {
      for (const button of await page.getByRole("button").all()) {
        if (!(await button.isVisible())) continue;
        const box = await button.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    };
    await checkTargets();
    await page.screenshot({
      path: `test-results/workout-home-${width}x${height}.png`,
    });
    await designWorkout(page, "Viewport Check");
    await page.getByRole("button", { name: "Start workout" }).click();
    // The current exercise and the primary action are visible without scrolling.
    for (const target of [
      page.getByRole("heading", { level: 3 }),
      page.getByRole("button", { name: "Set completed" }),
    ]) {
      const box = await target.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(height);
    }
    await checkTargets();
    await page.screenshot({
      path: `test-results/workout-active-${width}x${height}.png`,
    });
    await page.getByRole("button", { name: "Complete round" }).click();
    await page.screenshot({
      path: `test-results/workout-round-${width}x${height}.png`,
    });
  });
}
