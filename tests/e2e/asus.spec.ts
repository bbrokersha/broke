import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An emulated ASUS ROG Chakram Core keeping its settings in the layout
 * libratbag reads: 4 presets (raw × 50 + 50, doubled), rate index after
 * them, 3 lights in one reply.
 */
test("ASUS ROG Chakram Core: read, report rate changed, saved and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const st = {
      dpi: [7, 15, 31, 63],
      rate: 3,
      response: 1,
      snap: 0,
      writes: [] as number[][],
      saves: 0,
    };
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x0b05,
      productId: 0x1958,
      productName: "ROG CHAKRAM CORE",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2, inputReports: [] },
        {
          usagePage: 0xff01,
          usage: 1,
          outputReports: [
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
      async sendReport(_id: number, d: Uint8Array) {
        const cmd = d[0] | (d[1] << 8);
        const r = new Uint8Array(64);
        r[0] = d[0];
        r[1] = d[1];
        if (cmd === 0x0012) r[11] = 1;
        else if (cmd === 0x0412) {
          st.dpi.forEach((v, i) => (r[4 + i * 2] = v));
          r[12] = st.rate;
          r[14] = st.response;
          r[16] = st.snap;
        } else if (cmd === 0x0312)
          r.set([0, 4, 255, 0, 0, 0, 4, 255, 0, 0, 0, 4, 255, 0, 0], 4);
        else if (cmd === 0x3151) {
          st.writes.push([...d.slice(0, 6)]);
          if (d[2] === 4) st.rate = d[4];
        } else if (cmd === 0x0350) st.saves++;
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 0,
              data: new DataView(r.buffer),
            }),
          ),
        );
      },
    });
    (window as any).asus = st;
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
  const panel = page.getByRole("region", { name: "ASUS controls" });
  await expect(
    panel.getByRole("heading", { name: "ASUS ROG Chakram Core" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Sensitivity" }),
  ).toContainText("800");
  const rate = panel.getByRole("region", { name: "Report rate" });
  await expect(rate).toContainText("1000");
  await rate.getByRole("radio", { name: "500 Hz" }).click();
  await rate.getByRole("button", { name: "Apply rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Report rate applied and read back",
    { timeout: 10000 },
  );
  const st = await page.evaluate(() => (window as any).asus);
  // Field 4 (after 4 presets) = rate, index 2 = 500 Hz; then one save.
  expect(st.writes).toEqual([[0x51, 0x31, 4, 0, 2, 0]]);
  expect(st.saves).toBe(1);
  await expect(rate).toContainText("500");
});
