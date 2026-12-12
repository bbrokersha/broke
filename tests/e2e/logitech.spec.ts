import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";

test.beforeEach(({ page }) => noWebGlOnCI(page));

test("a Logitech receiver: the mouse behind it is found, read and its DPI changed with readback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const FEATURES = [0x0000, 0x0005, 0x1004, 0x2201, 0x8060];
    const name = "G305";
    const state = { dpi: 800, ms: 1, writes: 0 };
    const rx: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0xc53f,
      productName: "USB Receiver",
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 2,
          outputReports: [
            { reportId: 0x11, items: [{ reportSize: 8, reportCount: 19 }] },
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
        const [slot, index, address, ...a] = p;
        const fn = address >> 4;
        const send = (id: number, bytes: number[]) => {
          const d = new Uint8Array(id === 0x10 ? 6 : 19);
          d.set(bytes);
          queueMicrotask(() =>
            rx.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: id,
                data: new DataView(d.buffer),
              }),
            ),
          );
        };
        if (slot !== 1) return send(0x10, [slot, 0x8f, index, address, 9]);
        const ok = (x: number[]) => send(0x11, [slot, index, address, ...x]);
        const f = FEATURES[index];
        if (index === 0 && fn === 0)
          return ok([Math.max(0, FEATURES.indexOf((a[0] << 8) | a[1]))]);
        if (index === 0 && fn === 1) return ok([4, 2, a[2]]);
        if (f === 0x0005)
          return fn === 0
            ? ok([name.length])
            : ok([...name.slice(a[0])].map((c) => c.charCodeAt(0)));
        if (f === 0x1004) return ok([80, 8, 0]);
        if (f === 0x2201) {
          if (fn === 1)
            return ok([0, 0x00, 0xc8, 0xe0, 0x32, 0x2e, 0xe0, 0, 0]);
          if (fn === 2) return ok([0, state.dpi >> 8, state.dpi & 0xff, 0, 0]);
          if (fn === 3) {
            state.writes++;
            state.dpi = (a[1] << 8) | a[2];
            return ok([0, a[1], a[2]]);
          }
        }
        if (f === 0x8060) {
          if (fn === 0) return ok([0x8b]); // 1, 2, 4, 8 ms
          if (fn === 1) return ok([state.ms]);
        }
        send(0x11, [slot, 0xff, index, address, 2]);
      },
    });
    (window as any).logi = state;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [rx]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Logitech controls" });
  await expect(panel.getByRole("heading", { name: "G305" })).toBeVisible({
    timeout: 15000,
  });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "80",
  );
  await expect(
    panel.getByRole("region", { name: "Report rate" }),
  ).toContainText("1000");
  const dpi = panel.getByRole("region", { name: "Sensitivity" });
  await expect(dpi).toContainText("800");
  // 200…12000 step 50: index of 1600 is (1600-200)/50 = 28.
  await dpi.getByLabel("DPI").fill("28");
  await dpi.getByRole("button", { name: "Apply DPI" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "DPI applied and read back",
    { timeout: 10000 },
  );
  await expect(dpi).toContainText("1600");
  expect(await page.evaluate(() => (window as any).logi.writes)).toBe(1);
});

test("a Logitech keyboard: lighting, brightness and key blocking are read, changed and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const FEATURES = [0x0000, 0x0005, 0x8070, 0x8040, 0x4521];
    const name = "G512";
    const st: any = {
      host: 0,
      cur: { idx: 1, params: [0xff, 0x80, 0, 0, 0, 0, 0, 0, 0, 0] },
      brightness: 500,
      on: 1,
      blocked: 0,
      effectWrites: 0,
    };
    const kb: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0xc33c,
      productName: "G512 RGB Mechanical Gaming Keyboard",
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 2,
          outputReports: [
            { reportId: 0x11, items: [{ reportSize: 8, reportCount: 19 }] },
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
        const [slot, index, address, ...a] = p;
        const fn = address >> 4;
        const send = (id: number, bytes: number[]) => {
          const d = new Uint8Array(id === 0x10 ? 6 : 19);
          d.set(bytes);
          queueMicrotask(() =>
            kb.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: id,
                data: new DataView(d.buffer),
              }),
            ),
          );
        };
        const ok = (x: number[]) => send(0x11, [slot, index, address, ...x]);
        const f = FEATURES[index];
        if (index === 0 && fn === 0)
          return ok([Math.max(0, FEATURES.indexOf((a[0] << 8) | a[1]))]);
        if (index === 0 && fn === 1) return ok([4, 2, a[2]]);
        if (f === 0x0005)
          return fn === 0
            ? ok([name.length])
            : ok([...name.slice(a[0])].map((c) => c.charCodeAt(0)));
        if (f === 0x8070) {
          const ids = [0x00, 0x01, 0x03];
          if (fn === 0) return ok([1, 0, 0, 0, 1]);
          if (fn === 1) return ok([0, 0, 1, ids.length]);
          if (fn === 2)
            return ok([0, a[1], ids[a[1]] >> 8, ids[a[1]] & 0xff, 0, 0, 0, 0]);
          if (fn === 3) {
            st.effectWrites++;
            st.cur = { idx: a[1], params: a.slice(2, 12) };
            return ok([]);
          }
          if (fn === 7) return ok([st.host]);
          if (fn === 8) {
            st.host = a[0];
            return ok([]);
          }
          if (fn === 14) return ok([st.cur.idx, ...st.cur.params]);
        }
        if (f === 0x8040) {
          if (fn === 0) return ok([0x03, 0xe8, 0x04, 0x04, 0, 10]);
          if (fn === 1) return ok([st.brightness >> 8, st.brightness & 0xff]);
          if (fn === 2) {
            st.brightness = (a[0] << 8) | a[1];
            return ok([]);
          }
          if (fn === 3) return ok([st.on]);
          if (fn === 4) {
            st.on = a[0];
            return ok([]);
          }
        }
        if (f === 0x4521) {
          if (fn === 0) return ok([0x1f]);
          if (fn === 1) return ok([st.blocked]);
          if (fn === 2) {
            st.blocked = a[0];
            return ok([]);
          }
        }
        send(0x11, [slot, 0xff, index, address, 2]);
      },
    });
    (window as any).kb = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [kb]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#keyboard$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Logitech controls" });
  await expect(panel.getByRole("heading", { name: "G512" })).toBeVisible({
    timeout: 15000,
  });
  const lighting = panel.getByRole("region", { name: "Lighting" });
  await expect(lighting).toContainText("Keyboard controls");
  await lighting.getByLabel("Keys colour").fill("#00ff80");
  await lighting.getByRole("button", { name: "Apply keys lighting" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Keys lighting applied and read back",
    { timeout: 10000 },
  );
  await expect(lighting).toContainText("BROKE controls");
  expect(
    await page.evaluate(() => {
      const k = (window as any).kb;
      return [k.host, k.cur.idx, ...k.cur.params.slice(0, 3)];
    }),
  ).toEqual([1, 1, 0x00, 0xff, 0x80]);
  const brightness = panel.getByRole("region", { name: "Brightness" });
  await brightness.getByLabel("Brightness").fill("250");
  await brightness.getByRole("button", { name: "Apply brightness" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Brightness applied and read back",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).kb.brightness)).toBe(250);
  const block = panel.getByRole("region", { name: "Block keys" });
  await block.getByLabel("Block Windows key").check();
  await block.getByRole("button", { name: "Apply key blocking" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Key blocking applied and read back",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).kb.blocked)).toBe(0x10);
});
