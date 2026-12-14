import { test, expect, type Page } from "@playwright/test";
import {
  completeOccurrence,
  currentOccurrence,
  skipBlock,
  startSession,
} from "../src/workout/engine";
import { seedLibrary } from "../src/workout/library";
import { newDraft, saveDraft, setBlockCount } from "../src/workout/templates";
import type { Exercise, WorkoutTemplate } from "../src/workout/types";
import { openCalculator } from "./helpers";

const KEYS = {
  exercises: "loaded.workout.exercises.v1",
  templates: "loaded.workout.templates.v1",
  active: "loaded.workout.activeSession.v1",
  history: "loaded.workout.history.v1",
  meta: "loaded.workout.meta.v1",
};
const envelope = (data: unknown) =>
  JSON.stringify({ schema: 1, revision: 1, savedAt: 1, data });

/** Writes storage once per test (not again on reload). */
async function seed(page: Page, entries: Record<string, string>) {
  await page.addInitScript((data) => {
    if (sessionStorage.getItem("seeded")) return;
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    sessionStorage.setItem("seeded", "1");
  }, entries);
}

const stored = (page: Page, key: string) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).data, key);

async function designWorkout(page: Page, name: string, supersets = 1) {
  const lib = seedLibrary(1);
  let draft = { ...newDraft("superset", lib), name };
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
    [KEYS.templates, template] as const,
  );
  await page.reload();
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: `Open ${name}` }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function openSaved(page: Page) {
  await page.getByRole("button", { name: "‹ Saved" }).click();
  await expect(page.getByText("SAVED WORKOUTS")).toBeVisible();
}

test("edit from Saved Workouts: populated builder, one-exercise swap, same ID", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Upper", 2);
  const [original] = await stored(page, KEYS.templates);
  await openSaved(page);
  await page.getByRole("button", { name: "Edit Upper" }).click();

  await expect(page.getByLabel("Workout name")).toHaveValue("Upper");
  await expect(
    page.getByRole("button", { name: "Supersets", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("group", { name: "Supersets" }).locator("output"),
  ).toHaveText("2");
  await expect(page.getByRole("switch", { name: "Timer" })).toBeChecked();
  await page.getByRole("button", { name: "Edit Superset 2" }).click();
  await expect(page.getByLabel("Superset name")).toHaveValue("Superset 2");
  await expect(
    page.getByRole("group", { name: "Rounds" }).locator("output"),
  ).toHaveText("3");

  // Replace exactly one exercise and adjust its target.
  const second = original.blocks[1].exercises[1].exercise.name;
  await page.getByRole("button", { name: /^Exercise 1:/ }).click();
  const picker = page.getByRole("dialog", { name: "Choose exercise" });
  await picker.getByLabel("Search exercises").fill("lat pull");
  await picker.getByRole("button", { name: /^Lat Pulldown/ }).click();
  await page.getByLabel("Target lb").first().fill("120");
  await page.getByRole("button", { name: "Save changes" }).click();

  // Back on Saved Workouts with a single, updated entry.
  await expect(page.getByText("SAVED WORKOUTS")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Open / })).toHaveCount(1);
  const [updated] = await stored(page, KEYS.templates);
  expect(updated.id).toBe(original.id);
  expect(updated.createdAt).toBe(original.createdAt);
  expect(updated.updatedAt).toBeGreaterThanOrEqual(original.updatedAt);
  expect(updated.blocks[0]).toEqual(original.blocks[0]);
  expect(updated.blocks[1].exercises[0]).toMatchObject({
    exercise: { name: "Lat Pulldown", equipment: "Cable" },
    targetWeight: 120,
  });
  expect(updated.blocks[1].exercises[1].exercise.name).toBe(second);
});

