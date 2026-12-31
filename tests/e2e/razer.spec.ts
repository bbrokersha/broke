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

test("a Razer Viper Ultimate receiver: DPI stages applied with readback, logo and charging light sent", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const st: any = {
      active: 2,
      stages: [
        [400, 400],
        [800, 800],
        [1600, 1600],
      ],
      sent: [] as number[][],
    };
    let last = new Uint8Array(90);
    const be = (v: number) => [v >> 8, v & 0xff];
    const m: any = {
      vendorId: 0x1532,
      productId: 0x007b,
      productName: "Razer Viper Ultimate Dongle",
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
        if (!(p[7] & 0x80)) st.sent.push([...p.slice(6, 8 + p[5])]);
      },
      async receiveFeatureReport() {
        const r = last.slice();
        const a = last.slice(8);
        const cmd = (last[6] << 8) | last[7];
        // Settings answer to 0xFF, lighting to 0x3F.
        if (last[1] !== (last[6] === 0x0f ? 0x3f : 0xff)) {
          r[0] = 0;
          return new DataView(r.buffer);
        }
        r[0] = 0x02;
        if (cmd === 0x0081) r.set([1, 6], 8);
        else if (cmd === 0x0780) r.set([0, 204], 8);
        else if (cmd === 0x0485)
          r.set([0, ...st.stages[st.active - 1].flatMap(be)], 8);
        else if (cmd === 0x0486)
          r.set(
            [
              1,
              st.active,
              st.stages.length,
              ...st.stages.flatMap((d: number[], i: number) => [
                i + 1,
                ...d.flatMap(be),
                0,
                0,
              ]),
            ],
            8,
          );
        else if (cmd === 0x0406) {
          st.active = a[1];
          st.stages = Array.from({ length: a[2] }, (_, i) => {
            const o = 4 + i * 7;
            return [(a[o] << 8) | a[o + 1], (a[o + 2] << 8) | a[o + 3]];
          });
        } else if (cmd === 0x0085) r[8] = 1;
        else if (cmd === 0x0783) r.set(be(300), 8);
        else if (cmd === 0x0781) r[8] = 0x26;
        else if (cmd === 0x0f84) r[10] = 255;
        return new DataView(r.buffer);
      },
    };
    (window as any).viper = st;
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
  await expect(
    panel.getByRole("heading", { name: "Razer Viper Ultimate", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    panel.getByRole("region", { name: "Battery", exact: true }),
  ).toContainText("80");
  await expect(
    panel.getByRole("region", { name: "Low-battery warning" }),
  ).toContainText("15");

  const stages = panel.getByRole("region", { name: "DPI stages" });
  await stages.getByRole("radio", { name: "4 stages" }).click();
  await stages.getByLabel("Stage 4 X").fill("3200");
  await stages.getByLabel("Stage 4 Y").fill("20050"); // over the sensor's limit
  const applyStages = stages.getByRole("button", { name: "Apply DPI stages" });
  await expect(applyStages).toBeDisabled();
  await stages.getByLabel("Stage 4 Y").fill("3200");
  await stages.getByRole("radio", { name: "Use stage 4" }).click();
  await applyStages.click();
  await expect(panel.getByRole("status")).toContainText(
    "DPI stages applied and read back",
    { timeout: 15000 },
  );
  await expect(stages).toContainText("4 / 4");
  expect(await page.evaluate(() => (window as any).viper.stages[3])).toEqual([
    3200, 3200,
  ]);

  const logo = panel.getByRole("region", { name: "Logo effect" });
  await logo.getByRole("radio", { name: "Reactive to clicks" }).click();
  await logo.getByLabel("Logo colour").fill("#0a0b0c");
  await logo.getByRole("button", { name: "Send logo effect" }).click();
  await expect(panel.getByRole("status")).toContainText("cannot be confirmed", {
    timeout: 10000,
  });
  const dock = panel.getByRole("region", { name: "Charging light" });
  await dock.getByRole("radio", { name: "Show one colour" }).click();
  await dock.getByLabel("Charging colour", { exact: true }).fill("#010203");
  await dock.getByRole("button", { name: "Send charging light" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).viper.sent.slice(1)))
    .toEqual([
      [0x0f, 0x02, 1, 4, 5, 0, 2, 1, 10, 11, 12],
      [0x03, 0x10, 1],
      [0x03, 0x01, 0, 3, 1, 2, 3],
    ]);
  await panel.screenshot({ path: "outputs/broke-viper-ultimate-panel.png" });
});
