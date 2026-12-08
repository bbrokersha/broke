import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Razer Huntsman V2 opens as a keyboard; game mode and polling are changed and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Answers only with the transaction ids OpenRazer uses on this model.
    const st = {
      game: 0,
      bright: 200,
      rate: 0x08,
      keyswitch: 0x14,
      writes: [] as number[][],
    };
    const tids: Record<number, number> = {
      0x0300: 0x1f,
      0x0f04: 0x1f,
      0x0040: 0x1f,
      0x0202: 0x1f,
      0x0215: 0x1f,
    };
    let last = new Uint8Array(90);
    const k: any = Object.assign(new EventTarget(), {
      vendorId: 0x1532,
      productId: 0x026c,
      productName: "Razer Huntsman V2",
      opened: false,
      collections: [
        {
          usagePage: 1,
          usage: 6,
          featureReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] },
          ],
        },
      ],
      async open() {
        k.opened = true;
      },
      async close() {
        k.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        last = p.slice();
        const a = p.slice(8);
        const key = (p[6] << 8) | (p[7] & 0x7f);
        if (tids[key] !== p[1] || p[7] & 0x80) return;
        st.writes.push([p[1], p[6], p[7], a[0], a[1], a[2]]);
        if (key === 0x0300) st.game = a[2];
        if (key === 0x0f04) st.bright = a[2];
        if (key === 0x0040) st.rate = a[1];
        if (key === 0x0202) st.keyswitch = a[1];
      },
      async receiveFeatureReport() {
        const r = last.slice();
        const a = last.slice(8);
        const key = (last[6] << 8) | (last[7] & 0x7f);
        if (tids[key] !== last[1]) {
          r[0] = 0;
          return new DataView(r.buffer);
        }
        r[0] = 0x02;
        if (key === 0x0300) r.set([a[0], a[1], st.game], 8);
        if (key === 0x0f04) r.set([a[0], a[1], st.bright], 8);
        if (key === 0x0040) r.set([0, st.rate], 8);
        if (key === 0x0202) r.set([0, st.keyswitch], 8);
        return new DataView(r.buffer);
      },
    });
    (window as any).kbd = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [k]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Keyboard controls" });
  await expect(
    panel.getByRole("heading", { name: "Razer Huntsman V2" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Keyswitch optimisation" }),
  ).toContainText("Typing", { timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Backlight brightness" }),
  ).toContainText("78");
  await expect(panel.getByText("forgets it when unplugged")).toBeVisible();
  expect(await page.evaluate(() => (window as any).kbd.writes.length)).toBe(0);

  const game = panel.getByRole("region", { name: "Game mode" });
  await game.getByRole("radio", { name: "On" }).click();
  await game.getByRole("button", { name: "Apply game mode" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Game mode applied and read back",
    { timeout: 15000 },
  );
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "8000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  const st = await page.evaluate(() => (window as any).kbd);
  expect(st.writes).toEqual([
    [0x1f, 3, 0, 0, 8, 1],
    [0x1f, 0, 0x40, 0, 1, 0],
  ]);
  // The mouse panel is not shown for a keyboard.
  await expect(
    page.getByRole("region", { name: "Razer controls" }),
  ).toHaveCount(0);
  await panel.screenshot({ path: "outputs/broke-razer-keyboard-panel.png" });
});
