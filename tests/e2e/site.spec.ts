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
  // The stage says what the current device can do.
  await expect(page.locator(".stage-specs")).toContainText("Battery");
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
  await page.locator(".choice-mouse h2").hover();
  await expect(page.locator(".choice-mouse")).toHaveClass(/is-active/);
  await expect(page.locator(".stage-specs")).toContainText("Polling");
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

test("the idle stage presents each device in turn and stops while in use", async ({
  page,
}) => {
  test.setTimeout(60000 * (process.env.CI ? 3 : 1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".choice-headphones")).toHaveClass(/is-current/);
  // Left alone, the next device takes the stage after a few seconds.
  await expect(page.locator(".choice-mouse")).toHaveClass(/is-current/, {
    timeout: process.env.CI ? 30000 : 13000,
  });
  // While the pointer keeps moving, the stage holds still.
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(40 + i * 3, 40);
    await page.waitForTimeout(1000);
  }
  await expect(page.locator(".choice-mouse")).toHaveClass(/is-current/);
  await expect(page.locator(".choice-keyboard")).toHaveClass(/is-current/, {
    timeout: process.env.CI ? 30000 : 13000,
  });
});

test("reduced motion keeps the stage still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.waitForTimeout(7500);
  await expect(page.locator(".choice-headphones")).toHaveClass(/is-current/);
});