test("cancel discards edits; unchanged cancel needs no confirmation", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Legs");
  await openSaved(page);
  const before = await stored(page, KEYS.templates);
  await page.getByRole("button", { name: "Edit Legs" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("SAVED WORKOUTS")).toBeVisible();

  await page.getByRole("button", { name: "Edit Legs" }).click();
  await page.getByLabel("Workout name").fill("Legs v2");
  await page.getByRole("button", { name: "Increase rounds" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page
    .getByRole("dialog", { name: "Discard changes?" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(page.getByRole("button", { name: "Open Legs" })).toBeVisible();
  expect(await stored(page, KEYS.templates)).toEqual(before);
});

test("delete from Saved Workouts keeps other workouts, history and exercises", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Keep Me");
  await page.getByRole("button", { name: "‹ Saved" }).click();
  await page.getByRole("button", { name: "‹ Back" }).click();
  await designWorkout(page, "Done Once");
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("button", { name: "Set completed" }).click();
  await page.getByRole("button", { name: "End workout" }).click();
  await page
    .getByRole("dialog", { name: "End workout early?" })
    .getByRole("button", { name: "End workout" })
    .click();
  await page.getByRole("button", { name: "Back to Today's Workout" }).click();
  const exercisesBefore = await stored(page, KEYS.exercises);

  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: "Delete Done Once" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete workout?" });
  await expect(confirm).toContainText('"Done Once"');
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByRole("button", { name: "Open Done Once" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Keep Me" }),
  ).toBeVisible();
  expect(await stored(page, KEYS.exercises)).toEqual(exercisesBefore);
  const history = await stored(page, KEYS.history);
  expect(history.map((s: { name: string }) => s.name)).toEqual(["Done Once"]);
  await page.getByRole("button", { name: "‹ Back" }).click();
  await page.getByRole("button", { name: /Done Once/ }).click();
  await expect(page.getByText("10 × 0 lb")).toBeVisible();
});

test("editing a template never changes the active session", async ({
  page,
}) => {
  await page.goto("/");
  await designWorkout(page, "Live");
  await page.getByRole("button", { name: "Start workout" }).click();
  const exercise = await page.getByRole("heading", { level: 3 }).textContent();
  await page.getByRole("button", { name: "‹ Workout home" }).click();
  await page.getByRole("button", { name: "Open previous" }).click();
  await page.getByRole("button", { name: "Edit Live" }).click();
  await page.getByRole("button", { name: /^Exercise 1:/ }).click();
  await page
    .getByRole("dialog", { name: "Choose exercise" })
    .getByRole("button", { name: /^Back Extension/ })
    .click();
  await page.getByRole("button", { name: "Decrease rounds" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "‹ Back" }).click();
  await page.getByRole("button", { name: "Resume workout" }).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(exercise!);
  await expect(page.getByText("Round 1 of 3")).toBeVisible();
});

test("delete persistence failures are visible", async ({ page }) => {
  await page.goto("/");
  await designWorkout(page, "Fragile");
  await openSaved(page);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("loaded.workout."))
        throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Delete Fragile" }).click();
  await page
    .getByRole("dialog", { name: "Delete workout?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByRole("alert")).toContainText("storage is full");
});

test("Cable equipment: create, edit, filter", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Exercise library · 34/ }).click();
  const dialog = page.getByRole("dialog", { name: "Exercise library" });
  await dialog.getByRole("button", { name: "+ New" }).click();
  await dialog.getByLabel("Name").fill("Cable Crossover");
  await dialog.getByLabel("Equipment").selectOption("Cable");
  await dialog.getByRole("button", { name: "Add exercise" }).click();
  await dialog.getByLabel("Search exercises").fill("cable");
  await expect(dialog.locator(".exercise-list li")).toHaveCount(4);
  await dialog.getByRole("button", { name: "Edit Lat Pulldown" }).click();
  await expect(dialog.getByLabel("Equipment")).toHaveValue("Cable");
  await dialog.getByLabel("Equipment").selectOption("Other");
  await dialog.getByRole("button", { name: "Save exercise" }).click();
  await expect(dialog.locator(".exercise-list li")).toHaveCount(3);
  await dialog.getByLabel("Search exercises").fill("military");
  await expect(dialog.getByText("Military Press")).toBeVisible();
});

test("an existing v0.4 library migrates once in the browser", async ({
  page,
}) => {
  const v04 = seedLibrary(1)
    .slice(0, 16)
    .map((e) =>
      e.id === "seed_6_overhead-press" ? { ...e, name: "Overhead Press" } : e,
    )
    .filter((e) => e.name !== "Pull-up"); // deleted by the user in v0.4
  await seed(page, {
    [KEYS.exercises]: envelope(v04),
    "loaded.preferences.v1": '{"barEnabled":false,"plateMode":"singles"}',
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Exercise library · 33/ }),
  ).toBeVisible();
  const list = await stored(page, KEYS.exercises);
  expect(
    list.find((e: Exercise) => e.id === "seed_6_overhead-press").name,
  ).toBe("Military Press");
  expect(list.some((e: Exercise) => e.name === "Pull-up")).toBe(false);
  expect(await stored(page, KEYS.meta)).toEqual({ libraryVersion: 3 });
  await page.reload();
  await expect(
    page.getByRole("button", { name: /Exercise library · 33/ }),
  ).toBeVisible();
  await openCalculator(page);
  await expect(page.getByRole("status")).toHaveText("0lb");
});

// ---- Long names and responsive layout ------------------------------------

const LONG_EXERCISE =
  "Supercalifragilisticexpialidocious Cable Rope Face Pull Hold";
const LONG_WORKOUT =
  "Monday Heavy Upper Body Strength And Hypertrophy Superset Day";

function longData() {
  const library: Exercise[] = [
    ...seedLibrary(1),
    {
      id: "long",
      name: LONG_EXERCISE,
      equipment: "Cable",
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const snap = (e: Exercise) => ({
    id: e.id,
    name: e.name,
    equipment: e.equipment,
  });
  const template: WorkoutTemplate = {
    id: "tpl_long",
    name: LONG_WORKOUT,
    type: "superset",
    timerEnabled: true,
    createdAt: 1,
    updatedAt: 1,
    blocks: [1, 2].map((n) => ({
      id: `blk${n}`,
      name: `Superset ${n} — Posterior Chain Finisher Block`,
      rounds: 10,
      exercises: [library.at(-1)!, library[0], library[16]].map((e) => ({
        exercise: snap(e),
        targetReps: 100,
        targetWeight: 1205.5,
      })),
    })),
  };
  // A finished session with hh:mm:ss duration and four-digit totals.
  let session = startSession(template, 0, "ses_long");
  for (let i = 0; i < 12; i++) {
    const o = currentOccurrence(session)!;
    session = completeOccurrence(
      session,
      o.id,
      { reps: 100, weight: 1205.5 },
      3_725_000,
    );
  }
  session = skipBlock(session, "blk1", 3_725_000);
  session = skipBlock(session, "blk2", 3_725_000);
  return {
    [KEYS.exercises]: envelope(library),
    [KEYS.meta]: envelope({ libraryVersion: 2 }),
    [KEYS.templates]: envelope([template]),
    [KEYS.history]: envelope([session]),
  };
}

/** Every rendered element stays inside its card/dialog; no unintended clipping. */
async function expectContained(page: Page, label: string) {
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const app = document.querySelector(".app")!.getBoundingClientRect();
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").slice(0, 30)}"`;
    for (const el of document.querySelectorAll("main *, dialog[open] *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest("svg")) continue;
      const host = el.closest("dialog[open]")?.getBoundingClientRect() ?? app;
      if (r.left < host.left - 1 || r.right > host.right + 1)
        out.push(`outside: ${describe(el)}`);
      const cs = getComputedStyle(el);
      const clipped =
        el.scrollWidth > el.clientWidth + 1 &&
        el.clientWidth > 0 &&
        !["INPUT", "SELECT"].includes(el.tagName) &&
        cs.textOverflow !== "ellipsis" &&
        cs.overflowX !== "auto";
      if (clipped) out.push(`clipped: ${describe(el)}`);
    }
    // Number fields must show their whole value (e.g. 1205.5).
    for (const input of document.querySelectorAll<HTMLInputElement>(
      "main input.num, dialog[open] input.num",
    ))
      if (input.offsetWidth && input.scrollWidth > input.clientWidth)
        out.push(`input clipped: "${input.value}"`);
    if (document.documentElement.scrollWidth > window.innerWidth)
      out.push("page scrolls horizontally");
    return out;
  });
  expect(problems, label).toEqual([]);
  for (const button of await page.getByRole("button").all()) {
    if (!(await button.isVisible())) continue;
    const box = (await button.boundingBox())!;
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

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [1366, 768],
  [1440, 900],
]) {
  test(`long names stay readable and contained at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await seed(page, longData());
    await page.goto("/");
    const shot = (name: string) =>
      page.screenshot({
        path: `test-results/v05-${name}-${width}x${height}.png`,
        fullPage: true,
      });

    await expectContained(page, "home");
    await page.getByRole("button", { name: /^Monday Heavy/ }).click();
    const stats = page.locator(".stats > div");
    await expect(stats).toHaveCount(4);
    const boxes = await stats.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON()),
    );
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap =
          a.left < b.right &&
          b.left < a.right &&
          a.top < b.bottom &&
          b.top < a.bottom;
        expect(overlap, `stats ${i} and ${j} overlap`).toBe(false);
      }
    await expect(page.locator(".stats dd").first()).toHaveText("1:02:05");
    await expectContained(page, "summary");
    await shot("summary");

    await page.getByRole("button", { name: "Back to Today's Workout" }).click();
    await page.getByRole("button", { name: "Open previous" }).click();
    await expectContained(page, "saved");
    const title = page.locator(".saved-list .row-main strong");
    expect((await title.boundingBox())!.width).toBeGreaterThan(
      width < 600 ? 250 : 350,
    );
    await shot("saved");

    await page.getByRole("button", { name: `Edit ${LONG_WORKOUT}` }).click();
    await expectContained(page, "builder");
    await expect(
      page.getByRole("button", { name: `Exercise 1: ${LONG_EXERCISE}` }),
    ).toBeVisible();
    await shot("builder");
    await page.getByRole("button", { name: /^Exercise 1:/ }).click();
    await expectContained(page, "picker");
    await shot("picker");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close" })
      .click();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: `Start ${LONG_WORKOUT}` }).click();
    await page
      .getByRole("button", { name: "Show timer" })
      .or(page.getByRole("timer"))
      .first()
      .waitFor();
    await expectContained(page, "active");
    const primary = (await page
      .getByRole("button", { name: "Set completed" })
      .boundingBox())!;
    expect(primary.y + primary.height).toBeLessThanOrEqual(height);
    await shot("active");
    await page.getByRole("button", { name: "Complete round" }).click();
    await expectContained(page, "round");
    await shot("round");
  });
}
