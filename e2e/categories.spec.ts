import { test, expect, type Locator, type Page } from "@playwright/test";
import { mondayExample } from "../src/workout/fixtures";
import type { PlanItem, PlannedWorkout } from "../src/workout/plan";
import type { Exercise } from "../src/workout/types";

/** Isolated test storage only; written once per test, not on reload. */
const KEYS = {
  exercises: "loaded.workout.exercises.v1",
  planned: "loaded.workout.plannedWorkouts.v1",
  schedule: "loaded.workout.schedule.v1",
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

const picker = (page: Page) =>
  page.getByRole("dialog", { name: "Choose exercise" });
const filter = (page: Page, name: string) =>
  picker(page)
    .getByRole("group", { name: "Filter by category" })
    .getByRole("button", { name, exact: true });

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
  test(`Tuesday's workout with library cardio and mobility at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(MONDAY);
    await page.goto("/");
    const shot = (name: string) =>
      page.screenshot({
        path: `test-results/categories-${name}-${width}x${height}.png`,
      });

    // Plan Tuesday while today is Monday.
    const today = page.getByRole("region", { name: "Today's plan" });
    await today.getByRole("button", { name: "Tuesday", exact: true }).click();
    await today.getByRole("button", { name: "Plan Tuesday" }).click();
    const sheet = page.getByRole("dialog", { name: "Tuesday" });
    await sheet.getByRole("button", { name: "Workout", exact: true }).click();
    await sheet
      .getByRole("button", { name: "＋ Create workout for Tuesday" })
      .click();
    const name = page.getByLabel("Workout name");
    await expect(name).toHaveValue("Tuesday's Circuit");

    // Cardio: the picker opens on Cardio; search finds Kicks on Pads.
    await page.getByRole("button", { name: "＋ Cardio" }).click();
    const cardio = page.locator(".edit-block.kind-cardio");
    await cardio.getByRole("button", { name: "＋ Add activity" }).click();
    await expect(filter(page, "Cardio")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await picker(page).getByLabel("Search exercises").fill("kick");
    await shot("picker-cardio");
    await picker(page)
      .getByRole("button", { name: /^Kicks on Pads/ })
      .click();
    await expect(picker(page)).toBeHidden();
    await cardio.getByLabel("Kicks on Pads target").selectOption("reps");
    await cardio.getByLabel("Kicks on Pads reps").fill("100");

    // Mobility: the picker opens on Mobility; add a hold target.
    await page.getByRole("button", { name: "＋ Mobility" }).click();
    const mobility = page.locator(".edit-block.kind-stretch");
    await mobility.getByRole("button", { name: "＋ Add movement" }).click();
    await expect(filter(page, "Mobility")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await picker(page)
      .getByRole("button", { name: /^Hip Flexor Stretch/ })
      .click();
    await mobility.getByLabel("Hip Flexor Stretch target").selectOption("hold");
    await mobility.getByLabel("Hip Flexor Stretch hold seconds").fill("30");

    // An empty search recovers through New, in the Mobility category.
    await mobility.getByRole("button", { name: "＋ Add movement" }).click();
    await picker(page).getByLabel("Search exercises").fill("Thread the Needle");
    await expect(
      picker(page).getByText(
        "No Mobility exercises match “Thread the Needle”.",
      ),
    ).toBeVisible();
    await shot("picker-empty");
    await picker(page)
      .getByRole("button", {
        name: "＋ Create “Thread the Needle” as Mobility",
      })
      .click();
    await expect(
      picker(page).getByRole("button", { name: "Mobility", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(picker(page).getByLabel("Equipment (optional)")).toHaveValue(
      "None",
    );
    await shot("picker-new");
    await picker(page).getByRole("button", { name: "Add and choose" }).click();
    await expect(picker(page)).toBeHidden();
    await expect(
      mobility.getByRole("button", {
        name: /^Thread the Needle: Target not set/,
      }),
    ).toBeVisible();

    // Block changes never touched the prefilled name; Save is reachable.
    await expect(name).toHaveValue("Tuesday's Circuit");
    await noPageScroll(page, width, height);
    await inViewport(
      page.getByRole("button", { name: "Save workout" }),
      height,
    );
    await shot("editor");
    await page.getByRole("button", { name: "Save workout" }).click();

    const review = page.getByRole("region", {
      name: "Review Tuesday's Circuit",
    });
    await expect(
      review.getByText("On the weekly plan: Tuesday."),
    ).toBeVisible();
    await expect(review.getByText("100 reps")).toBeVisible();
    await expect(review.getByText("Hold 30 s")).toBeVisible();
    await shot("review");

    // Everything survives a reload, with stable library identities.
    await page.reload();
    const [w] = (await stored(page, KEYS.planned)) as PlannedWorkout[];
    expect(w.name).toBe("Tuesday's Circuit");
    expect((await stored(page, KEYS.schedule)).days).toEqual({
      tue: { status: "active", workoutId: w.id },
    });
    const items = w.blocks.flatMap((b): PlanItem[] => b.items);
    expect(items[0]).toMatchObject({
      kind: "cardio",
      name: "Kicks on Pads",
      exercise: { id: "seed_22_kicks-on-pads" },
      target: { kind: "reps", reps: 100 },
    });
    expect(items[1]).toMatchObject({
      kind: "stretch",
      exercise: { id: "seed_32_hip-flexor-stretch" },
      target: { kind: "hold", seconds: 30 },
    });
    const library = (await stored(page, KEYS.exercises)) as Exercise[];
    const custom = library.find((e) => e.name === "Thread the Needle")!;
    expect(custom).toMatchObject({ category: "Mobility", equipment: "None" });
    expect(items[2]).toMatchObject({
      name: "Thread the Needle",
      exercise: { id: custom.id },
      target: { kind: "unset" },
    });
    // Built-ins are not duplicated by reloads.
    expect(library.filter((e) => e.name === "Kicks on Pads")).toHaveLength(1);
  });

  test(`picker controls stay put while results scroll at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.getByRole("button", { name: /^Exercise library ·/ }).click();
    const library = page.getByRole("dialog", { name: "Exercise library" });
    // General browsing starts on All; filters combine with search.
    await expect(
      library.getByRole("button", { name: "All", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const results = library.locator(".library-results");
    const scrolls = await results.evaluate(
      (el) => el.scrollHeight > el.clientHeight,
    );
    expect(scrolls).toBe(true);
    await results.evaluate((el) => (el.scrollTop = el.scrollHeight));
    for (const control of [
      library.getByLabel("Search exercises"),
      library.getByRole("button", { name: "+ New" }),
      library.getByRole("button", { name: "Close" }),
      library.getByRole("button", { name: "Mobility", exact: true }),
    ])
      await inViewport(control, height);
    await noPageScroll(page, width, height);
    for (const button of await library
      .getByRole("group", { name: "Filter by category" })
      .getByRole("button")
      .all()) {
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({
      path: `test-results/categories-library-${width}x${height}.png`,
    });
    await library
      .getByRole("button", { name: "Strength", exact: true })
      .click();
    await library.getByLabel("Search exercises").fill("row");
    const names = await library
      .locator(".exercise-info strong")
      .allTextContents();
    expect(names).toEqual(["Bent-over Row", "Dumbbell Row", "Side Lat Row"]);
    await library.getByRole("button", { name: "All", exact: true }).click();
    await expect(library.getByText("Rowing Machine")).toBeVisible();
    await expect(library.getByText("Cardio · Other").first()).toBeVisible();
  });
}

test("free-text cardio and stretching entries are kept and can be linked", async ({
  page,
}) => {
  const w = mondayExample();
  // Stored by v0.5: free-text names, no library ids.
  const stretch = w.blocks[3];
  if (stretch.kind !== "stretch") throw new Error("fixture");
  stretch.name = "Stretching";
  stretch.items = [
    {
      id: "item_pigeon",
      kind: "stretch",
      name: "Pigeon pose",
      target: { kind: "hold", seconds: 45 },
      notes: "each side",
    },
  ];
  await seed(page, {
    [KEYS.planned]: envelope([w]),
    [KEYS.schedule]: envelope({
      days: { mon: { status: "active", workoutId: w.id } },
    }),
  });
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  await page.getByRole("button", { name: "View workout" }).click();
  const review = page.getByRole("region", { name: "Review Strength Training" });
  await expect(review.getByText("Kicks on pads")).toBeVisible();
  await expect(review.getByText("Pigeon pose")).toBeVisible();
  await review.getByRole("button", { name: "Edit", exact: true }).click();

  // Free text stays editable as typed, with a way into the library.
  const cardio = page.locator(".edit-block.kind-cardio");
  await cardio.locator(".block-toggle").first().click();
  await cardio
    .getByRole("button", { name: "Kicks on pads: 100 reps. Edit targets" })
    .click();
  await expect(cardio.getByLabel("Activity 1 name")).toHaveValue(
    "Kicks on pads",
  );
  await expect(
    cardio.getByText("Typed entry, not linked to the exercise library."),
  ).toBeVisible();
  const mobility = page.locator(".edit-block.kind-stretch");
  await mobility.locator(".block-toggle").first().click();
  await mobility
    .getByRole("button", { name: "Pigeon pose: Hold 45 s. Edit targets" })
    .click();
  await expect(mobility.getByLabel("Movement 1 name")).toHaveValue(
    "Pigeon pose",
  );

  // Link only the cardio entry; its target is kept.
  await cardio
    .getByRole("button", { name: "Choose Kicks on pads from library" })
    .click();
  await expect(filter(page, "Cardio")).toHaveAttribute("aria-pressed", "true");
  await picker(page)
    .getByRole("button", { name: /^Kicks on Pads/ })
    .click();
  await expect(
    cardio.getByRole("button", { name: "Kicks on Pads: change exercise" }),
  ).toBeVisible();
  await expect(cardio.getByLabel("Kicks on Pads reps")).toHaveValue("100");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: "Strength Training" }),
  ).toBeVisible();

  await page.reload();
  const [saved] = (await stored(page, KEYS.planned)) as PlannedWorkout[];
  expect(saved.blocks.map((b) => b.name)).toEqual(w.blocks.map((b) => b.name));
  expect(saved.blocks[2].items[0]).toMatchObject({
    name: "Kicks on Pads",
    exercise: { id: "seed_22_kicks-on-pads" },
    target: { kind: "reps", reps: 100 },
  });
  // The untouched free-text stretch is exactly as stored.
  expect(saved.blocks[3].items).toEqual(stretch.items);
  // Nothing was added to the library by name matching.
  const library = (await stored(page, KEYS.exercises)) as Exercise[];
  expect(library.some((e) => /pigeon/i.test(e.name))).toBe(false);
});

test("legacy exercises without a category appear under Strength", async ({
  page,
}) => {
  const legacy = [
    {
      id: "ex_old",
      name: "Sled Push",
      equipment: "Other",
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  await seed(page, {
    [KEYS.exercises]: envelope(legacy),
    "loaded.workout.meta.v1": envelope({ libraryVersion: 2 }),
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Exercise library ·/ }).click();
  const library = page.getByRole("dialog", { name: "Exercise library" });
  await library.getByRole("button", { name: "Strength", exact: true }).click();
  await expect(library.locator(".exercise-info strong")).toHaveText([
    "Sled Push",
  ]);
  await expect(library.getByText("Strength · Other")).toBeVisible();
  await library.getByRole("button", { name: "Cardio", exact: true }).click();
  await expect(library.getByText("Kicks on Pads")).toBeVisible();
  const stored0 = (await stored(page, KEYS.exercises)) as Exercise[];
  // The legacy record is untouched; starters were added once.
  expect(stored0[0]).toEqual(legacy[0]);
  expect(stored0).toHaveLength(14);
});
