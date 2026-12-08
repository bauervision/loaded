import { test, expect } from "@playwright/test";
import { openCalculator } from "./helpers";

test("immediate sorted, mirrored rendering, mode changes and bar appearance", async ({
  page,
}) => {
  await page.goto("/");
  await openCalculator(page);
  for (const plate of [5, 25, 10, 45])
    await page
      .getByRole("button", { name: new RegExp(`Add two ${plate} pound`) })
      .click();
  for (const side of ["left", "right"]) {
    expect(
      await page
        .locator(`[data-side=${side}] [data-plate]`)
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-plate")),
        ),
    ).toEqual(["45", "25", "10", "5"]);
    await expect(
      page.locator(`[data-side=${side}] [data-plate="45"]`),
    ).toHaveAttribute("data-count", "1");
  }
  await expect(page.locator("[data-side=left]")).toHaveAttribute(
    "transform",
    /scale\(-1 1\)/,
  );
  await page.getByRole("button", { name: "Singles ×1" }).click();
  await expect(page.locator("[data-side=left] [data-plate]")).toHaveCount(0);
  await expect(
    page.locator('[data-side=right] [data-plate="45"]'),
  ).toHaveAttribute("data-count", "2");
  await expect(page.getByRole("status")).toHaveText("215lb");
  await page.getByRole("button", { name: /Add one 5 pound/ }).click();
  await page.getByRole("button", { name: "Pairs ×2" }).click();
  await expect(
    page.locator('[data-side=left] [data-plate="5"]'),
  ).toHaveAttribute("data-count", "1");
  await expect(
    page.locator('[data-side=right] [data-plate="5"]'),
  ).toHaveAttribute("data-count", "2");
  await expect(
    page.getByRole("img", { name: /^Barbell illustration/ }),
  ).toHaveAttribute("aria-label", /Left: 1 × 45 lb/);
  await page.getByRole("switch").click();
  await expect(page.locator(".barbell-svg")).toHaveClass(/bar-inactive/);
  await expect(page.locator(".bar-hardware")).toHaveCSS("opacity", "0.3");
  await expect(page.getByRole("status")).toHaveText("175lb");
});

test("animations restart instantly, scale by actual weight and settle without moving controls", async ({
  page,
}) => {
  await page.goto("/");
  await openCalculator(page);
  const button = page.getByRole("button", { name: /Add two 45 pound/ });
  const before = await button.boundingBox();
  await button.click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "add",
  );
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-weight",
    "90",
  );
  expect(
    await page
      .locator(".barbell-motion")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("bar-drop");
  // Inspect the defined keyframes rather than relying on wall-clock animation timing.
  const drop = await page
    .locator(".barbell-motion")
    .evaluate((el) =>
      el.getAnimations()[0]?.effect instanceof KeyframeEffect
        ? (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes()
        : [],
    );
  expect(drop.some((frame) => String(frame.transform).includes("10px"))).toBe(
    true,
  );
  expect(await button.boundingBox()).toEqual(before);
  // Dispatch a burst in one task: reducer actions must compose without captured stale counts.
  await button.evaluate((el) => {
    for (let i = 0; i < 30; i++) (el as HTMLButtonElement).click();
  });
  await expect(page.getByRole("status")).toHaveText("2835lb");
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion-id",
    "31",
  );
  await page.getByRole("button", { name: "Remove mode", exact: true }).click();
  await page.getByRole("button", { name: /Remove two 45 pound/ }).click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "remove",
  );
  await expect(page.locator(".impact-shake")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(page.locator(".barbell-motion")).toHaveCSS(
    "animation-name",
    "bar-lift",
  );
  await expect(page.locator(".barbell-motion")).toHaveCSS("transform", "none");
  await expect(page.locator(".impact-shake")).toHaveCSS("transform", "none");
});

test("clear, bar toggles and no-op removal produce the right effects", async ({
  page,
}) => {
  await page.goto("/");
  await openCalculator(page);
  await expect(
    page.getByRole("button", { name: "Clear plates" }),
  ).toBeDisabled();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "none",
  );
  await page.getByRole("switch").click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "remove",
  );
  await page.getByRole("switch").click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "add",
  );
  await page.getByRole("button", { name: "Singles ×1" }).click();
  await page.getByRole("button", { name: /Add one 5 pound/ }).click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-weight",
    "5",
  );
  await page.getByRole("button", { name: "Pairs ×2" }).click();
  await page.getByRole("button", { name: "Remove mode", exact: true }).click();
  const disabled = page.getByRole("button", { name: /Remove two 5 pound/ });
  await expect(disabled).toBeDisabled();
  await disabled.dispatchEvent("click");
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion-id",
    "3",
  );
  await page.getByRole("button", { name: "Clear plates" }).click();
  await expect(page.locator(".impact-shake")).toHaveAttribute(
    "data-motion",
    "clear",
  );
  await expect(page.locator(".barbell-motion")).toHaveCSS(
    "animation-duration",
    "0.3s",
  );
  await expect(page.getByRole("status")).toHaveText("45lb");
});

test("reduced motion preserves immediate loading, state indicators and focus", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await openCalculator(page);
  const button = page.getByRole("button", { name: /Add two 25 pound/ });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toBeFocused();
  await expect(button).toHaveClass(/loaded/);
  await expect(page.getByRole("status")).toHaveText("95lb");
  await expect(page.locator(".barbell-motion")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(page.locator(".impact-shake")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(
    page.locator('[data-side=right] [data-plate="25"]'),
  ).toHaveAttribute("data-count", "1");
});

for (const [width, height] of [
  [390, 844],
  [375, 667],
  [1366, 768],
  [1440, 900],
]) {
  test(`loaded and removing barbell fits ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await openCalculator(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const plate of [5, 10, 25, 45]) {
      await page
        .getByRole("button", { name: new RegExp(`Add two ${plate} pound`) })
        .evaluate((el) => {
          for (let i = 0; i < 100; i++) (el as HTMLButtonElement).click();
        });
    }
    await expect(page.getByRole("status")).toHaveText("17045lb");
    await expect(
      page.locator('[data-side=right] [data-plate="45"]'),
    ).toHaveAttribute("data-count", "100");
    await expect(
      page.locator("[data-side=right] [data-plate] rect"),
    ).toHaveCount(12);
    const bounds = await page.locator(".barbell-svg").evaluate((el) => {
      const box = (el as SVGSVGElement).getBBox();
      return { left: box.x, right: box.x + box.width };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    await page
      .getByRole("button", { name: "Remove mode", exact: true })
      .click();
    expect(
      await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      })),
    ).toEqual({ width, height });
    await page.screenshot({
      path: `test-results/barbell-loaded-${width}x${height}.png`,
    });
  });
}
