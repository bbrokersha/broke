import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Razer mouse is recognised, read and its DPI changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const st = { dpi: [800, 800], writes: 0 };
    let last = new Uint8Array(90);
    const m: any = {
      vendorId: 0x1532,
      productId: 0x0084,
      productName: "Razer DeathAdder V2",
      opened: false,
      collections: [
        {
          usagePage: 1,
          usage: 2,
          featureReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] },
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
        last = p.slice();
      },
      async receiveFeatureReport() {
        const r = last.slice();
        const a = last.slice(8);
        const cmd = (last[6] << 8) | last[7];
        r[0] = 0x02;
        if (cmd === 0x0081) r.set([1, 0], 8);
        else if (cmd === 0x0485)
          r.set(
            [
              a[0],
              st.dpi[0] >> 8,
              st.dpi[0] & 0xff,
              st.dpi[1] >> 8,
              st.dpi[1] & 0xff,
            ],
            8,
          );
        else if (cmd === 0x0405) {
          st.writes++;
          st.dpi = [(a[1] << 8) | a[2], (a[3] << 8) | a[4]];
        } else if (cmd === 0x0085)
          r[8] = 0x01; // 1000 Hz (classic)
        else r[0] = 0x05; // not supported
        return new DataView(r.buffer);
      },
    };
    (window as any).razer = st;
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
  const panel = page.getByRole("region", { name: "Razer controls" });
  await expect(panel).toContainText("firmware v1.0", { timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Polling rate" }),
  ).toContainText("1000");
  // Nothing unsupported is shown.
  await expect(panel.getByRole("region", { name: "Battery" })).toHaveCount(0);
  const dpi = panel.getByRole("region", { name: "Sensitivity" });
  await dpi.getByLabel("X sensitivity").fill("1800");
  await dpi.getByLabel("Y sensitivity").fill("1800");
  await dpi.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "DPI applied and read back",
    {
      timeout: 10000,
    },
  );
  await expect(dpi).toContainText("1800");
  expect(await page.evaluate(() => (window as any).razer.writes)).toBe(1);
});
