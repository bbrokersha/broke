import { test, expect } from "@playwright/test";
import { connectButton, openDevice, needsGpu } from "./open-device";

test.skip(!!process.env.CI, needsGpu);
test("opening reveals compressed model smoothly; wheel and +/- cannot zoom", async ({
  page,
}) => {
  // Software WebGL in CI: loading plus the full opening and closing.
  test.setTimeout(150000 * (process.env.CI ? 3 : 1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 30000,
  });
  await openDevice(page, "mouse");
  const canvas = page.locator("[data-persistent-device=mouse] canvas");
  await page.mouse.move(10, 10);
  // Software WebGL in CI renders slowly; wait on the stage, not on time.
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-reveal")), {
      timeout: 30000,
    })
    .toBeGreaterThan(0.6);
  const distance = () =>
    canvas.evaluate((n) =>
      Math.hypot(...n.dataset.camera!.split(",").map(Number)),
    );
  // Desktop split: the canvas covers the viewport without resizing during the
  // zoom; a clip window grows from the card to the left half.
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-stage")), {
      timeout: 30000,
    })
    .toBe(1);
  const rect = await canvas.boundingBox();
  expect(Math.abs(rect!.x)).toBeLessThan(2);
  expect(Math.abs(rect!.width - 1440)).toBeLessThan(2);
  const clip = await page
    .locator("[data-persistent-device=mouse]")
    .evaluate((n) => (n as HTMLElement).style.clipPath);
  const [top, right, bottom, left] = clip
    .match(/[\d.]+px/g)!
    .map((v) => parseFloat(v));
  expect(top).toBeLessThan(1);
  expect(bottom).toBeLessThan(1);
  expect(left).toBeLessThan(1);
  expect(Math.abs(right - 720)).toBeLessThan(2);
  expect(Number(await canvas.getAttribute("data-view-shift"))).toBeGreaterThan(
    0.15,
  );
  await page.evaluate(() => window.scrollTo(0, 400));
  expect((await canvas.boundingBox())!.y).toBeCloseTo(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1800);
  expect(Number(await canvas.getAttribute("data-reveal"))).toBeGreaterThan(0.6);
  const before = await distance();
  // The opened model ignores the pointer; wheel over it must not zoom.
  await page.mouse.move(300, 450);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  expect(await distance()).toBeCloseTo(before, 5);
  await page.keyboard.press("+");
  await page.keyboard.press("-");
  await page.waitForTimeout(100);
  expect(await distance()).toBeCloseTo(before, 5);
  await page.screenshot({
    path: "outputs/broke-mouse-opening.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /All devices/ }).click();
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-reveal")), {
      timeout: 30000,
    })
    .toBe(0);
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-view-shift")), {
      timeout: 30000,
    })
    .toBe(0);
  // Handed back to the stage: no clip, and the stage frame inside the
  // (page-wide) home canvas sits exactly on the stage slot again.
  await expect
    .poll(
      async () => {
        const slot = (await page
          .locator('[data-model-slot="mouse"]')
          .boundingBox())!;
        const back = (await page
          .locator("[data-persistent-device=mouse] .persistent-frame")
          .boundingBox())!;
        return Math.max(
          Math.abs(back.width - slot.width),
          Math.abs(back.y - slot.y),
        );
      },
      { timeout: 10000 },
    )
    .toBeLessThan(2);
  await expect(page.locator("[data-persistent-device=mouse]")).not.toHaveClass(
    /is-split/,
  );
});
