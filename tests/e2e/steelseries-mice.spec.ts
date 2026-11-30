import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An emulated Aerox 3 Wireless dongle that behaves as rivalcfg describes:
 * wireless commands carry the 0x40 flag and are answered with a 64-byte
 * read back; 0xD2 answers the battery level (byte 1, bit 7 charging).
 */
test("SteelSeries Aerox 3 Wireless: battery read, polling rate sent with save", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const sent: number[][] = [];
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x1038,
      productId: 0x1838,
      productName: "SteelSeries Aerox 3 Wireless",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2, inputReports: [] },
        {
          usagePage: 0xffc0,
          usage: 1,
          inputReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
          ],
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
      async sendReport(_id: number, p: Uint8Array) {
        sent.push([...p.slice(0, 4)]);
        const reply = new Uint8Array(64);
        reply[0] = p[0];
        if (p[0] === 0xd2) reply[1] = 17; // (17 − 1) × 5 = 80 %, not charging
        queueMicrotask(() =>
          mouse.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 0,
              data: new DataView(reply.buffer),
            }),
          ),
        );
      },
    });
    (window as any).sent = sent;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [mouse]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "SteelSeries controls" });
  await expect(panel.getByRole("heading", { level: 2 })).toContainText(
    "Aerox 3 Wireless",
    { timeout: 15000 },
  );
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "80",
  );
  await expect(panel).toContainText("Buttons mapping");
  const polling = panel.getByRole("region", { name: "Polling rate" });
  await polling.getByLabel("Polling rate").selectOption("500");
  await polling.getByRole("button", { name: "Send polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText("cannot be confirmed", {
    timeout: 10000,
  });
  // Battery, then polling rate 0x6B with 500 Hz = 1, then save 0x51.
  expect(await page.evaluate(() => (window as any).sent)).toEqual([
    [0xd2, 0, 0, 0],
    [0x6b, 1, 0, 0],
    [0x51, 0, 0, 0],
  ]);
});
