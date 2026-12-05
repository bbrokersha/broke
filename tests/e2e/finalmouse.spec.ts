import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated Finalmouse Ultralight X dongle (0x361D:0x0100). */
test("a Finalmouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const values: Record<number, number[]> = {
      16: [0x20, 0x03],
      17: [0xe8, 0x03],
      18: [1],
      21: [1],
      38: [73, 0, 0],
      12: [0x31],
    };
    const st = { writes: [] as number[][] };
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x361d,
      productId: 0x100,
      productName: "ULX",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        { usagePage: 0xff00, usage: 1 },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, f: Uint8Array) {
        const command = f[1] & 127;
        if (f[2]) {
          st.writes.push([command, ...f.slice(3, 3 + f[2])]);
          values[command] = [...f.slice(3, 3 + f[2])];
          return;
        }
        const value = values[command === 3 ? 16 : command === 4 ? 17 : command];
        const reply = Uint8Array.from([
          2 + value.length,
          f[1],
          value.length,
          ...value,
        ]);
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 5,
              data: new DataView(reply.buffer),
            }),
          ),
        );
      },
    });
    (window as any).fm = st;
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
    panel.getByRole("heading", { name: "Finalmouse Ultralight X dongle" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).fm.writes)).toEqual([
    [17, 0xa0, 0x0f],
  ]);
});
