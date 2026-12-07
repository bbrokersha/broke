import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An AJAZZ AJ179 PRO behind its GearHub-V5 receiver, answering as OpenMouse
 * (7b3b657) describes: device id 1851, eight DPI slots with unused ones at
 * zero, Back and Forward swapped in the button table.
 */
async function fakeAj179(page: Page) {
  await page.addInitScript(() => {
    const options = new Uint8Array(64);
    options.set([0xd3]);
    options[9] = 1;
    options[10] = 4;
    options.set([60, 0], 44);
    options[53] = 1;
    const dpi = new Uint8Array(64);
    dpi.set([0xd4, 0, 2, 8]);
    [800, 0, 1600, 0, 0, 3200, 0, 0].forEach((v, i) => {
      dpi.set([v & 255, v >> 8], 8 + i * 2);
      dpi.set([v & 255, v >> 8], 24 + i * 2);
    });
    const keys = new Uint8Array(64);
    [
      [1, 0, 0xf0, 0],
      [1, 0, 0xf1, 0],
      [1, 0, 0xf2, 0],
      [1, 0, 0xf4, 0],
      [1, 0, 0xf3, 0],
      [20, 0, 0, 0],
    ].forEach((a, i) => keys.set(a, i * 4));
    const log: number[][] = [];
    let pending = new Uint8Array(64);
    let next = new Uint8Array(64);
    const mouse: any = {
      vendorId: 0x3151,
      productId: 0x402d,
      productName: "2.4G Wireless Receiver",
      opened: false,
      collections: [{ usagePage: 0xffff, usage: 0x02 }],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        const c = p[0];
        if (c === 0xf6) return;
        if (c === 0xf7)
          return void (next = Uint8Array.from([1, 0, 88, 1, 0, 1]));
        if (c === 0xfc) return void (next = pending);
        let r = new Uint8Array(64);
        if (c === 0x8f) r.set([0x8f, 1851 & 255, 1851 >> 8]);
        else if (c === 0x80) r.set([0x80, 3, 3]);
        else if (c === 0xd3) r = options.slice();
        else if (c === 0xd4) r = dpi.slice();
        else if (c === 0xd0) r = keys.slice();
        else {
          log.push([...p]);
          if (c === 0x53) options.set(p.subarray(1), 1);
          if (c === 0x54) dpi.set(p.subarray(1), 1);
          if (c === 0x50) keys.set(p.subarray(8, 12), p[2] * 4);
          return;
        }
        pending = r;
      },
      async receiveFeatureReport() {
        const r = next;
        next = new Uint8Array(64);
        return new DataView(r.slice().buffer);
      },
    };
    (window as any).gearhub = { log, keys, dpi };
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [mouse]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("an AJ179 PRO is named by its device id, read, and changed with readback", async ({
  page,
}) => {
  await fakeAj179(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "AJAZZ AJ179 PRO" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("Battery 88%");
  // Opening wrote nothing.
  expect(await page.evaluate(() => (window as any).gearhub.log.length)).toBe(0);

  const buttons = panel.getByRole("region", { name: "Buttons" });
  await buttons.getByRole("radio", { name: /^Back: Back/ }).click();
  await buttons.getByLabel("Action for Back").selectOption("Middle click");
  await buttons.getByRole("button", { name: "Apply button" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Back button applied and read back",
    { timeout: 20000 },
  );
  // On AJAZZ, Back is slot 4.
  expect(
    await page.evaluate(() => [...(window as any).gearhub.keys.slice(16, 20)]),
  ).toEqual([1, 0, 0xf2, 0]);

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 3:/ }).click();
  await sens.getByLabel("Stage 3 DPI").fill("4000");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 3 DPI applied and read back",
    { timeout: 20000 },
  );
  // Stage 3 is wire slot 5; the empty slots stay empty.
  expect(
    await page.evaluate(() => {
      const d = (window as any).gearhub.dpi;
      return [d[18] | (d[19] << 8), d[10] | (d[11] << 8)];
    }),
  ).toEqual([4000, 0]);
  await panel.screenshot({ path: "outputs/broke-gearhub-panel.png" });
});
