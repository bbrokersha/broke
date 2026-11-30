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

test("an Arctis Nova 3 (wired, nothing to read): EQ preset and mute light sent as feature report 6", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const log = { feature: [] as number[][], output: 0 };
    const h: any = Object.assign(new EventTarget(), {
      vendorId: 0x1038,
      productId: 0x12ec,
      productName: "Arctis Nova 3",
      opened: false,
      collections: [
        {
          usagePage: 0xffc0,
          usage: 1,
          featureReports: [
            { reportId: 6, items: [{ reportSize: 8, reportCount: 63 }] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport() {
        log.output++;
      },
      async sendFeatureReport(id: number, d: Uint8Array) {
        log.feature.push([id, ...d.slice(0, 7)]);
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
  await expect(panel).toContainText("reports nothing back", {
    timeout: 15000,
  });
  await expect(panel.getByRole("region", { name: "Battery" })).toHaveCount(0);
  await panel.getByRole("radio", { name: "Equaliser preset Bass" }).click();
  await panel.getByRole("button", { name: "Send preset" }).click();
  await expect(panel.getByRole("status")).toContainText("cannot be confirmed", {
    timeout: 10000,
  });
  await panel.getByRole("slider", { name: "Mute light brightness" }).fill("2");
  await panel
    .getByRole("button", { name: "Send mute light brightness" })
    .click();
  await expect(panel.getByRole("status")).toContainText("Mute light", {
    timeout: 10000,
  });
  const log = await page.evaluate(() => (window as any).hs);
  expect(log.feature).toEqual([
    [6, 0x33, 0x1c, 0x19, 0x11, 0x14, 0x14, 0x14],
    [6, 0x09, 0, 0, 0, 0, 0, 0],
    [6, 0xae, 2, 0, 0, 0, 0, 0],
    [6, 0x09, 0, 0, 0, 0, 0, 0],
  ]);
  expect(log.output).toBe(0);
});
