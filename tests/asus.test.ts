import { expect, it } from "vitest";
import {
  applyAsus,
  asusInterface,
  asusModelFor,
  asusModels,
  asusRequest,
  readAsus,
  type AsusHid,
} from "@/services/hardware/asus";

/**
 * An ASUS mouse that keeps its settings in the byte layout libratbag
 * reads (asus.c) and answers each 64-byte request with the next report.
 */
class AsusMouse extends EventTarget {
  vendorId = 0x0b05;
  opened = false;
  sent: { id: number; data: number[] }[] = [];
  asleep = false;
  saved = 0;
  /** Raw stored values (what the mouse keeps, before libratbag's maths). */
  dpiRaw = [7, 15, 31, 63];
  xyRaw = [
    [7, 7],
    [15, 15],
    [31, 31],
    [63, 63],
  ];
  rate = 3;
  response = 1;
  snapping = 0;
  profile = 0;
  activePreset = 2; // 1-based on the wire
  leds = [
    [0, 4, 255, 0, 0],
    [1, 2, 0, 255, 0],
    [2, 1, 0, 0, 255],
  ];
  ignoreWrites = false;
  battery = 64;
  constructor(
    public productId: number,
    private opts: {
      dpis: number;
      v2?: boolean;
      strix?: boolean;
      omni?: string;
    },
  ) {
    super();
  }
  get collections() {
    return [
      { usagePage: 1, usage: 2 },
      {
        usagePage: 0xff01,
        usage: 1,
        outputReports: [
          {
            reportId: this.opts.omni ? 3 : 0,
            items: [{ reportSize: 8, reportCount: this.opts.omni ? 63 : 64 }],
          },
        ],
      },
    ];
  }
  productName = "ASUS mouse";
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private reply(bytes: number[]) {
    const out = new Uint8Array(this.opts.omni ? 63 : 64);
    out.set(bytes.slice(0, out.length));
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: this.opts.omni ? 3 : 0,
          data: new DataView(out.buffer),
        }),
      ),
    );
  }
  async sendReport(id: number, data: Uint8Array) {
    const d = [...data];
    this.sent.push({ id, data: d });
    if (this.asleep) return this.reply([0xff, 0xaa]);
    const cmd = d[0] | (d[1] << 8);
    const p = d.slice(2);
    const r = Array(64).fill(0);
    r[0] = d[0];
    r[1] = d[1];
    const n = this.opts.dpis;
    if (cmd === 0x1212) {
      [...(this.opts.omni ?? "")].forEach(
        (c, i) => (r[4 + i] = c.charCodeAt(0)),
      );
    } else if (cmd === 0x0012) {
      r[2 + (this.opts.strix ? 7 : 8)] = this.profile;
      r[2 + 9] = this.activePreset;
      r.splice(2 + 11, 3, 0x07, 0x02, 0x01); // firmware 01.02.07
    } else if (cmd === 0x0412 && p[0] === 0) {
      this.dpiRaw.slice(0, n).forEach((v, i) => {
        r[4 + i * 2] = v & 0xff;
        r[5 + i * 2] = v >> 8;
      });
      const at = 4 + n * 2;
      r[at] = this.rate;
      r[at + 2] = this.response;
      r[at + 4] = this.snapping;
    } else if (cmd === 0x0412 && p[0] === 2) {
      this.xyRaw.forEach(([x, y], i) => {
        r[4 + i * 4] = x & 0xff;
        r[5 + i * 4] = x >> 8;
        r[6 + i * 4] = y & 0xff;
        r[7 + i * 4] = y >> 8;
      });
    } else if (cmd === 0x0712) {
      r[4] = this.battery;
      r[9] = 1; // charging
    } else if (cmd === 0x0312) {
      if (this.opts.v2) r.splice(4, 5, ...this.leds[p[0]]);
      else this.leds.forEach((l, i) => r.splice(4 + i * 5, 5, ...l));
    } else if (!this.ignoreWrites) {
      if (cmd === 0x3151) {
        if (p[0] < n) {
          const v = p[2] | (p[3] << 8);
          this.dpiRaw[p[0]] = v;
          this.xyRaw[p[0]] = [v, v];
        } else if (p[0] === n) this.rate = p[2];
        else if (p[0] === n + 1) this.response = p[2];
        else if (p[0] === n + 2) this.snapping = p[2];
      } else if (cmd === 0x2851) this.leds[p[0]] = p.slice(2, 7);
      else if (cmd === 0x0250) this.profile = p[0];
      else if (cmd === 0x0350) this.saved++;
    }
    this.reply(r);
  }
}
const hid = (m: AsusMouse) => m as unknown as AsusHid;

