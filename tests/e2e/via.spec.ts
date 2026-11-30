import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

const ID = 0x1234 * 0x10000 + 0x0001;
test("any VIA keyboard: layout from its definition, a key and a lighting value applied with readback", async ({
  page,
}) => {
  // usevia.app is served locally: no request leaves the test.
  await page.route("https://usevia.app/definitions/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("supported_kbs.json"))
      return route.fulfill({
        json: { vendorProductIds: { v2: [], v3: [ID] } },
      });
    return route.fulfill({
      json: {
        name: "Test 60",
        matrix: { rows: 2, cols: 3 },
        layouts: {
          keys: [0, 1, 2].flatMap((col) =>
            [0, 1].map((row) => ({ row, col, x: col, y: row, w: 1, h: 1 })),
          ),
        },
        menus: ["qmk_rgb_matrix"],
      },
    });
  });
  await page.addInitScript(() => {
    const rows = 2,
      cols = 3,
      layers = 2;
    const keymap = Array.from(
      { length: layers * rows * cols },
      (_, i) => 4 + i,
    );
    const values = new Map<string, number[]>([
      ["3:1", [100]],
      ["3:2", [1]],
      ["3:3", [80]],
      ["3:4", [0, 255]],
    ]);
    const log = { saved: [] as number[], writes: 0 };
    const board: any = Object.assign(new EventTarget(), {
      vendorId: 0x1234,
      productId: 0x0001,
      productName: "Test 60",
      opened: false,
      collections: [{ usagePage: 0xff60, usage: 0x61 }],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, data: Uint8Array) {
        const d = data.slice();
        const at = (l: number, r: number, c: number) =>
          (l * rows + r) * cols + c;
        if (d[0] === 0x01) d.set([0, 12], 1);
        else if (d[0] === 0x11) d[1] = layers;
        else if (d[0] === 0x04) {
          const kc = keymap[at(d[1], d[2], d[3])];
          d.set([kc >> 8, kc & 0xff], 4);
        } else if (d[0] === 0x05) {
          log.writes++;
          keymap[at(d[1], d[2], d[3])] = (d[4] << 8) | d[5];
        } else if (d[0] === 0x12) {
          const offset = (d[1] << 8) | d[2];
          for (let i = 0; i < d[3]; i += 2) {
            const kc = keymap[(offset + i) / 2];
            d.set([kc >> 8, kc & 0xff], 4 + i);
          }
        } else if (d[0] === 0x08) d.set(values.get(`${d[1]}:${d[2]}`) ?? [], 3);
        else if (d[0] === 0x07)
          values.set(`${d[1]}:${d[2]}`, [...d.slice(3, 5)]);
        else if (d[0] === 0x09) log.saved.push(d[1]);
        queueMicrotask(() =>
          board.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 0,
              data: new DataView(d.buffer),
            }),
          ),
        );
      },
    });
    (window as any).via = { log, keymap, values };
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [board]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  // A cold page still decodes its 3D models with software WebGL here.
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "VIA keyboard" });
  await expect(panel.getByRole("heading", { name: "Test 60" })).toBeVisible({
    timeout: 15000,
  });
  const keymap = panel.getByRole("group", { name: "Keymap" });
  await expect(keymap.getByRole("button")).toHaveCount(6);
  await keymap.getByRole("button", { name: "Row 0, column 0: A" }).click();
  await panel.getByLabel(/New assignment/).selectOption({ label: "Esc" });
  await panel.getByRole("button", { name: "Apply key" }).click();
  await expect(panel.getByRole("status")).toContainText("Key applied", {
    timeout: 10000,
  });
  await expect(
    keymap.getByRole("button", { name: "Row 0, column 0: Esc" }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).via.log.writes)).toBe(1);
  // Lighting from the keyboard's own menu: brightness 100 → 200, saved.
  const lighting = panel.getByRole("region", { name: "RGB lighting" });
  await lighting.locator('input[type="range"]').first().fill("200");
  await lighting.getByRole("button", { name: "Apply brightness" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Brightness applied, read back and saved",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).via.log.saved)).toEqual([3]);
});
