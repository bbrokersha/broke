import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An emulated NK NANO receiver (0x373B:0x1216) with an A9 Plus NK behind
 * it, on the 0xFF05 interface. Mouse commands sent with the wrong target
 * byte get no answer, as on the hardware.
 */
async function fakeReceiver(page: Page) {
  await page.addInitScript(() => {
    const config = [0, 0, 0, 1, 0, 5, 1, 0, 0, 120, 0, 4, 0, 0, 0, 0, 0];
    const memory = new Uint8Array(256);
    memory.set([1, 8], 1);
    [400, 800, 1600, 3200].forEach((dpi, i) =>
      memory.set(
        [dpi & 255, dpi >> 8, dpi & 255, dpi >> 8, 0, 0, 255, 0],
        3 + i * 8,
      ),
    );
    const reads: Record<number, number[]> = {
      0x81: [1],
      0x89: [0, 2, 13, 0, 0, 0],
      0x07: [76],
      0x0f: [0],
      0x1c: [1, 0, 14],
      0x88: [1, 0, 19],
      0x1a: [1], // receiver, 4K
    };
    const writes: number[][] = [];
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x373b,
      productId: 0x1216,
      productName: "NK mouse NANO dongle",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        {
          usagePage: 0xff05,
          usage: 1,
          outputReports: [
            { reportId: 8, items: [{ reportSize: 8, reportCount: 63 }] },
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
        const target = p[4];
        const command = p[5];
        const sent = [...p.slice(7, 7 + p[6])];
        const forReceiver = [0x1a, 0x81, 0x88].includes(command);
        if (target !== (forReceiver ? 0 : 1)) return;
        let value = reads[command] ?? [0];
        if (command === 0x09) value = config;
        else if (command === 0x17)
          value = [...sent.slice(0, 3), ...memory.slice(sent[0], sent[0] + 10)];
        else if (!(command in reads)) {
          writes.push([command, ...sent]);
          if (command === 0x01) config[2] = sent[0];
          if (command === 0x02) {
            memory.set(sent.slice(1, 9), 3 + sent[0] * 8);
            if (sent[9]) memory[1] = sent[0];
          }
        }
        const data = new Uint8Array(63);
        data.set([0x72, 0, 0x3b, target, command, value.length, ...value]);
        queueMicrotask(() =>
          m.dispatchEvent(
            Object.assign(new Event("inputreport"), {
              reportId: 8,
              data: new DataView(data.buffer),
            }),
          ),
        );
      },
    });
    (window as any).nk = writes;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [m]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("a newer ATK mouse behind its receiver is read and changed with readback", async ({
  page,
}) => {
  await fakeReceiver(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "ATK controls" });
  await expect(
    panel.getByRole("heading", { name: "ATK A9 Plus NK" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("not yet checked on a physical mouse");
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "76",
  );
  // Opening only read.
  expect(await page.evaluate(() => (window as any).nk.length)).toBe(0);

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await expect(rate.getByRole("radio", { name: "8000 Hz" })).toBeDisabled();
  await rate.getByRole("radio", { name: "4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 10000 },
  );

  const dpi = panel.getByRole("region", { name: "Sensitivity" });
  await dpi.getByRole("radio", { name: /Stage 3/ }).click();
  await dpi.getByRole("button", { name: "Apply DPI stage" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "DPI stage applied and read back",
    { timeout: 10000 },
  );
  await expect(dpi.locator(".module-value")).toContainText("1600");
  expect(await page.evaluate(() => (window as any).nk)).toEqual([
    [0x01, 5],
    [0x02, 2, 0x40, 6, 0x40, 6, 0, 0, 255, 0, 1],
  ]);
  await page.screenshot({
    path: "outputs/broke-atk-nk-panel.png",
    fullPage: true,
  });
});
