import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("an Arctis Nova 7 is recognised, its battery read and sidetone sent (marked unconfirmed)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const log = { sent: [] as number[][] };
    const h: any = Object.assign(new EventTarget(), {
      vendorId: 0x1038,
      productId: 0x227e,
      productName: "Arctis Nova 7",
      opened: false,
      collections: [
        {
          usagePage: 0xffc0,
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
        log.sent.push([...d.slice(0, 3)]);
        if (d[0] !== 0xb0) return;
        const r = new Uint8Array(64);
        r.set([0xb0, 0, 62, 0x03, 55, 45]);
        queueMicrotask(() =>
          h.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 0,
              data: new DataView(r.buffer),
            }),
          ),
        );
      },
    });
    (window as any).hs = log;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [h]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#headphones$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Headset controls" });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "62",
    {
      timeout: 15000,
    },
  );
  await expect(panel.getByRole("region", { name: "ChatMix" })).toContainText(
    "55 / 45",
  );
  await panel.getByLabel("Sidetone level").fill("2");
  await panel.getByRole("button", { name: "Send sidetone" }).click();
  await expect(panel.getByRole("status")).toContainText("cannot be confirmed", {
    timeout: 10000,
  });
  const sent: number[][] = await page.evaluate(() => (window as any).hs.sent);
  expect(sent).toContainEqual([0x39, 2, 0]);
  expect(sent).toContainEqual([0x09, 0, 0]);
});
