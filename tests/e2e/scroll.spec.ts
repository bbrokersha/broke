import { test, expect } from "@playwright/test";
import { openDevice, holdStage, needsGpu } from "./open-device";

test.skip(!!process.env.CI, needsGpu);
test("models stay attached to document slots during scrolling", async ({
  page,
}) => {
  test.setTimeout(90000 * (process.env.CI ? 3 : 1));
  await page.setViewportSize({ width: 390, height: 700 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await holdStage(page);
  await page.goto("/");
  // Models below the fold load as they come into view: pass over all three.
  for (const y of [400, 800, 1200, 1600]) {
    await page.evaluate((y) => window.scrollTo(0, y), y);
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  const alignment = async (kind: string, slot: string) =>
    page.evaluate(
      ({ kind, slot }) => {
        const a = document
          .querySelector(`[data-persistent-device="${kind}"]`)!
          .getBoundingClientRect();
        const b = document.querySelector(slot)!.getBoundingClientRect();
        return Math.max(Math.abs(a.top - b.top), Math.abs(a.left - b.left));
      },
      { kind, slot },
    );
  for (const scroll of [180, 0, 300, 60]) {
    await page.evaluate((y) => window.scrollTo(0, y), scroll);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    for (const kind of ["headphones", "mouse", "keyboard"])
      expect(await alignment(kind, `[data-model-slot="${kind}"]`)).toBeLessThan(
        2,
      );
  }
  await openDevice(page, "mouse");
  await expect(
    page.getByRole("region", { name: "Mouse selection" }),
  ).toBeVisible();
  await expect
    .poll(() => alignment("mouse", ".configuration-model-slot"))
    .toBeLessThan(2);
  for (const scroll of [0, 180, 350, 80]) {
    await page.evaluate((y) => window.scrollTo(0, y), scroll);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await alignment("mouse", ".configuration-model-slot")).toBeLessThan(
      2,
    );
  }
  expect(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((e) => e.name.includes("/models/optimized/broke-mouse-")),
    ),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await page.screenshot({
    path: "outputs/broke-mouse-scroll-fixed.png",
    fullPage: true,
  });
});
