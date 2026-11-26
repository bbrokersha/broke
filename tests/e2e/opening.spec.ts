import { test, expect } from "@playwright/test";
test("opening reveals compressed model smoothly; wheel and +/- cannot zoom", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Choose mouse", exact: true }).click();
  const canvas = page.locator("[data-persistent-device=mouse] canvas");
  await page.mouse.move(10, 10);
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-reveal")))
    .toBeGreaterThan(0.6);
  await expect(canvas).toHaveAttribute("data-camera-settled", "true");
  const distance = () =>
    canvas.evaluate((n) =>
      Math.hypot(...n.dataset.camera!.split(",").map(Number)),
    );
  const rect = await canvas.boundingBox();
  expect(Math.abs(rect!.x + rect!.width / 2 - 720)).toBeLessThan(3);
  await page.waitForTimeout(1800);
  expect(Number(await canvas.getAttribute("data-reveal"))).toBeGreaterThan(0.6);
  const before = await distance();
  await canvas.hover();
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  expect(await distance()).toBeCloseTo(before, 5);
  await canvas.focus();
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
    .poll(async () => Number(await canvas.getAttribute("data-reveal")))
    .toBe(0);
});
