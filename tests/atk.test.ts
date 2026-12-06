import { isAtkNk } from "@/services/hardware/atkNk";
import { expect, it } from "vitest";
import {
  applyAtk,
  atkPacket,
  isAtkMouse,
  readAtk,
  type AtkChange,
  type AtkHid,
} from "@/services/hardware/atk";

const hex = (bytes: ArrayLike<number>) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
// Frames as written by madr for a physical VXE MAD R (bytes after the 0x08
// report id). Our packet builder must produce them byte for byte.
it("builds exactly the frames madr sends to a MAD R", () => {
  // Polling 1000 Hz, 4 stages, stage 1 (performance.rs).
  expect(hex(atkPacket(0x07, 0x00, [0x01, 0x54, 0x04, 0x51, 0x00, 0x55]))).toBe(
    "07 00 00 00 06 01 54 04 51 00 55 00 00 00 00 41",
  );
  // Debounce 8 ms block (debounce.rs).
  expect(
    hex(
      atkPacket(
        0x07,
        0xa9,
        [8, 0x4d, 0x01, 0x54, 0x06, 0x4f, 0, 0x55, 0, 0x55],
      ),
    ),
  ).toBe("07 00 00 a9 0a 08 4d 01 54 06 4f 00 55 00 55 ea");
  // Sensor block (sensor.rs), mode Max.
  expect(hex(atkPacket(0x07, 0xb5, [0, 0x55, 0x06, 0x4f, 2, 0x53]))).toBe(
    "07 00 00 b5 06 00 55 06 4f 02 53 00 00 00 00 8c",
  );
  // Read requests: performance 0x3F, DPI pair 1 (0x0C) 0x3D − 0x0C,
  // sensor 0x8A, battery 0x49.
  expect(atkPacket(0x08, 0x00, [0, 0, 0, 0, 0, 0])[15]).toBe(0x3f);
  expect(atkPacket(0x08, 0x0c, new Array(8).fill(0))[15]).toBe(0x3d - 0x0c);
  expect(atkPacket(0x08, 0xb5, new Array(6).fill(0))[15]).toBe(0x8a);
  expect(atkPacket(0x04)[15]).toBe(0x49);
});
it("recognises the two families from the hub's own lists", () => {
  expect(isAtkMouse({ vendorId: 0x373b, productId: 0x103f })).toBe(true); // MAD R
  expect(isAtkMouse({ vendorId: 0x3554, productId: 0xf58c })).toBe(true); // R1 PRO
  expect(isAtkMouse({ vendorId: 0x373b, productId: 0x124d })).toBe(false);
  expect(isAtkNk({ vendorId: 0x373b, productId: 0x124d })).toBe(true);
  expect(isAtkMouse({ vendorId: 0x373e, productId: 0x001e })).toBe(false);
});

const pair = (v: number) => [v, (0x55 - v) & 0xff];
const dpi = (x: number, y: number) => {
  const xv = x / 50 - 1,
    yv = y / 50 - 1;
  const hi = ((yv >> 8) << 6) | ((xv >> 8) << 2);
  return [
    xv & 0xff,
    yv & 0xff,
    hi,
    (0x55 - (xv & 0xff) - (yv & 0xff) - hi) & 0xff,
  ];
};
/** A mouse with the memory layout of the sources; answers like madr reads. */
class Mouse extends EventTarget {
  vendorId = 0x373b;
  productId = 0x103f;
  productName = "MAD R";
  opened = false;
  memory = new Map<number, number>();
  sent: { kind: "out" | "feature"; packet: number[] }[] = [];
  ignoreWrites = false;
  /** Company and model id a receiver reports for its mouse. */
  mouseId: [number, number] = [2, 49];
  online = 1;
  collections = [
    {
      usagePage: 0xff04,
      usage: 2,
      outputReports: [
        { reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] },
      ],
      featureReports: [
        { reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] },
      ],
    },
  ];
  constructor(productId = 0x103f) {
    super();
    this.productId = productId;
    const put = (address: number, bytes: number[]) =>
      bytes.forEach((b, i) => this.memory.set(address + i, b));
    put(0x00, [...pair(0x01), ...pair(4), ...pair(1)]); // 1000 Hz, 4 stages, stage 2
    put(0x0c, [...dpi(400, 400), ...dpi(800, 800)]);
    put(0x14, [...dpi(1600, 1600), ...dpi(3200, 1600)]);
    put(0xa9, [...pair(8), ...pair(1), ...pair(6), ...pair(0), ...pair(0)]);
    put(0xb5, [...pair(1), ...pair(6), ...pair(1)]);
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  reply(bytes: number[]) {
    const data = new Uint8Array(16);
    data.set(bytes);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 8,
          data: new DataView(data.buffer),
        }),
      ),
    );
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(id).toBe(8);
    this.sent.push({ kind: "out", packet: [...p] });
    if (p[0] === 0x04) this.reply([0x04, 0, 0, 0, 3, 77, 0, 0x0f]);
    if (p[0] === 0x03) this.reply([0x03, 0, 0, 0, 1, this.online]);
    if (p[0] === 0x10) this.reply([0x10, 0, 0, 0, 2, ...this.mouseId]);
    if (p[0] === 0x08) {
      const address = (p[2] << 8) | p[3];
      const data = Array.from(
        { length: p[4] },
        (_, i) => this.memory.get(address + i) ?? 0,
      );
      this.reply([0x08, 0, p[2], p[3], p[4], ...data]);
    }
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(8);
    this.sent.push({ kind: "feature", packet: [...p] });
    if (p[0] === 0x07 && !this.ignoreWrites) {
      const address = (p[2] << 8) | p[3];
      for (let i = 0; i < p[4]; i++) this.memory.set(address + i, p[5 + i]);
    }
  }
}
const hid = (m: Mouse) => m as unknown as AtkHid;
const signal = () => new AbortController().signal;
const writes = (m: Mouse) => m.sent.filter((s) => s.kind === "feature");

