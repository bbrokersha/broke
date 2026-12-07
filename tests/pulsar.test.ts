import { expect, it } from "vitest";
import {
  applyPulsar,
  isPulsar,
  isPulsarFamily,
  pulsarModel,
  pulsarRow,
  readPulsar,
  validPulsarDpi,
  type PulsarChange,
  type PulsarHid,
} from "@/services/hardware/pulsar";

type Listener = (e: { reportId: number; data: DataView }) => void;
type Sensor = "x" | "5" | "m";
/** Model ids of one mouse per sensor. */
const MID: Record<Sensor, number> = { x: 1, "5": 68, m: 101 };

/** An emulated Pulsar: memory behind 16-byte report 8 commands. */
class Pulsar {
  opened = false;
  vendorId = 0x3710;
  productId = 0x3414;
  productName = "mouse";
  collections = [{ outputReports: [{ reportId: 8 }] }];
  memory = new Uint8Array(0x1c00);
  writes: number[][] = [];
  cid = 87;
  mid: number;
  type = 1;
  online = 1;
  silent = false;
  ignoreWrites = false;
  private listeners = new Set<Listener>();
  constructor(sensor: Sensor = "x") {
    this.mid = MID[sensor];
    const pair = (a: number, v: number) => this.memory.set([v, 85 - v], a);
    pair(0, 1); // 1000 Hz
    pair(2, 2);
    pair(4, 1);
    pair(10, 1);
    pair(169, 3);
    pair(171, 1);
    pair(173, 6);
    pair(175, 0);
    pair(177, 0);
    [400, 800].forEach((d, i) =>
      this.memory.set(
        pulsarRow(sensor, d),
        sensor === "m" ? 0x1b00 + 6 * i : 12 + 4 * i,
      ),
    );
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  addEventListener(_: string, l: Listener) {
    this.listeners.add(l);
  }
  removeEventListener(_: string, l: Listener) {
    this.listeners.delete(l);
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(8);
    expect(p).toHaveLength(16);
    expect((8 + p.reduce((a, b) => a + b, 0)) & 255).toBe(85);
    if (this.silent) return;
    const [command, , hi, lo, length] = p;
    const address = (hi << 8) | lo;
    const r = new Uint8Array(16);
    r.set(p.slice(0, 5));
    if (command === 1) r.set([this.cid, this.mid, this.type], 9);
    if (command === 3) r[5] = this.online;
    if (command === 4) r.set([77, 0], 5);
    if (command === 18) r.set([3, 5], 5);
    if (command === 7) {
      this.writes.push([address, ...p.slice(5, 5 + length)]);
      if (!this.ignoreWrites) this.memory.set(p.slice(5, 5 + length), address);
    }
    if (command === 8) r.set(this.memory.slice(address, address + length), 5);
    queueMicrotask(() => {
      for (const l of this.listeners) {
        // A status report first: it must not be taken as the reply.
        l({ reportId: 8, data: new DataView(Uint8Array.of(10, 0).buffer) });
        l({ reportId: 8, data: new DataView(r.buffer) });
      }
    });
  }
}
const hid = (m: Pulsar) => m as unknown as PulsarHid;

it("claims only the mouse configurator ids on the Pulsar vendor id", () => {
  expect(isPulsar({ vendorId: 0x3710, productId: 0x3414 })).toBe(true);
  expect(isPulsar({ vendorId: 0x3710, productId: 0x5406 })).toBe(true);
  // eS keyboard and eS Xlite ids, and a CompX id that ATK also uses.
  expect(isPulsar({ vendorId: 0x3710, productId: 0x2402 })).toBe(false);
  expect(isPulsar({ vendorId: 0x3710, productId: 0x9604 })).toBe(false);
  expect(isPulsar({ vendorId: 0x3554, productId: 0xf517 })).toBe(false);
  expect(pulsarModel(1)?.sensor).toBe("x");
  expect(pulsarModel(101)).toMatchObject({
    name: "Feinmann F01 Noctua Edition",
    sensor: "m",
  });
  expect(pulsarModel(161)).toBeNull();
});

it("reads a mouse without writing and refuses unknown or absent ones", async () => {
  const m = new Pulsar();
  const s = await readPulsar(hid(m), 5);
  expect(s).toMatchObject({
    model: { name: "X2 CrazyLight Mini", sensor: "x" },
    firmware: "3.05",
    wired: false,
    battery: { percent: 77, charging: false },
    hertz: 1000,
    active: 2,
    lod: 1,
    debounce: 3,
    sleep: 60,
    motionSync: true,
    angleSnap: false,
    ripple: false,
  });
  expect(s.stages.map((d) => d.x)).toEqual([400, 800]);
  // A 4K receiver.
  expect(s.rates).toEqual([125, 250, 500, 1000, 2000, 4000]);
  expect(m.writes).toEqual([]);
  expect(m.opened).toBe(false);
  m.online = 0;
  await expect(readPulsar(hid(m), 5)).rejects.toThrow("no mouse connected");
  m.cid = 1;
  await expect(readPulsar(hid(m), 5)).rejects.toThrow("does not know");
});

it("writes DPI in each sensor's format, as the vendor page encodes it", async () => {
  // [x low, y low, high and range bits, check], computed by hand.
  expect(pulsarRow("x", 800)).toEqual([79, 79, 0x00, 183]);
  expect(pulsarRow("x", 10050)).toEqual([0, 0, 0x22, 51]);
  expect(pulsarRow("x", 32000)).toEqual([119, 119, 0x33, 52]);
  expect(pulsarRow("5", 32000)).toEqual([63, 63, 0x55, 130]);
  expect(pulsarRow("m", 42000)).toEqual([0x0f, 0xa4, 0x0f, 0xa4, 0, 239]);
  const values: Record<Sensor, number[]> = {
    x: [10, 10000, 10050, 30000, 30100, 32000],
    "5": [50, 12800, 13000, 30000, 30100, 32000],
    m: [50, 1601, 42000],
  };
  for (const sensor of ["x", "5", "m"] as const) {
    const m = new Pulsar(sensor);
    for (const value of values[sensor]) {
      m.writes = [];
      const s = await applyPulsar(hid(m), { kind: "dpi", stage: 2, value }, 5);
      expect(s.stages[1]).toEqual({ x: value, y: value });
      expect(m.writes).toEqual([
        [sensor === "m" ? 0x1b06 : 16, ...pulsarRow(sensor, value)],
      ]);
    }
  }
  expect(validPulsarDpi(pulsarModel(1)!, 10010)).toBe(false);
  expect(validPulsarDpi(pulsarModel(68)!, 30050)).toBe(false);
});

it("writes one setting and reads it back", async () => {
  const m = new Pulsar();
  const cases: [PulsarChange, number[][]][] = [
    [{ kind: "hertz", value: 4000 }, [[0, 0x20, 53]]],
    [{ kind: "active", value: 1 }, [[4, 0, 85]]],
    [{ kind: "lod", value: 0.7 }, [[10, 3, 82]]],
    [{ kind: "debounce", value: 0 }, [[169, 0, 85]]],
    [{ kind: "motionSync", value: false }, [[171, 0, 85]]],
    [{ kind: "angleSnap", value: true }, [[175, 1, 84]]],
    [{ kind: "ripple", value: true }, [[177, 1, 84]]],
    [
      { kind: "sleep", value: 1800 },
      [
        [173, 180, 161],
        [183, 180, 161],
      ],
    ],
  ];
  for (const [change, writes] of cases) {
    m.writes = [];
    await applyPulsar(hid(m), change, 5);
    expect(m.writes).toEqual(writes);
  }
  const newer = new Pulsar("m");
  await applyPulsar(hid(newer), { kind: "lod", value: 1.7 }, 5);
  expect(newer.writes).toEqual([[10, 11, 74]]);
});

it("refuses bad values and reports silence or an unconfirmed write", async () => {
  const m = new Pulsar();
  await expect(
    applyPulsar(hid(m), { kind: "hertz", value: 8000 }, 5),
  ).rejects.toThrow("does not offer");
  await expect(
    applyPulsar(hid(m), { kind: "dpi", stage: 3, value: 800 }, 5),
  ).rejects.toThrow("2 stages");
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyPulsar(hid(m), { kind: "ripple", value: true }, 5),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(1);
  m.silent = true;
  await expect(readPulsar(hid(m), 5)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});

it("drives Scyrox mice over the same protocol with their own limits", async () => {
  const scyrox = (productId: number, sensor: Sensor, mid: number) => {
    const m = new Pulsar(sensor);
    Object.assign(m, { vendorId: 0x3554, productId, cid: 0x3e, mid });
    return m;
  };
  // V8 on its cable: 1000 Hz ceiling, three lift-off codes, 30 ms debounce.
  const v8 = scyrox(0xf5f6, "5", 1);
  v8.type = 2;
  v8.memory.set([3, 82], 10);
  v8.memory.set([20, 65], 169);
  expect(await readPulsar(hid(v8), 5)).toMatchObject({
    model: { name: "Scyrox V8" },
    rates: [125, 250, 500, 1000],
    lod: 0.7,
    debounce: 20,
  });
  expect((await readPulsar(hid(scyrox(0xf5f7, "5", 2)), 5)).model.name).toBe(
    "Scyrox V6",
  );
  // V8S: the 3955 records, 1600 DPI as the source's example bytes.
  const v8s = scyrox(0xf517, "m", 5);
  await applyPulsar(hid(v8s), { kind: "dpi", stage: 1, value: 1600 }, 5);
  expect(v8s.writes).toEqual([[0x1b00, 0x3f, 6, 0x3f, 6, 0, 0xcb]]);
  v8s.writes = [];
  await applyPulsar(hid(v8s), { kind: "lod", value: 1.6 }, 5);
  expect(v8s.writes).toEqual([[10, 5, 80]]);
  v8s.writes = [];
  for (const [change, message] of [
    [{ kind: "dpi", stage: 1, value: 1605 }, "range or step"],
    [{ kind: "debounce", value: 16 }, "0–15"],
    [{ kind: "lod", value: 2 }, "not offered"],
  ] as [PulsarChange, string][])
    await expect(applyPulsar(hid(v8s), change, 5)).rejects.toThrow(message);
  expect(v8s.writes).toEqual([]);
  // Another CompX mouse behind a claimed id is not touched.
  const other = scyrox(0xf5f6, "5", 99);
  await expect(readPulsar(hid(other), 5)).rejects.toThrow("does not know");
});

it("drives Zaopin mice with the bytes OpenMouse read from a Z1 PRO", async () => {
  const zaopin = (productId: number, mid: number) => {
    const m = new Pulsar("5");
    Object.assign(m, { vendorId: 0x3554, productId, cid: 7, mid });
    return m;
  };
  expect(isPulsarFamily({ vendorId: 0x3554, productId: 0xf524 })).toBe(true);
  // The 8K receiver was never tested.
  expect(isPulsarFamily({ vendorId: 0x3554, productId: 0xf527 })).toBe(false);
  // Z1 PRO on its cable: 1000 Hz, 20 ms debounce, no sleep control.
  const z1 = zaopin(0xf526, 1);
  z1.type = 2;
  z1.memory.set([20, 65], 169);
  const s = await readPulsar(hid(z1), 5);
  expect(s).toMatchObject({
    model: { name: "Zaopin Z1 PRO", max: 26000 },
    rates: [125, 250, 500, 1000],
    lod: 1,
    debounce: 20,
    sleep: null,
  });
  // Stage 3 bytes from the hardware dump at memory 0x14.
  for (const [dpi, row] of [
    [12800, [0xff, 0xff, 0x00, 0x57]],
    [12850, [0x00, 0x00, 0x44, 0x11]],
    [26000, [0x07, 0x07, 0x88, 0xbf]],
  ] as const) {
    z1.writes = [];
    z1.memory.set([3, 82], 2);
    z1.memory.set(pulsarRow("5", 1600), 20);
    await applyPulsar(hid(z1), { kind: "dpi", stage: 3, value: dpi }, 5);
    expect(z1.writes).toEqual([[0x14, ...row]]);
  }
  z1.writes = [];
  await applyPulsar(hid(z1), { kind: "lod", value: 2 }, 5);
  expect(z1.writes).toEqual([[10, 2, 83]]);
  z1.writes = [];
  for (const [change, message] of [
    [{ kind: "dpi", stage: 1, value: 26050 }, "range or step"],
    [{ kind: "lod", value: 0.7 }, "not offered"],
    [{ kind: "sleep", value: 60 }, "does not report"],
    [{ kind: "debounce", value: 21 }, "0–20"],
  ] as [PulsarChange, string][])
    await expect(applyPulsar(hid(z1), change, 5)).rejects.toThrow(message);
  expect(z1.writes).toEqual([]);
  // The PAW3950 MAX goes to 30,000 with the 0.7 mm stop.
  const max = zaopin(0xf524, 4);
  expect((await readPulsar(hid(max), 5)).model.name).toBe("Zaopin Z1 PRO MAX");
  await applyPulsar(hid(max), { kind: "lod", value: 0.7 }, 5);
  // A receiver answering another maker's id is not touched.
  await expect(readPulsar(hid(zaopin(0xf524, 9)), 5)).rejects.toThrow(
    "does not know",
  );
});

it("drives Lamzu's CompX mice with their own rates, lift-off and sleep", async () => {
  const lamzu = (productId: number, productName = "LAMZU Atlantis Pro") => {
    const m = new Pulsar("5");
    // Neither path asks whether a mouse is online.
    Object.assign(m, { vendorId: 0x3554, productId, productName, online: 0 });
    return m;
  };
  expect(isPulsarFamily({ vendorId: 0x3554, productId: 0xf50f })).toBe(true);
  // The 1K receiver was never tested.
  expect(isPulsarFamily({ vendorId: 0x3554, productId: 0xf50d })).toBe(false);
  // Cable: 1000 Hz may be stored as 0x10, as on the Atlantis Mini 4K.
  const cable = lamzu(0xf50f);
  cable.memory.set([0x10, 0x45], 0);
  const s = await readPulsar(hid(cable), 5);
  expect(s).toMatchObject({
    model: { name: "Lamzu Atlantis family" },
    rates: [125, 250, 500, 1000],
    hertz: 1000,
    lod: 1,
    sleep: 60,
  });
  const cases: [PulsarChange, number[][]][] = [
    [{ kind: "hertz", value: 500 }, [[0, 2, 83]]],
    [{ kind: "lod", value: 2 }, [[10, 2, 83]]],
    [{ kind: "debounce", value: 6 }, [[169, 6, 79]]],
    // Lamzu keeps one timer: nothing goes to 183.
    [{ kind: "sleep", value: 30 }, [[173, 3, 82]]],
  ];
  for (const [change, writes] of cases) {
    cable.writes = [];
    await applyPulsar(hid(cable), change, 5);
    expect(cable.writes).toEqual(writes);
  }
  expect(
    (await readPulsar(hid(lamzu(0xf50f, "LAMZU MAYA")), 5)).model.name,
  ).toBe("Lamzu Maya");
  // Receiver: the handshake names the Thorn; the rate is only shown.
  const rx = lamzu(0xf510);
  Object.assign(rx, { cid: 0x0b, mid: 3 });
  rx.memory.set([0x20, 0x35], 0);
  const r = await readPulsar(hid(rx), 5);
  expect(r.model.name).toBe("Lamzu Thorn");
  expect(r.hertz).toBe(4000);
  rx.writes = [];
  await expect(
    applyPulsar(hid(rx), { kind: "hertz", value: 1000 }, 5),
  ).rejects.toThrow("not changed");
  await expect(
    applyPulsar(hid(rx), { kind: "lod", value: 0.7 }, 5),
  ).rejects.toThrow("not offered");
  expect(rx.writes).toEqual([]);
  await applyPulsar(hid(rx), { kind: "dpi", stage: 2, value: 2000 }, 5);
  expect(rx.writes).toEqual([[16, ...pulsarRow("5", 2000)]]);
});
