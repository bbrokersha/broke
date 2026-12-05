import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated G-Wolves HTS Plus by cable (0x33E4:0x5418). */
test("a G-Wolves mouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const memory = new Uint8Array(256);
    const pair = (a: number, v: number) => memory.set([v, 85 - v], a);
    pair(0, 1);
    pair(2, 2);
    pair(4, 0);
    pair(10, 1);
    pair(171, 1);
    pair(173, 60);
    pair(175, 0);
    pair(177, 0);
    pair(225, 0);
    // 400 and 800 DPI rows: [x, y, high, 85 - sum].
    memory.set([7, 7, 0, 71, 15, 15, 0, 55], 12);
    const st = { writes: [] as number[][] };
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x33e4,
      productId: 0x5418,
      productName: "HTS",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        { usagePage: 0xff02, usage: 2, outputReports: [{ reportId: 8 }] },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, p: Uint8Array) {
        const [command, , hi, lo, length] = p;
        const address = (hi << 8) | lo;
        const r = new Uint8Array(16);
        r.set(p.slice(0, 5));
        if (command === 7) {
          st.writes.push([address, ...p.slice(5, 5 + length)]);
          memory.set(p.slice(5, 5 + length), address);
        }
        if (command === 8) r.set(memory.slice(address, address + length), 5);
        if (command === 18) r.set([1, 5], 5);
        if (command === 4) r.set([66, 0], 5);
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 8,
              data: new DataView(r.buffer),
            }),
          ),
        );
      },
    });
    (window as any).gw = st;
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
    panel.getByRole("heading", { name: "G-Wolves HTS Plus" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).gw.writes)).toEqual([
    [0, 0x20, 53],
  ]);
  await page.screenshot({
    path: "outputs/broke-gwolves-panel.png",
    fullPage: true,
  });
});
