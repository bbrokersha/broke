import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An emulated Glorious Model O (firmware V103) answering the feature
 * reports libratbag uses: commands on report 5, a 131-byte settings block
 * on report 4.
 */
test("Glorious Model O: model by firmware, block read, rate rewritten and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const block = Array(131).fill(0);
    block[0] = 4;
    block[1] = 0x11;
    block[9] = 0x06; // PMW3360
    block[10] = 4; // 1000 Hz
    block[11] = 3 | (1 << 4);
    block[12] = ~0b111 & 0xff;
    block.splice(13, 3, 3, 7, 15);
    block[53] = 0xff; // no lights
    const st = { block, writes: [] as number[][], last: 0 };
    const m: any = {
      vendorId: 0x258a,
      productId: 0x0036,
      productName: "Model O",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        {
          usagePage: 0xff00,
          usage: 1,
          featureReports: [
            { reportId: 5, items: [{ reportSize: 8, reportCount: 5 }] },
            { reportId: 4, items: [{ reportSize: 8, reportCount: 519 }] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(id: number, d: Uint8Array) {
        if (id === 5) st.last = d[0];
        else {
          const full = [id, ...d];
          st.writes.push(full.slice(0, 12));
          st.block = full.slice(0, full[3] + 8);
          st.block[3] = 0;
        }
      },
      async receiveFeatureReport(id: number) {
        let out: number[];
        if (id === 5) {
          out = [5, st.last, 0, 0, 0, 0];
          if (st.last === 1) out.splice(2, 4, 86, 49, 48, 51); // "V103"
          if (st.last === 2) out[2] = 1;
          if (st.last === 0x1a) out[2] = 4;
        } else out = st.block;
        return new DataView(new Uint8Array(out).buffer);
      },
    };
    (window as any).sino = st;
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
  const panel = page.getByRole("region", { name: "SinoWealth controls" });
  await expect(
    panel.getByRole("heading", {
      name: "Glorious Model O/O- (updated firmware)",
    }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Sensitivity" }),
  ).toContainText("400");
  await expect(panel.getByRole("region", { name: "Lights" })).toHaveCount(0);
  const rate = panel.getByRole("region", { name: "Report rate" });
  await rate.getByRole("radio", { name: "250 Hz" }).click();
  await rate.getByRole("button", { name: "Apply rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Report rate applied and read back",
    { timeout: 10000 },
  );
  const st = await page.evaluate(() => (window as any).sino);
  // Whole block back on report 4: profile-1 command, size − 8, rate raw 2.
  expect(st.writes).toHaveLength(1);
  expect(st.writes[0].slice(0, 4)).toEqual([4, 0x11, 0, 123]);
  expect(st.writes[0][10]).toBe(2);
  await expect(rate).toContainText("250");
});
