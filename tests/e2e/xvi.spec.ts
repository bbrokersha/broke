import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated WLmouse HUAN (0x36A7:0xA864) answering feature report 0. */
test("a WLmouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const st = { rate: 1, writes: [] as number[][] };
    let reply = new Uint8Array(64);
    const m: any = {
      vendorId: 0x36a7,
      productId: 0xa864,
      productName: "HUAN",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        {
          usagePage: 0xffff,
          usage: 0,
          featureReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        const [category, opcode] = [p[4], p[5]];
        const reads: Record<string, number[]> = {
          "0:133": [1],
          "0:129": [1, 0, 2, 7],
          "0:131": [0, 64],
          "0:136": [1, 4],
          "0:135": [1, 1, 44],
          "1:128": [1, st.rate],
          "1:129": [1, 2, 1, 144, 1, 144, 3, 32, 3, 32],
          "1:130": [1, 1],
          "1:136": [1, 1, 3],
          "1:137": [1, 1],
          "1:132": [1, 0],
          "1:138": [1, 0],
        };
        if (!(opcode & 0x80)) {
          st.writes.push([category, opcode, p[6], p[7]]);
          if (category === 1 && opcode === 0) st.rate = p[7];
        }
        reply = new Uint8Array(64);
        const value = reads[`${category}:${opcode}`] ?? [];
        reply.set([0xa1, 0, 2, p[3], category, opcode, ...value]);
      },
      async receiveFeatureReport() {
        return new DataView(reply.slice().buffer);
      },
    };
    (window as any).xvi = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [m]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "WLmouse HUAN" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "64",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).xvi.writes.length)).toBe(0);
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).xvi.writes)).toEqual([
    [1, 0, 1, 64],
  ]);
  await page.screenshot({
    path: "outputs/broke-wlmouse-panel.png",
    fullPage: true,
  });
});
