import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated MCHOSE A7 V3 by cable (0x3837:0x4030). */
test("an MCHOSE mouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let settings = [0, 0x31, 0x31, 3, 0, 0x30, 0, 4, 4];
    const st = { writes: [] as number[][] };
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x3837,
      productId: 0x4030,
      productName: "MCHOSE A7 V3",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        { usagePage: 0xff01, usage: 2, outputReports: [{ reportId: 77 }] },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, f: Uint8Array) {
        const command = f[3] | (f[4] << 8);
        const data = [...f.slice(7, 7 + f[2])];
        let payload = [0];
        if (command === 0x0900) {
          payload = new Array(14).fill(0);
          payload[12] = 81;
        }
        if (command === 0x0901) payload = [0, 9];
        if (command === 0x0002) payload = [...settings, 0, 0, 0];
        if (command === 0x0003)
          payload = [0, 0, 2, 0, 0, 0x90, 0x01, 0x20, 0x03];
        if (command === 0x0102) {
          st.writes.push(data);
          settings = data.slice(0, 9);
        }
        const r = new Uint8Array(63);
        r.set([1, 0, payload.length, command & 255, command >> 8, 0, 0]);
        r.set(payload, 7);
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 77,
              data: new DataView(r.buffer),
            }),
          ),
        );
      },
    });
    (window as any).mchose = st;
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
    panel.getByRole("heading", { name: "MCHOSE A7 V3" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 8000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).mchose.writes)).toEqual([
    [0, 0x60, 0x60, 3, 0, 0x30, 0, 4, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ]);
  await page.screenshot({
    path: "outputs/broke-mchose-panel.png",
    fullPage: true,
  });
});
