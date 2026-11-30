import { test, expect } from "@playwright/test";
import { needsGpu } from "./open-device";

test("key tester lights the plan, keeps Esc on the page and presses the 3D key", async ({
  page,
}) => {
  test.skip(!!process.env.CI, needsGpu);
  test.setTimeout(120000 * (process.env.CI ? 3 : 1));
  // Still model: any pixel change can only come from the pressed key.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#keyboard");
  await expect(
    page.locator(
      "[data-persistent-device=keyboard] .device-viewer[data-ready=true]",
    ),
  ).toHaveCount(1, { timeout: 45000 });
  await page.waitForTimeout(2500);
  const field = page.getByRole("application", { name: /Key tester field/ });
  await field.focus();
  for (const key of ["KeyA", "KeyS", "Escape"]) await page.keyboard.press(key);
  // Esc is tested, not a way off the page; the page shortcut did not fire.
  await expect(page).toHaveURL(/#keyboard$/);
  await expect(page.locator(".tester-count b")).toHaveText("3");
  await expect(page.locator(".tester-key[data-seen]")).toHaveCount(3);
  const model = { x: 0, y: 0, width: 720, height: 900 };
  const before = await page.screenshot({ clip: model });
  await page.keyboard.down("Space");
  await expect(page.locator(".tester-key[data-down]")).toHaveCount(1);
  await page.waitForTimeout(500);
  const during = await page.screenshot({ clip: model });
  await page.keyboard.up("Space");
  await expect(page.locator(".tester-key[data-down]")).toHaveCount(0);
  await page.waitForTimeout(500);
  const after = await page.screenshot({ clip: model });
  expect(during.equals(before)).toBe(false);
  expect(after.equals(before)).toBe(true);
  // Esc twice leaves the field; then Esc is the page shortcut again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(field).not.toBeFocused();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator(".tester-count b")).toHaveText("0");
});

test("a Keychron K3 gets its Fn shortcut guide; hovering plays it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const k3 = {
      productName: "Keychron K3",
      vendorId: 0x05ac,
      productId: 0x024f,
      opened: false,
      collections: [{ usagePage: 1, usage: 6 }],
      async open() {},
      async close() {},
    };
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => [k3],
      requestDevice: async () => [k3],
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open Keychron K3" }).click();
  const guide = page.getByRole("region", { name: "Keychron K3 shortcuts" });
  await expect(guide).toContainText("Pair device 1");
  await expect(guide).toContainText("Reset the keyboard");
  const reset = guide
    .locator(".combo")
    .filter({ hasText: "Reset the keyboard" });
  await reset.hover();
  await expect(reset).toHaveAttribute("data-playing", "");
  await page.mouse.move(5, 5);
  await expect(reset).not.toHaveAttribute("data-playing", "");
});
