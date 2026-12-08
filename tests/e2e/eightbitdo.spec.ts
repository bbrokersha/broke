import { test, expect, type Page } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

/**
 * An 8BitDo Retro R8 receiver as OpenMouse (7b3b657, docs/8bitdo-retro-r8.md)
 * recorded it: every mouse request is first acknowledged with 0x21, then
 * answered.
 */
async function fakeR8(page: Page) {
  await page.addInitScript(() => {
    const le = (v: number) => [v & 255, v >> 8];
    const r8 = {
      table: [
        [800, 1200, 1600, 2400, 3200, 6400],
        [800, 1200, 1600, 2400, 3200, 6400],
      ],
      active: 1,
      rates: [250, 500, 1000, 2000, 4000, 0],
      rate: 1,
      lod: 1,
      writes: [] as number[][],
    };
    const listeners = new Set<(e: unknown) => void>();
    const emit = (bytes: number[]) => {
      const d = new Uint8Array(64);
      d.set(bytes);
      for (const l of [...listeners])
        l({ reportId: 0, data: new DataView(d.buffer) });
    };
    const mouse: any = {
      vendorId: 0x2dc8,
      productId: 0x5206,
      productName: "8BitDo Retro R8 Mouse Adapter",
      opened: false,
      collections: [{ usagePage: 0xff00, usage: 0x01 }],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      addEventListener: (_: string, l: any) => listeners.add(l),
      removeEventListener: (_: string, l: any) => listeners.delete(l),
      async sendReport(_id: number, p: Uint8Array) {
        const [a, b, cmd, op] = p;
        setTimeout(() => {
          if (a === 0x06) return emit([0x26, b, cmd, 0x11, 1]);
          emit([0x21, 6, cmd, 1, 0, 0, 0x14]);
          const head = [1, 6, cmd];
          const q = p.slice(4);
          if (op === 4) {
            r8.writes.push([cmd, ...q.slice(0, 16)]);
            if (cmd === 0x26) r8.lod = q[0];
            if (cmd === 0x12) r8.active = q[1];
            if (cmd === 0x0d) r8.rate = q[1];
            if (cmd === 0x28)
              r8.table[q[0]] = Array.from(
                { length: 6 },
                (_, i) => q[2 + i * 2] | (q[3 + i * 2] << 8),
              );
            return emit([...head, 0x14]);
          }
          let body: number[] = [];
          if (cmd === 0x12)
            body = [6, r8.active, ...le(r8.table[0][r8.active])];
          if (cmd === 0x28) body = [q[0], 0x3f, ...r8.table[q[0]].flatMap(le)];
          if (cmd === 0x0d) body = [5, r8.rate, 0, 0, ...r8.rates.flatMap(le)];
          if (cmd === 0x26) body = [r8.lod];
          if (cmd === 0x25) body = [0, 0, 0, 1];
          emit([...head, 0x11, ...body]);
        });
      },
    };
    (window as any).r8 = r8;
    const all: any[] = ((window as any).fakeMice ??= []);
    all.push(mouse);
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [...all]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
}

test("an 8BitDo Retro R8 is read past its acknowledgements and changed with readback", async ({
  page,
}) => {
  await fakeR8(page);
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/);
  const panel = page.getByRole("region", { name: "Mouse controls" });
  await expect(
    panel.getByRole("heading", { name: /8BitDo Retro R8/ }),
  ).toBeVisible({ timeout: 15000 });
  const rate = panel.getByRole("region", { name: "Polling rate" });
  await expect(rate).toBeVisible({ timeout: 15000 });
  // Opening wrote nothing.
  expect(await page.evaluate(() => (window as any).r8.writes.length)).toBe(0);

  await rate.getByRole("radio", { name: "Polling rate 2000 Hz" }).click();
  await rate.getByRole("button", { name: "Apply polling rate" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Polling rate applied and read back",
    { timeout: 20000 },
  );
  // The rate is sent as its index in the receiver's own list.
  expect(await page.evaluate(() => (window as any).r8.rate)).toBe(3);
});
