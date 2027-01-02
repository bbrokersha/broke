import { test, expect } from "@playwright/test";
import { connectButton, noWebGlOnCI } from "./open-device";
import { g102Profile } from "../g102-profile";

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

test("a Logitech G PRO X 2 headset: sidetone, auto sleep and the equaliser are read, changed and read back", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const SUB = [0x0000, 0x0001, 0x0104, 0x0108, 0x0604, 0x0636];
    const FREQS = [80, 240, 750, 2200, 6600];
    const BRIDGE = 2;
    const st: any = {
      step: 10,
      sleep: [10, 3, 5],
      gains: [0, 0, 0, 0, 0],
      eqWrites: 0,
    };
    let partial: { size: number; bytes: number[] } | null = null;
    const dongle: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0x0af7,
      productName: "PRO X 2 LIGHTSPEED",
      opened: false,
      collections: [
        {
          usagePage: 0xffa0,
          usage: 1,
          outputReports: [
            { reportId: 0x51, items: [{ reportSize: 8, reportCount: 63 }] },
          ],
        },
      ],
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async sendReport(_id: number, data: Uint8Array) {
        const frame = (payload: number[]) => {
          const d = new Uint8Array(63);
          d[0] = payload.length + 1;
          d.set(payload, 2);
          queueMicrotask(() =>
            dongle.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: 0x51,
                data: new DataView(d.buffer),
              }),
            ),
          );
        };
        const payload = [...data.slice(2, 1 + data[0])];
        let message: number[];
        if (partial) {
          partial.bytes.push(...payload);
          if (partial.bytes.length < partial.size) return;
          message = partial.bytes;
          partial = null;
        } else if (payload[0] === 0) {
          return frame([0, payload[1], BRIDGE, 0, 0]);
        } else {
          const size = ((payload[2] & 0x0f) << 8) | payload[3];
          message = payload.slice(4);
          if (message.length < size) {
            partial = { size, bytes: message };
            return;
          }
        }
        const [, sub, fnsw, ...a] = message;
        const fn = fnsw >> 4;
        const reply = (x: number[]) => {
          frame([BRIDGE, 0x11]);
          frame([BRIDGE, 0x10, 0, x.length + 3, 0, sub, fnsw & 0xf0, ...x]);
        };
        if (sub === 0) {
          const id = (a[0] << 8) | a[1];
          return reply([
            Math.max(0, SUB.indexOf(id)),
            0,
            id === 0x0108 ? 4 : id === 0x0604 ? 2 : 1,
          ]);
        }
        const id = SUB[sub];
        if (id === 0x0104) return reply([80, 80, 0]);
        if (id === 0x0108) {
          if (fn === 0) return reply(st.sleep);
          st.sleep = a.slice(0, 3);
          return reply([]);
        }
        if (id === 0x0604) {
          if (fn === 0) return reply([1, 1, 0, st.step]);
          if (fn === 2) return reply([0, 0, 21]);
          st.step = a[2];
          return reply([]);
        }
        if (id === 0x0636) {
          if (fn === 0) return reply([0, 0, 0, 0, 5]);
          if (fn === 1)
            return reply([
              0,
              5,
              ...FREQS.flatMap((f, i) => [
                f >> 8,
                f & 0xff,
                st.gains[i] & 0xff,
                1,
              ]),
            ]);
          st.eqWrites++;
          st.gains = [0, 1, 2, 3, 4].map((i) => (a[4 + i * 4] << 24) >> 24);
          return reply([]);
        }
        frame([BRIDGE, 0x10, 0, 4, 0, 0xff, sub, 2]);
      },
    });
    (window as any).hs = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [dongle]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#headphones$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Logitech headset controls" });
  await expect(panel.getByRole("region", { name: "Battery" })).toContainText(
    "80",
    { timeout: 15000 },
  );
  const sidetone = panel.getByRole("region", { name: "Sidetone" });
  await expect(sidetone).toContainText("50");
  await sidetone.getByLabel("Sidetone").fill("75");
  await sidetone.getByRole("button", { name: "Apply sidetone" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Sidetone applied and read back",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).hs.step)).toBe(15);
  const sleep = panel.getByRole("region", { name: "Auto sleep" });
  await sleep.getByLabel("Auto sleep minutes").fill("30");
  await sleep.getByRole("button", { name: "Apply auto sleep" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Auto sleep applied and read back",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).hs.sleep)).toEqual([
    30, 3, 5,
  ]);
  const eq = panel.getByRole("region", { name: "Equalizer" });
  await eq.getByRole("radio", { name: "Bass Boost preset" }).click();
  await eq.getByRole("button", { name: "Apply equalizer" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Equalizer applied and read back",
    { timeout: 10000 },
  );
  expect(await page.evaluate(() => (window as any).hs.gains)).toEqual([
    4, 2, 0, 0, 0,
  ]);
  await expect(eq).toContainText("Bass Boost");
});

test("a Logitech mouse: onboard profiles are read, a DPI stage and a button are changed, and the stored profile is checked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const FEATURES = [0x0000, 0x0005, 0x2201, 0x8060, 0x8100];
    const SIZE = 255;
    const crc16 = (b: Uint8Array, n: number) => {
      let crc = 0xffff;
      for (let i = 0; i < n; i++) {
        crc ^= b[i] << 8;
        for (let k = 0; k < 8; k++)
          crc =
            crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
      return crc;
    };
    const make = (name: string, dpis: number[]) => {
      const b = new Uint8Array(SIZE).fill(0xff);
      b[0] = 1;
      b[1] = 1;
      b[2] = 3;
      dpis.forEach((v, i) => {
        b[3 + i * 2] = v & 0xff;
        b[4 + i * 2] = v >> 8;
      });
      b.fill(0, 13, 32);
      [
        [0x80, 1, 0, 1],
        [0x80, 1, 0, 2],
        [0x80, 1, 0, 4],
        [0x80, 1, 0, 8],
        [0x80, 1, 0, 0x10],
      ].forEach((x, i) => b.set(x, 32 + i * 4));
      b.fill(0xff, 160, 208);
      [...name].forEach((c, i) => {
        b[160 + i * 2] = c.charCodeAt(0);
        b[161 + i * 2] = 0;
      });
      b.fill(0, 160 + name.length * 2, 162 + name.length * 2);
      const crc = crc16(b, SIZE - 2);
      b[SIZE - 2] = crc >> 8;
      b[SIZE - 1] = crc & 0xff;
      return b;
    };
    const control = new Uint8Array(SIZE).fill(0xff);
    control.set([0, 1, 1, 0, 0, 2, 1, 0, 0xff, 0xff, 0, 0], 0);
    const st: any = {
      sectors: {
        0: control,
        1: make("Work", [400, 800, 1600, 3200, 6400]),
        2: make("FPS", [800, 1600, 3200, 6400, 400]),
      },
      active: 1,
      mode: 1,
      writes: 0,
    };
    let pending: any = null;
    const mouse: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0xc09b,
      productName: "G305",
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
            mouse.dispatchEvent(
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
            ? ok([4])
            : ok([..."G305"].map((c) => c.charCodeAt(0)));
        if (f === 0x2201) {
          if (fn === 1)
            return ok([0, 0x00, 0x64, 0xe0, 0x32, 0x19, 0x00, 0, 0]);
          if (fn === 2) return ok([0, 0x03, 0x20, 0, 0]);
        }
        if (f === 0x8060) {
          if (fn === 0) return ok([0x8b]);
          if (fn === 1) return ok([1]);
        }
        if (f === 0x8100) {
          if (fn === 0)
            return ok([1, 3, 0, 2, 0, 5, 16, SIZE >> 8, SIZE & 0xff, 0]);
          if (fn === 1) {
            st.mode = a[0];
            return ok([]);
          }
          if (fn === 2) return ok([st.mode]);
          if (fn === 3) {
            st.active = (a[0] << 8) | a[1];
            return ok([]);
          }
          if (fn === 4) return ok([st.active >> 8, st.active & 0xff, 0]);
          if (fn === 5) {
            const mem =
              st.sectors[(a[0] << 8) | a[1]] ?? new Uint8Array(SIZE).fill(0xff);
            const o = (a[2] << 8) | a[3];
            return ok(Array.from({ length: 16 }, (_, i) => mem[o + i] ?? 0xff));
          }
          if (fn === 6) {
            pending = {
              sector: (a[0] << 8) | a[1],
              size: (a[4] << 8) | a[5],
              data: [],
            };
            return ok([]);
          }
          if (fn === 7) {
            pending.data.push(...a.slice(0, 16));
            return ok([]);
          }
          if (fn === 8) {
            st.sectors[pending.sector] = Uint8Array.from(
              pending.data.slice(0, pending.size),
            );
            st.writes++;
            pending = null;
            return ok([]);
          }
        }
        send(0x11, [slot, 0xff, index, address, 2]);
      },
    });
    (window as any).prof = st;
    (window as any).profCrc = crc16;
    let granted: any[] = [];
    Object.defineProperty(navigator, "hid", {
      value: Object.assign(new EventTarget(), {
        getDevices: async () => granted,
        requestDevice: async () => (granted = [mouse]),
      }),
      configurable: true,
    });
  });
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Logitech controls" });
  const module = panel.getByRole("region", { name: "Onboard profiles" });
  await expect(module).toBeVisible({ timeout: 15000 });
  await module.getByRole("button", { name: "Read profiles" }).click();
  await expect(
    module.getByRole("radio", { name: "Profile 2 FPS" }),
  ).toBeVisible();
  // Profile 1 is the active one: stage 2 from 800 to 1600 = index (1600-100)/50 = 30.
  await module.getByLabel("DPI stage 2").fill("30");
  await module.getByLabel("Button 4 action").selectOption("fn:3");
  await module.getByRole("button", { name: "Apply profile" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Profile written and read back",
    { timeout: 15000 },
  );
  const result = await page.evaluate(() => {
    const w = window as any;
    const b: Uint8Array = w.prof.sectors[1];
    return {
      dpi2: b[5] | (b[6] << 8),
      button4: Array.from(b.slice(44, 48)),
      crcOk: ((b[253] << 8) | b[254]) === w.profCrc(b, 253),
      writes: w.prof.writes,
    };
  });
  expect(result).toEqual({
    dpi2: 1600,
    button4: [0x90, 3, 0xff, 0],
    crcOk: true,
    writes: 1,
  });
  await module.getByRole("radio", { name: "Profile 2 FPS" }).click();
  await module
    .getByRole("button", { name: "Make this profile active" })
    .click();
  await expect(panel.getByRole("status")).toContainText("Active profile", {
    timeout: 15000,
  });
  expect(await page.evaluate(() => (window as any).prof.active)).toBe(2);
});

