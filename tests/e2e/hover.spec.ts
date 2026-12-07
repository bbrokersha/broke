import { test, expect } from "@playwright/test";
import { holdStage, needsGpu } from "./open-device";

test.skip(!!process.env.CI, needsGpu);

test("the home stage shows one device at a time and the names switch it", async ({
  page,
}) => {
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await holdStage(page);
  await page.goto("/");
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  const opacity = (kind: string) =>
    page
      .locator(`[data-persistent-device="${kind}"]`)
      .evaluate((n) => Number(getComputedStyle(n).opacity));
  // One device on stage; the other two wait out of sight, on either side.
  await expect(page.locator(".choice-headphones")).toHaveClass(/is-current/);
  await expect.poll(() => opacity("headphones")).toBe(1);
  await expect.poll(() => opacity("mouse")).toBe(0);
  await expect(page.locator('[data-persistent-device="mouse"]')).toHaveAttribute(
    "data-turn",
    "next",
  );
  await expect(
    page.locator('[data-persistent-device="keyboard"]'),
  ).toHaveAttribute("data-turn", "past");
  // All three share the same stage.
  const places = await page.evaluate(() =>
    ["headphones", "mouse", "keyboard"].map((k) => {
      const r = document
        .querySelector(`[data-model-slot="${k}"]`)!
        .getBoundingClientRect();
      return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
    }),
  );
  expect(new Set(places).size).toBe(1);
  // Pointing at a name brings that device on stage.
  await page.locator(".choice-mouse h2").hover();
  await expect(page.locator(".choice-mouse")).toHaveClass(/is-current/);
  await expect.poll(() => opacity("mouse")).toBe(1);
  await expect.poll(() => opacity("headphones")).toBe(0);
  // Clicking it opens the device page.
  await page.locator(".choice-mouse h2").click();
  await expect(page).toHaveURL(/#mouse$/);
});
