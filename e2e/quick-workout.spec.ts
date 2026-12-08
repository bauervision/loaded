import { test, expect, type Page } from "@playwright/test";

const KEYS = {
  planned: "loaded.workout.plannedWorkouts.v1",
  active: "loaded.workout.activeSession.v1",
  history: "loaded.workout.history.v1",
};

const stored = (page: Page, key: string) =>
  page.evaluate((k) => {
    const raw = localStorage.getItem(k);
    return raw === null ? null : JSON.parse(raw).data;
  }, key);

const MONDAY = new Date(2026, 10, 16, 9, 0);

test("generate Mobility: 3 circuits with [3, 2, 2] exercises, step via Next circuit, and save", async ({
  page,
}) => {
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: /Quick workout/ }).click();
  const dialog = page.getByRole("dialog", { name: "Quick workout" });
  await expect(dialog).toBeVisible();

  // Pick Mobility -> defaults to 2 distinct circuits of 3 exercises each.
  await dialog.getByRole("button", { name: "Mobility", exact: true }).click();
  await expect(
    dialog.getByRole("heading", { name: "Mobility: 2 circuits" }),
  ).toBeVisible();
  await expect(dialog.locator(".quick-circuit-card")).toHaveCount(2);

  // Set 3 circuits and customize per-circuit counts to [3, 2, 2].
  await dialog
    .getByRole("group", { name: "Circuit presets" })
    .getByRole("button", { name: "3", exact: true })
    .click();
  await expect(
    dialog.getByRole("heading", { name: "Mobility: 3 circuits" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Fewer exercises in Circuit 2" })
    .click();
  await dialog
    .getByRole("button", { name: "Fewer exercises in Circuit 3" })
    .click();

  await expect(
    dialog.locator(".quick-circuit-card").nth(0).locator(".quick-items li"),
  ).toHaveCount(3);
  await expect(
    dialog.locator(".quick-circuit-card").nth(1).locator(".quick-items li"),
  ).toHaveCount(2);
  await expect(
    dialog.locator(".quick-circuit-card").nth(2).locator(".quick-items li"),
  ).toHaveCount(2);

  // Shuffle keeps custom [3, 2, 2] per-circuit sizes.
  await dialog.getByRole("button", { name: "Shuffle exercises" }).click();
  await expect(
    dialog.locator(".quick-circuit-card").nth(1).locator(".quick-items li"),
  ).toHaveCount(2);

  // Kick it off right away; not saved yet.
  await dialog.getByRole("button", { name: "Start workout" }).click();
  const stage = page.getByRole("region", { name: "Active workout" });
  await expect(
    stage.getByRole("heading", { name: "Mobility: 3 circuits" }),
  ).toBeVisible();
  expect(await stored(page, KEYS.planned)).toBeNull();

  // Current circuit card shows Circuit 1 of 3 with 3 exercises and Next circuit button.
  const circuitCard = stage.getByLabel("Current circuit");
  await expect(circuitCard.getByText("CIRCUIT 1 OF 3")).toBeVisible();
  await expect(circuitCard.locator(".chrono-circuit-items li")).toHaveCount(3);
  const c1First = await circuitCard
    .locator(".chrono-circuit-items strong")
    .first()
    .textContent();

  // Advance manually on user's time to Circuit 2 -> shows 2 exercises; survives reload.
  await page.clock.fastForward("04:00");
  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(circuitCard.getByText("CIRCUIT 2 OF 3")).toBeVisible();
  await expect(circuitCard.locator(".chrono-circuit-items li")).toHaveCount(2);
  const c2First = await circuitCard
    .locator(".chrono-circuit-items strong")
    .first()
    .textContent();
  expect(c2First).not.toBe(c1First);

  await page.reload();
  await expect(
    page.getByLabel("Current circuit").getByText("CIRCUIT 2 OF 3"),
  ).toBeVisible();

  // Advance to Circuit 3 -> shows Final circuit badge and Prev button.
  await page
    .getByLabel("Current circuit")
    .getByRole("button", { name: /Next circuit/ })
    .click();
  await expect(
    page.getByLabel("Current circuit").getByText("CIRCUIT 3 OF 3"),
  ).toBeVisible();
  await expect(
    page.getByLabel("Current circuit").getByText("Final circuit"),
  ).toBeVisible();

  // End workout and save it with a custom name.
  await page.clock.fastForward("04:30");
  await stage.getByRole("button", { name: "End workout" }).click();
  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(summary.getByText("Workout ended.")).toBeVisible();
  await expect(
    summary.getByText("You worked out for 8 minutes, 30 seconds."),
  ).toBeVisible();

  await summary.getByLabel("Save to your workouts").fill("Evening Mobility");
  await summary.getByRole("button", { name: "Save workout" }).click();
  await expect(summary.getByText("SAVED WORKOUT")).toBeVisible();

  const savedPlanned = await stored(page, KEYS.planned);
  expect(savedPlanned).toHaveLength(1);
  expect(savedPlanned[0].name).toBe("Evening Mobility");
  expect(
    savedPlanned[0].blocks.map((b: { items: unknown[] }) => b.items.length),
  ).toEqual([3, 2, 2]);
});

test("skipping save keeps planned workouts clean, and Recent still lets you save later", async ({
  page,
}) => {
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: /Quick workout/ }).click();
  const dialog = page.getByRole("dialog", { name: "Quick workout" });
  await dialog.getByRole("button", { name: "Strength", exact: true }).click();
  await dialog.getByRole("button", { name: "Start workout" }).click();

  await page.clock.fastForward("03:15");
  await page.getByRole("button", { name: "End workout" }).click();
  await page.getByRole("button", { name: "Back to home" }).click();

  expect(await stored(page, KEYS.planned)).toBeNull();
  const recentBtn = page
    .locator(".workout-home .row-list button")
    .filter({ hasText: "Strength: 2 circuits" });
  await expect(recentBtn).toContainText("03:15");

  await recentBtn.click();
  const summary = page.getByRole("region", { name: "Workout summary" });
  await summary.getByRole("button", { name: "Save workout" }).click();
  expect(await stored(page, KEYS.planned)).toHaveLength(1);
});