test("a Logitech G102 Lightsync: effects and LED colours are sent, and Off is saved in its memory", async ({
  page,
}) => {
  await page.addInitScript((stored: number[]) => {
    const FEATURES = [0x0000, 0x0005, 0x2201, 0x8060, 0x8071, 0x8081, 0x8100];
    const ids = [0x00, 0x01, 0x03, 0x04, 0x0a, 0x0d, 0x0e];
    const name = "G102 LIGHTSYNC";
    const st: any = {
      mode: [0, 0],
      sent: [] as number[][],
      profile: stored,
      writes: 0,
    };
    const list = [0, 1, 1, ...Array(252).fill(0xff)];
    let incoming: number[] = [];
    const m: any = Object.assign(new EventTarget(), {
      vendorId: 0x046d,
      productId: 0xc092,
      productName: "G102 LIGHTSYNC Gaming Mouse",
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
        const send = (bytes: number[]) => {
          const d = new Uint8Array(19);
          d.set(bytes);
          queueMicrotask(() =>
            m.dispatchEvent(
              Object.assign(new Event("inputreport"), {
                reportId: 0x11,
                data: new DataView(d.buffer),
              }),
            ),
          );
        };
        const ok = (x: number[]) => send([slot, index, address, ...x]);
        const f = FEATURES[index];
        if (index === 0 && fn === 0)
          return ok([Math.max(0, FEATURES.indexOf((a[0] << 8) | a[1]))]);
        if (index === 0 && fn === 1) return ok([4, 2, a[2]]);
        if (f === 0x0005)
          return fn === 0
            ? ok([name.length])
            : ok([...name.slice(a[0])].map((c) => c.charCodeAt(0)));
        if (f === 0x2201 && fn === 1)
          return ok([0, 0x00, 0xc8, 0xe0, 0x32, 0x1f, 0x40, 0, 0]);
        if (f === 0x2201 && fn === 2) return ok([0, 0x03, 0x20, 0, 0]);
        if (f === 0x8060 && fn === 0) return ok([0x8b]);
        if (f === 0x8060 && fn === 1) return ok([1]);
        if (f === 0x8071 && fn === 0) {
          if (a[0] === 0xff) return ok([0xff, 0xff, 1]);
          if (a[1] === 0xff) return ok([0, 0xff, 0, 1, ids.length]);
          return ok([0, a[1], 0, ids[a[1]]]);
        }
        if (f === 0x8071 && fn === 5) {
          if (a[0] === 1) st.mode = [a[1], a[2]];
          return ok([a[0], ...st.mode]);
        }
        if ((f === 0x8071 && fn === 1) || (f === 0x8081 && fn !== 0)) {
          st.sent.push([f, fn, ...a.slice(0, 13)]);
          return ok([]);
        }
        if (f === 0x8100) {
          if (fn === 0) return ok([1, 4, 1, 1, 1, 6, 16, 0, 255, 0x0a]);
          if (fn === 2) return ok([1]);
          if (fn === 4) return ok([0, 1]);
          if (fn === 5) {
            const from = a[1] ? st.profile : list;
            const at = (a[2] << 8) | a[3];
            return ok(from.slice(at, at + 16));
          }
          if (fn === 6) incoming = [];
          if (fn === 7) incoming.push(...a.slice(0, 16));
          if (fn === 8) {
            st.profile = incoming.slice(0, 255);
            st.writes++;
          }
          if (fn >= 6) return ok([]);
        }
        send([slot, 0xff, index, address, 2]);
      },
    });
    (window as any).g102 = st;
    let granted: any[] = [];
    const hid = Object.assign(new EventTarget(), {
      getDevices: async () => granted,
      requestDevice: async () => (granted = [m]),
    });
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
  }, g102Profile());
  await page.goto("/");
  await connectButton(page).click();
  await expect(page).toHaveURL(/#mouse$/, { timeout: 15000 });
  const panel = page.getByRole("region", { name: "Logitech controls" });
  await expect(
    panel.getByRole("heading", { name: "G102 LIGHTSYNC" }),
  ).toBeVisible({ timeout: 15000 });
  const lighting = panel.getByRole("region", { name: "Lighting" });
  await expect(lighting).toContainText("Mouse controls");
  await expect(lighting).toContainText("cannot confirm it");
  // An effect without known parameters is not offered.
  await expect(lighting.getByRole("radio", { name: /Effect 0x/ })).toHaveCount(
    0,
  );

  await lighting.getByRole("radio", { name: "Mouse Wave" }).click();
  await lighting.getByRole("radio", { name: "Mouse Right to left" }).click();
  await lighting.getByLabel("Mouse period").fill("3000");
  await lighting.getByRole("button", { name: "Send mouse lighting" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Mouse lighting sent. The mouse does not report its lighting",
    { timeout: 10000 },
  );
  await expect(lighting).toContainText("BROKE controls");
  // Nothing was read back, so the choice stays as it was made.
  await expect(
    lighting.getByRole("radio", { name: "Mouse Wave" }),
  ).toHaveAttribute("aria-checked", "true");

  // Lighting comes before the memory settings, and the numbers follow.
  await expect(panel.locator(".module-index")).toHaveText([
    "01",
    "02",
    "03",
    "04",
    "05",
    "06",
  ]);
  await lighting.getByRole("radio", { name: "Mouse Colour mix" }).click();
  await expect(lighting).toContainText("Colour mix cannot be saved");
  await lighting.getByRole("radio", { name: "Mouse Off" }).click();
  await lighting.getByRole("button", { name: "Save to mouse memory" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Lighting written and read back from the mouse.",
    { timeout: 10000 },
  );
  const memory = await page.evaluate(() => (window as any).g102);
  expect(memory.writes).toBe(1);
  expect(memory.profile.slice(208, 230)).toEqual(Array(22).fill(0));
  expect(memory.profile.slice(0, 208)).toEqual(g102Profile().slice(0, 208));

  const leds = panel.getByRole("region", { name: "LED colours" });
  await leds.getByLabel("Left LED colour").fill("#0a0b0c");
  await leds.getByRole("button", { name: "Send LED colours" }).click();
  await expect(panel.getByRole("status")).toContainText("LED colours sent", {
    timeout: 10000,
  });
  const g102 = await page.evaluate(() => (window as any).g102);
  const colours = [0x8081, 1, 1, 10, 11, 12, 2, 0, 255, 0, 3, 0, 0, 255, 0xff];
  const show = [0x8081, 7, ...Array(13).fill(0)];
  expect(g102.mode).toEqual([3, 7]);
  expect(g102.sent).toEqual([
    [0x8071, 1, 0, 3, 0, 0, 0, 0, 0, 0, 0xb8, 6, 100, 0x0b, 1],
    colours,
    show,
    colours,
    show,
  ]);
  await panel.screenshot({ path: "outputs/broke-g102-panel.png" });
});