it("reads every setting with read requests only", async () => {
  const mouse = new Mouse();
  const r = await readAtk(hid(mouse), signal());
  expect(r).toMatchObject({
    hertz: 1000,
    stages: 4,
    active: 2,
    debounce: 8,
    motionSync: true,
    angleSnap: false,
    ripple: false,
    sleep: 6,
    sensor: 1,
    battery: { percent: 77, charging: false },
  });
  expect(r.dpi).toEqual([
    { x: 400, y: 400 },
    { x: 800, y: 800 },
    { x: 1600, y: 1600 },
    { x: 3200, y: 1600 },
  ]);
  expect(writes(mouse)).toHaveLength(0);
  expect(mouse.opened).toBe(false);
});
it("changes one value and leaves the rest of its block alone", async () => {
  const mouse = new Mouse();
  let s = await readAtk(hid(mouse), signal());
  for (const change of [
    { kind: "debounce", value: 2 },
    { kind: "hertz", value: 4000 },
    { kind: "active", value: 4 },
    { kind: "dpi", stage: 3, x: 12000, y: 26000 },
    { kind: "angleSnap", value: true },
    { kind: "sensor", value: 2 },
  ] as AtkChange[]) {
    mouse.sent = [];
    s = { ...s, ...(await applyAtk(hid(mouse), s, change, signal())) };
    expect(writes(mouse).length).toBe(1);
  }
  expect(s).toMatchObject({
    debounce: 2,
    hertz: 4000,
    active: 4,
    angleSnap: true,
    sensor: 2,
    motionSync: true, // untouched, unlike madr's fixed debounce frame
    sleep: 6,
  });
  expect(s.dpi[2]).toEqual({ x: 12000, y: 26000 });
  expect(s.dpi[3]).toEqual({ x: 3200, y: 1600 });
});
it("sets sleep in both places and keeps the sensor mode", async () => {
  const mouse = new Mouse();
  const s = await readAtk(hid(mouse), signal());
  mouse.sent = [];
  const r = await applyAtk(
    hid(mouse),
    s,
    { kind: "sleep", value: 30 },
    signal(),
  );
  expect(r.sleep).toBe(30);
  expect(r.sensor).toBe(1); // madr's sleep frame would reset it to 0
  expect(writes(mouse).map((w) => w.packet[3])).toEqual([0xa9, 0xb5]);
  expect(mouse.memory.get(0xb7)).toBe(30);
});
it("refuses stale readings, unknown values and unconfirmed writes", async () => {
  const mouse = new Mouse();
  const s = await readAtk(hid(mouse), signal());
  mouse.memory.set(0xa9, 4);
  mouse.memory.set(0xaa, 0x51);
  mouse.sent = [];
  await expect(
    applyAtk(hid(mouse), s, { kind: "ripple", value: true }, signal()),
  ).rejects.toThrow("changed since the last reading");
  expect(writes(mouse)).toHaveLength(0);
  const fresh = await readAtk(hid(mouse), signal());
  mouse.ignoreWrites = true;
  mouse.sent = [];
  await expect(
    applyAtk(hid(mouse), fresh, { kind: "ripple", value: true }, signal()),
  ).rejects.toThrow("could not be confirmed");
  expect(writes(mouse)).toHaveLength(1);
  // A broken pair (value + check ≠ 0x55) is never decoded into a setting.
  mouse.memory.set(0xab, 7);
  await expect(readAtk(hid(mouse), signal())).rejects.toThrow(
    "does not recognise",
  );
});
it("rejects invalid changes without touching the mouse", async () => {
  const mouse = new Mouse();
  const s = await readAtk(hid(mouse), signal());
  mouse.sent = [];
  for (const change of [
    { kind: "hertz", value: 3000 },
    { kind: "dpi", stage: 1, x: 75, y: 400 },
    { kind: "dpi", stage: 5, x: 400, y: 400 },
    { kind: "active", value: 9 },
    { kind: "debounce", value: 3 },
    { kind: "sleep", value: 7 },
    { kind: "sensor", value: 3 },
  ] as AtkChange[])
    await expect(applyAtk(hid(mouse), s, change, signal())).rejects.toThrow();
  expect(mouse.sent).toHaveLength(0);
});

