import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * A Dareu A950 PRO Mg receiver with the memory layout OpenMouse (7b3b657,
 * src/dareu/index.ts) reads: report 8, one checksum byte after each value,
 * replies as input reports.
 */
async function fakeA950(page: Page) {
  await page.addInitScript(() => {
    const sum = (b: number[]) => {
      let s = 0;
      for (let i = 0; i < b.length - 1; i++) s += b[i];
      return (s < 55 ? 85 - s : 341 - s) & 255;
    };
    const seal = (b: number[]) => [...b, sum([...b, 0])];
    const mem = new Uint8Array(0x200);
    const one = (a: number, v: number) => mem.set(seal([v]), a);
    one(0, 1); // 1000 Hz
    one(2, 3); // three stages
    one(4, 1); // second active
    [15, 31, 63].forEach((id, i) => mem.set(seal([id, id, 0]), 12 + i * 4));
    one(76, 1);
    one(78, 127);
    one(80, 3);
    one(82, 1);
    one(173, 6);
    one(181, 1);
    one(183, 30);
    const writes: number[][] = [];
    const listeners = new Set<(e: unknown) => void>();
    const emit = (bytes: number[]) => {
      const d = new Uint8Array(16);
      d.set(bytes);
      for (const l of [...listeners])
        l({ reportId: 8, data: new DataView(d.buffer) });
    };
    const mouse: any = {
      vendorId: 0x260d,
      productId: 0x1114,
      productName: "2.4G Receiver",
      opened: false,
      collections: [
        { usagePage: 0xff05, usage: 0x00 },
        { usagePage: 0xff02, usage: 0x02 },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      addEventListener: (_: string, l: any) => listeners.add(l),
      removeEventListener: (_: string, l: any) => listeners.delete(l),
      async sendReport(_id: number, p: Uint8Array) {
        const [cmd, , hi, lo, len] = p;
        const at = (hi << 8) | lo;
        setTimeout(() => {
          if (cmd === 3) return emit([3, 0, 0, 0, 0, 1]);
          if (cmd === 4) return emit([4, 0, 0, 0, 0, 80, 0]);
          if (cmd === 18) return emit([18, 0, 0, 0, 0, 1, 0x23]);
          if (cmd === 8)
            return emit([8, 0, hi, lo, len, ...mem.slice(at, at + len)]);
          writes.push([at, ...p.slice(5, 5 + len)]);
          mem.set(p.slice(5, 5 + len), at);
          emit([7, 0, hi, lo, len]);
        });
      },
    };
    (window as any).dareu = { mem, writes };
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [mouse]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("a Dareu A950 PRO Mg is read and changed with readback", async ({
  page,
}) => {
  await fakeA950(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: "Dareu A950 PRO Mg" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(panel).toContainText("80%");
  // Opening wrote nothing.
  expect(await page.evaluate(() => (window as any).dareu.writes.length)).toBe(
    0,
  );

  const rate = panel.getByRole("region", { name: "Polling rate" });
  await rate.getByRole("radio", { name: "Polling rate 4000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );

  const sens = panel.getByRole("region", { name: "Sensitivity" });
  await sens.getByRole("radio", { name: /^Stage 3:/ }).click();
  await sens.getByLabel("Stage 3 DPI").fill("13000");
  await sens.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Stage 3 DPI applied and read back",
    { timeout: 20000 },
  );
  // 13000 DPI lives on the high page: id 0x4403, as on the vendor software.
  expect(
    await page.evaluate(() => [...(window as any).dareu.mem.slice(20, 23)]),
  ).toEqual([3, 3, 0x44]);
  await panel.screenshot({ path: "outputs/broke-dareu-panel.png" });
});
