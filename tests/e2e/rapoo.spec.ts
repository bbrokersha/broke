import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/** An emulated Rapoo receiver (0x24AE:0x1B04) holding a settings memory. */
test("a Rapoo mouse is recognised, read and changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const memory = new Uint8Array(0x2600);
    const at = (o: number) => 0x600 + o;
    memory.set([1, 4, 0, 0, 4, 1], at(640));
    memory.set([2, 8, 10, 3, 0, 0], at(704));
    memory[at(662)] = 1;
    [400, 800].forEach((d, i) => {
      memory.set([d & 255, d >> 8], at(648 + i * 2));
      memory.set([d & 255, d >> 8], at(712 + i * 2));
    });
    const st = { writes: [] as number[][] };
    let reply: number[] = [];
    const m: any = {
      vendorId: 0x24ae,
      productId: 0x1b04,
      productName: "Rapoo",
      opened: false,
      collections: [
        { usagePage: 1, usage: 2 },
        { usagePage: 0xff00, usage: 2 },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, f: Uint8Array) {
        const address = f[3] | (f[4] << 8);
        if (f[1] === 0xa5) {
          st.writes.push([address, ...f.slice(7)]);
          memory.set(f.slice(7), address);
        }
        reply = [8, 1, 0, 0, 0, ...memory.slice(address, address + f[2])];
      },
      async receiveFeatureReport() {
        return new DataView(Uint8Array.from(reply).buffer);
      },
    };
    (window as any).rapoo = st;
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
    panel.getByRole("heading", { name: /Rapoo VT.* receiver/ }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  expect(await page.evaluate(() => (window as any).rapoo.writes.length)).toBe(
    0,
  );
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 15000 },
  );
  expect(await page.evaluate(() => (window as any).rapoo.writes)).toEqual([
    [0x600 + 640, 130],
  ]);
  await page.screenshot({
    path: "outputs/broke-rapoo-panel.png",
    fullPage: true,
  });
});
