import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * A Redragon Predator M612 with the Holtek memory map OpenMouse (7b3b657,
 * src/redragon/holtek.ts) documents: reads F2, writes F3 only between
 * F5 00 and F5 01, feature report 2.
 */
async function fakeM612(page: Page) {
  await page.addInitScript(() => {
    const mem = new Uint8Array(0x500);
    mem.set([1, 0], 0x2c); // profile 2
    mem[0x102] = 1; // its active stage 2
    [0x0e, 0x1b, 0x35, 0x4f, 0x6a].forEach((v, i) =>
      mem.set([1, v, 0, v, 0], 0x104 + 6 * i),
    );
    mem.set([2, 0, 2, 0, 2, 0, 2, 0, 2, 0], 0x32); // 500 Hz everywhere
    const writes: number[][] = [];
    const outside: number[] = [];
    let session = false;
    let answer: number[] = [];
    const mouse: any = {
      vendorId: 0x04d9,
      productId: 0xfc61,
      productName: "Redragon",
      opened: false,
      collections: [
        {
          usagePage: 0xffa0,
          usage: 0x01,
          featureReports: [{ reportId: 2, items: [] }],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendFeatureReport(_id: number, p: Uint8Array) {
        const [cmd, lo, hi, len] = p;
        const at = lo | (hi << 8);
        if (cmd === 0xf2)
          answer = [
            ...[8, lo, 0x32 + hi, len, 0, 0xfa, 0xfa],
            ...mem.slice(at, at + len),
          ];
        else if (cmd === 0xf5) session = p[1] === 0;
        else if (cmd === 0xf3) {
          if (!session) outside.push(at);
          writes.push([at, ...p.slice(7, 7 + len)]);
          mem.set(p.slice(7, 7 + len), at);
        }
      },
      async receiveFeatureReport() {
        const d = new Uint8Array(15);
        d.set(answer);
        return new DataView(d.buffer);
      },
    };
    (window as any).redragon = { mem, writes, outside };
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [mouse]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("a Redragon M612 is read and changed with readback inside a session", async ({
  page,
}) => {
  await fakeM612(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(panel.getByRole("heading", { name: /Redragon/ })).toBeVisible({
    timeout: 15000,
  });
  await expect(
    panel.getByRole("region", { name: "Sensitivity" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).redragon.writes.length),
  ).toBe(0);

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 1000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  // Profile 2's rate byte only; the others stay at 500 Hz.
  expect(
    await page.evaluate(() => [
      ...(window as any).redragon.mem.slice(0x32, 0x38),
    ]),
  ).toEqual([2, 0, 1, 0, 2, 0]);

  const profile = panel.getByRole("region", { name: "Onboard profile" });
  await profile
    .getByRole("radio", { name: "Onboard profile Profile 1" })
    .click();
  await profile.getByRole("button", { name: "Switch profile" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Profile applied and read back",
    { timeout: 20000 },
  );
  // Only the profile byte is written outside the F5 session.
  const r = await page.evaluate(() => (window as any).redragon);
  expect(r.mem[0x2c]).toBe(0);
  expect([...new Set(r.outside)]).toEqual([0x2c]);
  await panel.screenshot({ path: "outputs/broke-redragon-panel.png" });
});
