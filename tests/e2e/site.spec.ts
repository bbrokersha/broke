import { test, expect } from "@playwright/test";
import { connectButton, openDevice, needsGpu } from "./open-device";
test("home: one connect button, device pages, keyboard access and responsive layout", async ({
  page,
}) => {
  test.skip(!!process.env.CI, needsGpu);
  // Three device pages with software WebGL; slow when the machine is busy.
  test.setTimeout(150000 * (process.env.CI ? 3 : 1));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  // One way in; nothing asks the visitor to pick a device type.
  await expect(connectButton(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Choose / })).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.locator(".device-viewer[data-ready=true]")).toHaveCount(3, {
    timeout: 45000,
  });
  await page.screenshot({
    path: "outputs/gearflow-minimal-desktop.png",
    fullPage: true,
  });
  for (const kind of ["headphones", "mouse", "keyboard"]) {
    await openDevice(page, kind);
    await expect(
      page.getByRole("region", { name: new RegExp(`${kind} selection`, "i") }),
    ).toBeVisible();
    await expect(page.getByRole("slider")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Refresh devices" }),
    ).toBeEnabled();
    if (kind === "mouse")
      await page.screenshot({
        path: "outputs/gearflow-minimal-selection.png",
        fullPage: true,
      });
    await page.keyboard.press("Escape");
    await expect(connectButton(page)).toBeFocused();
  }
  await page.getByRole("heading", { level: 1 }).click();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    if (width === 390)
      await page.screenshot({
        path: "outputs/gearflow-minimal-mobile.png",
        fullPage: true,
      });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await openDevice(page, "mouse");
  await expect(
    page.getByRole("region", { name: "Mouse selection" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /All devices/ }).click();
  await expect(connectButton(page)).toBeFocused();
  await openDevice(page, "keyboard");
  await expect(page).toHaveURL(/#keyboard$/);
  await page.goBack();
  await expect(connectButton(page)).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("region", { name: "Keyboard selection" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("the stage presents each device in turn and holds under the pointer", async ({
  page,
}) => {
  // Without a GPU the device slides in slower than its turn lasts, so where
  // the pointer lands is a matter of timing; the turn itself is still checked
  // below and in "reduced motion still takes turns".
  test.skip(!!process.env.CI, needsGpu);
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const turn = (kind: string) =>
    page.locator(`[data-persistent-device="${kind}"]`);
  await expect(turn("headphones")).toHaveAttribute("data-turn", "on");
  // Pointer moves elsewhere do not stop it: the next device comes on.
  await page.mouse.move(40, 40);
  await page.mouse.move(60, 60);
  await expect(turn("mouse")).toHaveAttribute("data-turn", "on", {
    timeout: process.env.CI ? 30000 : 20000,
  });
  // Resting the pointer on the device holds it. The pointer goes straight to
  // the stage's centre as soon as the device can be seen, as a hand would;
  // hover() waits for the device to stop moving, which a slow software
  // renderer can take past the turn. Without a measured frame the whole hit
  // area takes the pointer.
  const centre = () =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(
        '[data-persistent-device="mouse"]',
      )!;
      if (
        el.dataset.turn !== "on" ||
        getComputedStyle(el).visibility !== "visible"
      )
        return null;
      const r = (
        el.querySelector(".persistent-frame") ??
        el.querySelector(".persistent-hit")!
      ).getBoundingClientRect();
      return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null;
    });
  await expect
    .poll(centre, { timeout: 30000, intervals: [100] })
    .not.toBeNull();
  const [cx, cy] = (await centre())!;
  await page.mouse.move(cx, cy);
  // The device is still sliding in; follow it to where it settles, so the
  // pointer enters it even if the first spot was not yet covered.
  await page.waitForTimeout(1200);
  const settled = await centre();
  if (settled) await page.mouse.move(settled[0], settled[1], { steps: 4 });
  await page.waitForTimeout(8000);
  await expect(turn("mouse")).toHaveAttribute("data-turn", "on");
  await page.mouse.move(20, 860);
  await expect(turn("keyboard")).toHaveAttribute("data-turn", "on", {
    timeout: process.env.CI ? 30000 : 20000,
  });
});

test("reduced motion still takes turns, without the show", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.locator('[data-persistent-device="mouse"]'),
  ).toHaveAttribute("data-turn", "on", {
    timeout: process.env.CI ? 30000 : 20000,
  });
});
