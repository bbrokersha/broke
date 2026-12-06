import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated Endgame Gear OP1 8K by cable (0x3367:0x1964). */
test("an Endgame Gear mouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const block = new Uint8Array(1041);
    block.set([0xa0, 1]);
    block[21] = 8;
    block[25] = 1;
    block[30] = 2;
    block.set([0, 0x90, 1, 0x90, 1, 0, 0x20, 3, 0x20, 3], 51);
    const st = { stores: [] as number[] };
    let loaded = false;
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x3367,
      productId: 0x1964,
      productName: "Endgame Gear OP1 8K",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        {
          usagePage: 0xff01,
          usage: 2,
          featureReports: [{ reportId: 0xa1 }, { reportId: 0xa0 }],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(id: number, data: Uint8Array) {
        loaded = id === 0xa1 && data[0] === 0x12;
        if (id === 0xa0) {
          block.set(data, 1);
          block[1] = 1;
          st.stores.push(data[20]);
        }
      },
      async receiveFeatureReport(id: number) {
        const out = loaded ? block.slice() : Uint8Array.of(id, 1);
        out[0] = id;
        return new DataView(out.buffer);
      },
    });
    (window as any).egg = st;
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
    panel.getByRole("heading", { name: "Endgame Gear OP1 8K" }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 8000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  // One store; payload byte 20 is the polling divider.
  expect(await page.evaluate(() => (window as any).egg.stores)).toEqual([1]);
  const click = panel.getByRole("region", { name: "Click filter" });
  await click.getByLabel("Click filter time").fill("7");
  await click.getByRole("button", { name: "Apply click filter" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Left click filter applied and read back",
    { timeout: 15000 },
  );
  await expect(click.getByRole("radio", { name: "Left button" })).toContainText(
    "7 ms",
  );
  await page.screenshot({
    path: "outputs/broke-endgame-panel.png",
    fullPage: true,
  });
});
