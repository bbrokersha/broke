import { noWebGlOnCI } from "./open-device";
import { test, expect } from "@playwright/test";

test.beforeEach(({ page }) => noWebGlOnCI(page));
async function installDevice(
  page: import("@playwright/test").Page,
  supported = true,
) {
  await page.addInitScript(
    ({ supported }) => {
      class Keyboard extends EventTarget {
        productName = supported ? "Keychron K3 Pro" : "Keychron K3";
        vendorId = supported ? 0x3434 : 0x05ac;
        productId = supported ? 0x0230 : 0x024f;
        opened = false;
        collections = supported
          ? [
              {
                usagePage: 0xff60,
                usage: 0x61,
                inputReports: [
                  { reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] },
                ],
                outputReports: [
                  { reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] },
                ],
              },
            ]
          : [{ usagePage: 12, usage: 1 }];
        writes: number[][] = [];
        map = new Map<string, number>();
        async open() {
          this.opened = true;
        }
        async close() {
          this.opened = false;
        }
        async sendReport(_id: number, bytes: Uint8Array) {
          const response = bytes.slice();
          const key = [bytes[1], bytes[2], bytes[3]].join(":");
          if (bytes[0] === 1) {
            response[1] = 0;
            response[2] = 12;
          }
          if (bytes[0] === 17) response[1] = 4;
          if (bytes[0] === 4) {
            const code = this.map.get(key) ?? 4;
            response[4] = code >> 8;
            response[5] = code & 255;
          }
          if (bytes[0] === 5) {
            this.writes.push([...bytes]);
            this.map.set(key, bytes[4] * 256 + bytes[5]);
          }
          queueMicrotask(() =>
            this.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: 0,
                data: new DataView(response.buffer),
              }),
            ),
          );
        }
      }
      const device = new Keyboard();
      const hid = Object.assign(new EventTarget(), {
        getDevices: async () => [device],
        requestDevice: async () => [device],
      });
      Object.defineProperty(navigator, "hid", {
        value: hid,
        configurable: true,
      });
      (window as any).keyboardFixture = { device, hid };
    },
    { supported },
  );
}
test("supported USB keyboard reads a keymap and writes only after Apply with readback", async ({
  page,
}) => {
  await installDevice(page);
  await page.goto("/#keyboard");
  await page.getByRole("button", { name: /Keychron K3 Pro/ }).click();
  const settings = page.getByRole("region", { name: "Keyboard settings" });
  await expect(
    settings.getByRole("group", { name: "Keyboard keymap" }),
  ).toBeVisible();
  await expect(settings.getByRole("group").getByRole("button")).toHaveCount(84);
  expect(
    await page.evaluate(
      () => (window as any).keyboardFixture.device.writes.length,
    ),
  ).toBe(0);
  const keys = settings
    .getByRole("group", { name: "Keyboard keymap" })
    .getByRole("button");
  await keys.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(keys.nth(1)).toBeFocused();
  await expect(keys.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  await expect(keys.nth(1)).not.toBeFocused();
  await page.keyboard.press("End");
  await expect(keys.last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(settings.getByLabel("New assignment")).toBeFocused();
  await keys.last().focus();
  await page.keyboard.press("Home");
  await expect(keys.first()).toBeFocused();
  await settings.getByLabel("New assignment").selectOption("5");
  expect(
    await page.evaluate(
      () => (window as any).keyboardFixture.device.writes.length,
    ),
  ).toBe(0);
  await settings.getByRole("button", { name: "Apply to keyboard" }).click();
  await expect(settings.getByRole("status")).toContainText(
    "Saved to keyboard and verified",
  );
  await expect(
    settings.getByRole("button", { name: "Row 1, key 1: B", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).keyboardFixture.device.writes[0].slice(0, 6),
    ),
  ).toEqual([5, 0, 0, 0, 0, 5]);
  await expect(
    page.getByText("Loading geometry…", { exact: true }),
  ).toHaveCount(0, { timeout: 30000 });
  await settings.getByLabel("Layer", { exact: true }).selectOption("2");
  await expect(
    settings.getByRole("button", { name: "Row 1, key 1: A", exact: true }),
  ).toBeVisible();
  await settings.getByLabel("Layer", { exact: true }).selectOption("0");
  await expect(
    settings.getByRole("button", { name: "Row 1, key 1: B", exact: true }),
  ).toBeVisible();
  await settings.getByRole("button", { name: "Reload settings" }).click();
  await expect(
    settings.getByRole("button", { name: "Row 1, key 1: B", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "outputs/broke-keyboard-settings.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: "outputs/broke-keyboard-settings-mobile.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    const { device, hid } = (window as any).keyboardFixture;
    hid.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
  });
  await expect(settings.getByRole("alert")).toContainText("disconnected");
  await expect(
    settings.getByRole("button", { name: "Apply to keyboard" }),
  ).toHaveCount(0);
});
test("non-Pro K3 reports incompatibility and never sends configuration commands", async ({
  page,
}) => {
  await installDevice(page, false);
  await page.goto("/#keyboard");
  await page.getByRole("button", { name: /Keychron K3/ }).click();
  const settings = page.getByRole("region", { name: "Keyboard settings" });
  await expect(settings).toContainText("Device settings unavailable");
  await expect(
    settings.getByRole("button", { name: "Apply to keyboard" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as any).keyboardFixture.device.opened),
  ).toBe(false);
});
