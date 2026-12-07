import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An ATK mouse with the memory layout of madr/libatk (MAD R ids). */
async function fakeAtk(page: Page) {
  await page.addInitScript(() => {
    const pair = (v: number) => [v, (0x55 - v) & 0xff];
    const dpi = (x: number) => {
      const v = x / 50 - 1;
      const hi = ((v >> 8) << 6) | ((v >> 8) << 2);
      return [v & 0xff, v & 0xff, hi, (0x55 - 2 * (v & 0xff) - hi) & 0xff];
    };
    const memory = new Map<number, number>();
    const put = (a: number, b: number[]) =>
      b.forEach((x, i) => memory.set(a + i, x));
    put(0x00, [...pair(0x01), ...pair(4), ...pair(0)]);
    put(0x0c, [...dpi(400), ...dpi(800)]);
    put(0x14, [...dpi(1600), ...dpi(3200)]);
    put(0xa9, [...pair(8), ...pair(1), ...pair(6), ...pair(0), ...pair(0)]);
    put(0xb5, [...pair(1), ...pair(6), ...pair(1)]);
    // Button records [class, v1, v2, check] (OpenMouse src/atk).
    const rec = (k: number, v: number) => [k, v, 0, (0x55 - k - v) & 0xff];
    [rec(1, 1), rec(1, 2), rec(1, 4), rec(1, 8), rec(1, 16), rec(2, 1)].forEach(
      (r, i) => put(0x60 + i * 4, r),
    );
    let bank = 0;
    const log = { out: [] as number[][], feature: [] as number[][] };
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x373b,
      productId: 0x103f,
      productName: "MAD R",
      opened: false,
      collections: [
        {
          usagePage: 0xff04,
          usage: 2,
          outputReports: [
            { reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] },
          ],
          featureReports: [
            { reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      reply(this: any, bytes: number[]) {
        const data = new Uint8Array(16);
        data.set(bytes);
        queueMicrotask(() =>
          this.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 8,
              data: new DataView(data.buffer),
            }),
          ),
        );
      },
      async sendReport(_id: number, p: Uint8Array) {
        log.out.push([...p]);
        if (p[0] === 0x04) this.reply([0x04, 0, 0, 0, 3, 64, 0]);
        if (p[0] === 0x0e) this.reply([0x0e, 0, 0, 0, 1, bank]);
        if (p[0] === 0x08) {
          const a = (p[2] << 8) | p[3];
          const data = Array.from(
            { length: p[4] },
            (_, i) => memory.get(a + i) ?? 0,
          );
          this.reply([0x08, 0, p[2], p[3], p[4], ...data]);
        }
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        log.feature.push([...p]);
        if (p[0] === 0x07) {
          const a = (p[2] << 8) | p[3];
          for (let i = 0; i < p[4]; i++) memory.set(a + i, p[5 + i]);
        }
        if (p[0] === 0x0f) bank = p[5];
      },
    });
    (window as any).atk = { log, memory };
    // Like Chrome: once shared, the device is among the granted ones.
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [mouse]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("an ATK mouse is recognised, read on opening and changed with readback", async ({
  page,
}) => {
  await fakeAtk(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "ATK controls" });
  await expect(panel.getByRole("heading", { name: "MAD R" })).toBeVisible();
  await expect(panel).toContainText("not yet been checked on a physical");
  const debounce = panel.getByRole("region", { name: "Debounce" });
  await expect(debounce).toContainText("8ms", { timeout: 10000 });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "64",
  );
  // Opening sent read requests only.
  expect(
    await page.evaluate(() => (window as any).atk.log.feature.length),
  ).toBe(0);
  await debounce.getByRole("radio", { name: "2 ms" }).click();
  await debounce.getByRole("button", { name: "Apply debounce" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Debounce applied and read back",
    { timeout: 10000 },
  );
  await expect(debounce).toContainText("2ms");
  // One block write; motion sync (next pair in the same block) untouched.
  const { feature, motion } = await page.evaluate(() => ({
    feature: (window as any).atk.log.feature.length,
    motion: (window as any).atk.memory.get(0xab),
  }));
  expect(feature).toBe(1);
  expect(motion).toBe(1);
  await expect(
    panel.getByRole("region", { name: "Motion sync" }),
  ).toContainText("On");
  await page.screenshot({
    path: "outputs/broke-atk-panel.png",
    fullPage: true,
  });
});

test("ATK buttons, a recorded macro and the profile are written and read back", async ({
  page,
}) => {
  await fakeAtk(page);
  await page.goto("/");
  await connectButton(page).click();
  const panel = page.getByRole("region", { name: "ATK controls" });
  const buttons = panel.getByRole("region", { name: "Buttons" });
  await expect(buttons.getByRole("radio", { name: /^Back: Back/ })).toBeVisible(
    { timeout: 10000 },
  );
  await buttons.getByRole("radio", { name: /^Back:/ }).click();
  await buttons.getByLabel("Action for Back").selectOption("dpi-up");
  await buttons.getByRole("button", { name: "Apply button" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Back button set to DPI up and read back",
    { timeout: 10000 },
  );
  // Back is record 3: block 0x68, second record.
  expect(
    await page.evaluate(() =>
      [0x6c, 0x6d, 0x6e, 0x6f].map((a) => (window as any).atk.memory.get(a)),
    ),
  ).toEqual([2, 2, 0, 0x51]);

  const macros = panel.getByRole("region", { name: "Macros" });
  await macros.getByRole("radio", { name: "Bind macro to Forward" }).click();
  await macros.getByRole("button", { name: "Record keys" }).click();
  const box = macros.getByRole("textbox", { name: "Macro key capture" });
  await expect(box).toBeFocused();
  await page.keyboard.down("KeyA");
  await page.keyboard.up("KeyA");
  await macros.getByRole("button", { name: "Stop recording" }).click();
  await macros.getByRole("button", { name: "+ Left click" }).click();
  await expect(macros.getByRole("list", { name: "Macro steps" })).toContainText(
    "A ↓",
  );
  await macros.screenshot({ path: "outputs/broke-atk-macros.png" });
  await macros.getByRole("button", { name: "Save macro to button" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Macro saved to slot 1, bound to Forward and read back",
    { timeout: 15000 },
  );
  const stored = await page.evaluate(() => {
    const m = (window as any).atk.memory;
    return {
      count: m.get(0x300 + 31),
      first: [0, 1, 2].map((i) => m.get(0x300 + 32 + i)),
      forward: [0x70, 0x71, 0x72].map((a) => m.get(a)),
    };
  });
  expect(stored).toEqual({
    count: 4,
    first: [0x81, 0x04, 0],
    forward: [6, 0, 0],
  });

  const profile = panel.getByRole("region", { name: "Onboard profile" });
  await profile.getByRole("radio", { name: "Profile 3" }).click();
  await profile.getByRole("button", { name: "Apply profile" }).click();
  await expect(panel.getByRole("status")).toContainText("Profile 3 is active", {
    timeout: 10000,
  });
});
