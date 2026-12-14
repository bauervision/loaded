import { test, expect } from "@playwright/test";
import { openCalculator } from "./helpers";
for (const [width, height] of [
  [390, 844],
  [375, 667],
  [844, 390],
  [1366, 768],
  [1440, 900],
]) {
  test(`fits ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await openCalculator(page);
    await expect(page.getByRole("status")).toHaveText("45lb");
    expect(
      await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      })),
    ).toEqual({ width, height });
    for (const button of await page.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({
      path: `test-results/viewport-${width}x${height}.png`,
    });
  });
}
test("physical counts, removal, clear, bar and fresh-launch preferences", async ({
  page,
}) => {
  await page.goto("/");
  await openCalculator(page);
  await page.getByRole("button", { name: /Add two 45 pound/ }).click();
  await expect(page.getByRole("status")).toHaveText("135lb");
  await page.getByRole("button", { name: "Singles ×1" }).click();
  await page.getByRole("button", { name: "Remove mode", exact: true }).click();
  await page.getByRole("button", { name: /Remove one 45 pound/ }).click();
  await expect(page.getByRole("status")).toHaveText("90lb");
  await page.getByRole("button", { name: "Pairs ×2" }).click();
  await expect(
    page.getByRole("button", { name: /Remove two 45 pound/ }),
  ).toBeDisabled();
  await expect(page.getByText("Use Singles to remove")).toBeVisible();
  await page.getByRole("button", { name: "Singles ×1" }).click();
  await page.getByRole("button", { name: /Remove one 45 pound/ }).click();
  await expect(page.getByRole("status")).toHaveText("45lb");
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: "Remove mode ON" }).click();
  await page.getByRole("button", { name: /Add one 25 pound/ }).click();
  await page.getByRole("button", { name: "Clear plates" }).click();
  await expect(page.getByRole("status")).toHaveText("0lb");
  await expect(page.getByRole("switch")).not.toBeChecked();
  await page.getByRole("button", { name: /Add one 10 pound/ }).click();
  await page.reload();
  await openCalculator(page);
  await expect(page.getByRole("status")).toHaveText("0lb");
  await expect(
    page.getByRole("button", { name: "Singles ×1" }),
  ).toHaveAttribute("aria-pressed", "true");
});
test("production app reloads and calculates offline", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await openCalculator(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await openCalculator(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload();
  await openCalculator(page);
  await page.getByRole("button", { name: /Add two 25 pound/ }).click();
  await expect(page.getByRole("status")).toHaveText("95lb");
});
