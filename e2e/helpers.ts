import { expect, type Page } from "@playwright/test";

/** Today's Workout is the landing tab; calculator tests switch first. */
export async function openCalculator(page: Page) {
  await page.getByRole("tab", { name: "Weight Calculator" }).click();
  await expect(page.getByRole("status")).toBeVisible();
}