test("locking circuits freezes them while shuffling only unlocked circuits", async ({
  page,
}) => {
  await page.clock.pauseAt(MONDAY);
  await page.goto("/");

  await page.getByRole("button", { name: /Quick workout/ }).click();
  const dialog = page.getByRole("dialog", { name: "Quick workout" });
  await expect(dialog).toBeVisible();

  // Strength has 21 seed exercises; pick 3 circuits with [3, 2, 2].
  await dialog.getByRole("button", { name: "Strength", exact: true }).click();
  await dialog
    .getByRole("group", { name: "Circuit presets" })
    .getByRole("button", { name: "3", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Fewer exercises in Circuit 2" })
    .click();
  await dialog
    .getByRole("button", { name: "Fewer exercises in Circuit 3" })
    .click();

  const circuitExercises = (idx: number) =>
    dialog
      .locator(".quick-circuit-card")
      .nth(idx)
      .locator(".quick-items li > span")
      .allTextContents();

  const c1Initial = await circuitExercises(0);
  const c2Initial = await circuitExercises(1);
  const c3Initial = await circuitExercises(2);

  // Lock Circuit 1 -> its stepper disables and Shuffle only changes Circuits 2 & 3.
  const lock1 = dialog.getByRole("button", { name: "Lock Circuit 1" });
  await lock1.click();
  await expect(
    dialog.getByRole("button", { name: "Unlock Circuit 1" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("CIRCUITS · 1 LOCKED")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Fewer exercises in Circuit 1" }),
  ).toBeDisabled();

  const shuffleBtn = dialog.getByRole("button", { name: "Shuffle exercises" });
  await shuffleBtn.click();

  expect(await circuitExercises(0)).toEqual(c1Initial);
  const c2After1 = await circuitExercises(1);
  const c3After1 = await circuitExercises(2);
  expect(c2After1).toHaveLength(2);
  expect(c3After1).toHaveLength(2);
  expect(c2After1).not.toEqual(c2Initial);
  expect(c3After1).not.toEqual(c3Initial);

  // Now also lock Circuit 3 -> Shuffle only changes Circuit 2.
  await dialog.getByRole("button", { name: "Lock Circuit 3" }).click();
  await expect(dialog.getByText("CIRCUITS · 2 LOCKED")).toBeVisible();
  await shuffleBtn.click();

  expect(await circuitExercises(0)).toEqual(c1Initial);
  expect(await circuitExercises(2)).toEqual(c3After1);
  const c2After2 = await circuitExercises(1);
  expect(c2After2).toHaveLength(2);
  expect(c2After2).not.toEqual(c2After1);

  // Lock Circuit 2 too -> Shuffle disables cleanly.
  await dialog.getByRole("button", { name: "Lock Circuit 2" }).click();
  await expect(dialog.getByText("CIRCUITS · ALL LOCKED")).toBeVisible();
  await expect(shuffleBtn).toBeDisabled();

  // Start workout -> active stage has the exact locked exercises across all 3 circuits!
  await dialog.getByRole("button", { name: "Start workout" }).click();
  const circuitCard = page.getByLabel("Current circuit");
  await expect(circuitCard.locator(".chrono-circuit-items strong")).toHaveText(
    c1Initial,
  );
  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(circuitCard.locator(".chrono-circuit-items strong")).toHaveText(
    c2After2,
  );
  await circuitCard.getByRole("button", { name: /Next circuit/ }).click();
  await expect(circuitCard.locator(".chrono-circuit-items strong")).toHaveText(
    c3After1,
  );
});

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [1366, 768],
]) {
  test(`Quick workout sheet and active Current Circuit fit ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.pauseAt(MONDAY);
    await page.goto("/");

    await page.getByRole("button", { name: /Quick workout/ }).click();
    const dialog = page.getByRole("dialog", { name: "Quick workout" });
    await expect(dialog).toBeVisible();
    const dialogOverflow = await dialog.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    );
    expect(dialogOverflow).toBeLessThanOrEqual(0);
    for (const btn of await dialog.getByRole("button").all()) {
      if (!(await btn.isVisible())) continue;
      const box = (await btn.boundingBox())!;
      if (box.y + box.height < 0 || box.y > height) continue;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }

    await dialog.getByRole("button", { name: "Start workout" }).click();
    const dims = await page.evaluate(() => ({
      w: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
    }));
    expect(dims.w).toBeLessThanOrEqual(width);
    expect(dims.h).toBeLessThanOrEqual(height);
    for (const locator of [
      page.getByRole("timer"),
      page.getByRole("button", { name: /Next circuit/ }),
      page.getByRole("button", { name: "End workout" }),
    ]) {
      const box = (await locator.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
  });
}
