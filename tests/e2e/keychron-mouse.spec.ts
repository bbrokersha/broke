import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated Keychron M6 8K by cable (0x3434:0xd049). */
test("a Keychron mouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const status = new Uint8Array(63);
    status[0] = 0x06;
    status[2] = 0x21;
    [400, 800, 1600, 3200].forEach((d, i) =>
      status.set([d & 255, d >> 8], 5 + i * 2),
    );
    status.set([0x11, 4, 4, 5, 66], 15);
    status.set([0, 1, 2, 3, 4, 5, 6], 43);
    const writes: number[] = [];
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x3434,
      productId: 0xd049,
      productName: "Keychron M6 8K",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        {
          usagePage: 0xffc1,
          usage: 1,
          outputReports: [{ reportId: 0xb3 }, { reportId: 0xb5 }],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(id: number, p: Uint8Array) {
        let reply = status.slice();
        if (id === 0xb5) {
          reply = new Uint8Array(20);
          if (p[0] === 0x02) reply.set([0x02, 6]);
          else {
            writes.push(p[0]);
            if (p[0] === 0x41) status[2] = (p[1] << 4) | (status[2] & 15);
            if (p[0] === 0x43) status[17] = p[1];
            reply.set([0xe4, 0, p[0]]);
          }
        }
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: id + 1,
              data: new DataView(reply.buffer),
            }),
          ),
        );
      },
    });
    (window as any).keychronWrites = writes;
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
    panel.getByRole("heading", { name: "Keychron M6 8K" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("66%");
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 8000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  // Exactly one write: the polling gear.
  expect(await page.evaluate(() => (window as any).keychronWrites)).toEqual([
    0x41,
  ]);
  await page.screenshot({
    path: "outputs/broke-keychron-mouse-panel.png",
    fullPage: true,
  });
});