it("knows 22 models and the Omni receiver by id", () => {
  expect(asusModels).toHaveLength(23);
  expect(asusModelFor({ vendorId: 0x0b05, productId: 0x1958 })?.name).toBe(
    "ASUS ROG Chakram Core",
  );
  expect(asusModelFor({ vendorId: 0x0b05, productId: 0x9999 })).toBeNull();
  expect(asusModelFor({ vendorId: 0x1038, productId: 0x1958 })).toBeNull();
});
it("uses only a vendor interface that takes report 0 (report 3 on Omni)", () => {
  expect(asusInterface(new AsusMouse(0x1958, { dpis: 4 }) as never)).toBe(true);
  const numbered = {
    vendorId: 0x0b05,
    productId: 0x1958,
    productName: "",
    collections: [
      {
        usagePage: 0xff01,
        usage: 1,
        outputReports: [{ reportId: 0x12, items: [] }],
      },
    ],
  };
  expect(asusInterface(numbered as never)).toBe(false);
});
it("Chakram Core (4 presets, doubled DPI, Strix profile byte): reads every setting", async () => {
  const m = new AsusMouse(0x1958, { dpis: 4, strix: true });
  m.profile = 1;
  const s = await readAsus(hid(m));
  // (raw × 50 + 50) × 2
  expect(s.dpi.map((d) => d.x)).toEqual([800, 1600, 3200, 6400]);
  expect(s).toMatchObject({
    profile: { current: 1, count: 3 },
    activeDpi: 1,
    rate: 1000,
    debounce: 8,
    snapping: false,
    firmware: "01.02.07",
  });
  expect(s.leds[2]).toEqual({ mode: 2, brightness: 1, rgb: [0, 0, 255] });
  // Requests are 64 bytes, command little-endian: 12 00, 12 04, 12 03.
  expect(
    m.sent.map((p) => [p.id, p.data.length, p.data[0], p.data[1]]),
  ).toEqual([
    [0, 64, 0x12, 0x00],
    [0, 64, 0x12, 0x04],
    [0, 64, 0x12, 0x03],
  ]);
});
it("DPI written as libratbag does, saved, and confirmed by reading back", async () => {
  const m = new AsusMouse(0x1958, { dpis: 4, strix: true });
  const s = await applyAsus(hid(m), { kind: "dpi", index: 0, dpi: 1200 });
  expect(s.dpi[0].x).toBe(1200);
  // 1200 / 2 = 600 → (600 − 50) / 50 = 11
  const set = m.sent.find((p) => p.data[0] === 0x51 && p.data[1] === 0x31)!;
  expect(set.data.slice(0, 6)).toEqual([0x51, 0x31, 0, 0, 11, 0]);
  expect(m.saved).toBe(1);
});
it("rate, response, snapping use field = number of presets + 0/1/2", () => {
  const two = asusModelFor({ vendorId: 0x0b05, productId: 0x1845 })!; // Gladius II
  const four = asusModelFor({ vendorId: 0x0b05, productId: 0x1958 })!;
  expect(asusRequest(two, { kind: "rate", hz: 500 }).params).toEqual([2, 0, 2]);
  expect(asusRequest(four, { kind: "rate", hz: 500 }).params).toEqual([
    4, 0, 2,
  ]);
  expect(asusRequest(four, { kind: "debounce", ms: 20 }).params).toEqual([
    5, 0, 4,
  ]);
  expect(asusRequest(four, { kind: "snapping", on: true }).params).toEqual([
    6, 0, 1,
  ]);
  // Gladius II: no doubling, 2-byte value: 12000 → 239 = EF 00.
  expect(
    asusRequest(two, { kind: "dpi", index: 1, dpi: 12000 }).params,
  ).toEqual([1, 0, 0xef, 0]);
});
it("Gladius II (2 presets): settings after two presets", async () => {
  const m = new AsusMouse(0x1845, { dpis: 2 });
  m.rate = 1;
  m.response = 7;
  m.snapping = 1;
  const s = await readAsus(hid(m));
  expect(s.dpi.map((d) => d.x)).toEqual([400, 800]);
  expect([s.rate, s.debounce, s.snapping]).toEqual([250, 32, true]);
  await applyAsus(hid(m), { kind: "rate", hz: 125 });
  expect(m.rate).toBe(0);
});
it("Strix Impact III: SETTINGS_V2 and LED_V2 (per light, 0–100 %, no doubling)", async () => {
  const m = new AsusMouse(0x1a88, { dpis: 4, v2: true });
  m.rate = 0x0b; // only the low three bits count: 3 → 1000 Hz
  m.leds = [
    [0, 80, 1, 2, 3],
    [1, 30, 4, 5, 6],
  ];
  const s = await readAsus(hid(m));
  expect(s.dpi.map((d) => d.x)).toEqual([400, 800, 1600, 3200]);
  expect(s.rate).toBe(1000);
  expect(s.leds).toEqual([
    { mode: 0, brightness: 80, rgb: [1, 2, 3] },
    { mode: 1, brightness: 30, rgb: [4, 5, 6] },
  ]);
  const after = await applyAsus(hid(m), {
    kind: "led",
    index: 1,
    mode: 2,
    brightness: 100,
    rgb: [9, 9, 9],
  });
  expect(after.leds[1]).toEqual({ mode: 2, brightness: 100, rgb: [9, 9, 9] });
  expect(() =>
    asusRequest(after.model, {
      kind: "led",
      index: 0,
      mode: 0,
      brightness: 101,
      rgb: [0, 0, 0],
    }),
  ).toThrow("0 to 100");
});
it("Chakram X: separate X/Y DPI read from the second settings request", async () => {
  const m = new AsusMouse(0x1a18, { dpis: 4 });
  m.xyRaw[1] = [15, 31];
  const s = await readAsus(hid(m));
  expect(s.dpi[1]).toEqual({ x: 1600, y: 3200 });
  expect(
    m.sent.some(
      (p) => p.data[0] === 0x12 && p.data[1] === 0x04 && p.data[2] === 2,
    ),
  ).toBe(true);
});
it("Omni receiver: report 3, the mouse identified by its serial", async () => {
  const m = new AsusMouse(0x1ace, {
    dpis: 4,
    v2: true,
    omni: "20ABCDEF1234",
  });
  const s = await readAsus(hid(m));
  expect(s.model.name).toBe("ASUS ROG Strix Impact III Wireless");
  expect(m.sent[0].data.slice(0, 3)).toEqual([0x12, 0x12, 0x02]);
  expect(m.sent.every((p) => p.id === 3 && p.data.length === 63)).toBe(true);
  const other = new AsusMouse(0x1ace, { dpis: 4, omni: "99XXXXXXXXXX" });
  await expect(readAsus(hid(other))).rejects.toThrow("not described");
});
it("asleep (FF AA), unchanged after writing, or invalid: reported, nothing faked", async () => {
  const sleepy = new AsusMouse(0x1958, { dpis: 4 });
  sleepy.asleep = true;
  await expect(readAsus(hid(sleepy))).rejects.toThrow("asleep");
  const stubborn = new AsusMouse(0x1958, { dpis: 4 });
  stubborn.ignoreWrites = true;
  await expect(
    applyAsus(hid(stubborn), { kind: "rate", hz: 250 }),
  ).rejects.toThrow("did not confirm");
  const m = new AsusMouse(0x1958, { dpis: 4 });
  await expect(
    applyAsus(hid(m), { kind: "dpi", index: 0, dpi: 16100 }),
  ).rejects.toThrow("100 to 16000");
  expect(m.sent.some((p) => p.data[0] === 0x51)).toBe(false);
  const silent = new AsusMouse(0x1958, { dpis: 4 });
  silent.sendReport = async () => {};
  await expect(readAsus(hid(silent), 50)).rejects.toThrow("did not answer");
});
it("switching profile is sent without saving and read back", async () => {
  const m = new AsusMouse(0x1958, { dpis: 4, strix: true });
  const s = await applyAsus(hid(m), { kind: "profile", index: 2 });
  expect(s.profile.current).toBe(2);
  expect(m.saved).toBe(0);
});

it("Harpe: battery read with 12 07; 0% (asleep) shows as unknown; other models are not asked", async () => {
  const harpe = new AsusMouse(0x1a92, { dpis: 4 });
  expect((await readAsus(hid(harpe))).battery).toEqual({
    percent: 64,
    charging: true,
  });
  harpe.battery = 0;
  expect((await readAsus(hid(harpe))).battery).toBeNull();
  const core = new AsusMouse(0x1958, { dpis: 4, strix: true });
  expect((await readAsus(hid(core))).battery).toBeNull();
  expect(core.sent.some((p) => p.data[0] === 0x12 && p.data[1] === 0x07)).toBe(
    false,
  );
});