/** Fill the stage rows of a mouse with `[bytes…, check]`. */
const store = (m: Mouse, address: number, bytes: number[]) =>
  [...bytes, (0x55 - bytes.reduce((a, b) => a + b, 0)) & 0xff].forEach((b, i) =>
    m.memory.set(address + i, b),
  );
const bytesAt = (m: Mouse, address: number, length: number) =>
  Array.from({ length }, (_, i) => m.memory.get(address + i));

it("reads and writes DPI the PAW3950 Ultra way on those models", async () => {
  const mouse = new Mouse(0x102e); // ATK F1 Ultimate
  [39, 79, 159, 319].forEach((code, i) =>
    store(mouse, 0x0c + i * 4, [code & 0xff, code & 0xff, (code >> 8) * 0x44]),
  );
  const s = await readAtk(hid(mouse), signal());
  expect(s.dpiFormat).toBe("A");
  expect(s.dpi.map((d) => d.x)).toEqual([400, 800, 1600, 3200]);
  const r = await applyAtk(
    hid(mouse),
    s,
    { kind: "dpi", stage: 1, x: 12000, y: 800 },
    signal(),
  );
  expect(r.dpi[0]).toEqual({ x: 12000, y: 800 });
  // x: 50-step range (bit 1), code 39; y: 10-DPI steps, code 79.
  expect(bytesAt(mouse, 0x0c, 3)).toEqual([39, 79, 0x02]);
});
it("uses the six-byte rows of the PAW3955 models", async () => {
  const mouse = new Mouse(0x1292); // ATK A9 Ultimate +
  [400, 800, 1600, 3200].forEach((v, i) =>
    store(mouse, 0x1b00 + i * 6, [
      (v - 1) & 255,
      (v - 1) >> 8,
      (v - 1) & 255,
      (v - 1) >> 8,
      0,
    ]),
  );
  const s = await readAtk(hid(mouse), signal());
  expect(s.dpiFormat).toBe("M");
  expect(s.dpi.map((d) => d.x)).toEqual([400, 800, 1600, 3200]);
  mouse.sent = [];
  const r = await applyAtk(
    hid(mouse),
    s,
    { kind: "dpi", stage: 2, x: 26000, y: 26000 },
    signal(),
  );
  expect(r.dpi[1]).toEqual({ x: 26000, y: 26000 });
  expect(writes(mouse).map((w) => w.packet.slice(2, 5))).toEqual([
    [0x1b, 0x06, 6],
  ]);
});
it("neither shows nor writes DPI when the format is unknown", async () => {
  const mouse = new Mouse(0x121f); // VXE R1 S NK: sensor not mapped
  const s = await readAtk(hid(mouse), signal());
  expect(s).toMatchObject({ dpiFormat: null, dpi: [], stages: 4, hertz: 1000 });
  mouse.sent = [];
  await expect(
    applyAtk(
      hid(mouse),
      s,
      { kind: "dpi", stage: 1, x: 400, y: 400 },
      signal(),
    ),
  ).rejects.toThrow("DPI format");
  expect(mouse.sent).toHaveLength(0);
});
it("asks a receiver which mouse it has before choosing the format", async () => {
  const mouse = new Mouse(0x1040); // MAD 8K dongle
  expect(isAtkMouse(mouse)).toBe(true);
  const s = await readAtk(hid(mouse), signal());
  expect(s.dpiFormat).toBe("B");
  expect(s.dpi[0]).toEqual({ x: 400, y: 400 });
  mouse.mouseId = [200, 200];
  expect((await readAtk(hid(mouse), signal())).dpiFormat).toBeNull();
  mouse.online = 0;
  await expect(readAtk(hid(mouse), signal())).rejects.toThrow(
    "no mouse connected",
  );
});

it("sums both address bytes above 255 (PAW3955 rows at 0x1B00)", () => {
  const p = atkPacket(0x08, 0x1b06, new Array(6).fill(0));
  expect([p[2], p[3]]).toEqual([0x1b, 0x06]);
  expect((8 + p.reduce((a, b) => a + b, 0)) & 0xff).toBe(0x55);
});
