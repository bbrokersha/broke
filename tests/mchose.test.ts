import { expect, it } from "vitest";
import {
  applyMchose,
  isMchose,
  mchoseFrame,
  mchoseModelFor,
  readMchose,
  type MchoseChange,
  type MchoseHid,
} from "@/services/hardware/mchose";

type Listener = (e: { reportId: number; data: DataView }) => void;

/** An emulated MCHOSE mouse answering 0x4D frames. */
class Mchose {
  opened = false;
  vendorId = 0x3837;
  collections = [{ outputReports: [{ reportId: 77 }] }];
  /** profile, rate|dpi, 2.4G rate|dpi, sleep, never, sensor, angle, L, R */
  settings = [0, 0x31, 0x31, 3, 0, 0x30, 5, 4, 6];
  stages = [400, 800, 1600];
  active = 1;
  split = 0;
  lod = 2;
  writes: number[][] = [];
  busy = 0;
  silent = false;
  ignoreWrites = false;
  private listeners = new Set<Listener>();
  constructor(
    public productId = 0x4030,
    public productName = "MCHOSE A7 V3",
  ) {}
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
  private reply(command: number, payload: number[]) {
    const r = new Uint8Array(63);
    r.set([1, 0, payload.length, command & 255, command >> 8, 0, 0]);
    r.set(payload, 7);
    queueMicrotask(() => {
      for (const l of this.listeners) {
        // A device report with another command must be ignored.
        l({
          reportId: 77,
          data: new DataView(Uint8Array.of(1, 0, 3, 0, 6).buffer),
        });
        l({ reportId: 77, data: new DataView(r.buffer) });
      }
    });
  }
  async sendReport(id: number, f: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(77);
    expect(f).toHaveLength(63);
    const length = f[2];
    expect(f.slice(1, 8 + length).reduce((a, b) => a ^ b, 0)).toBe(0);
    if (this.silent) return;
    const command = f[3] | (f[4] << 8);
    const data = [...f.slice(7, 7 + length)];
    if (command >> 8 === 1) {
      this.writes.push([command, ...data]);
      if (!this.ignoreWrites) this.store(command, data);
      return this.reply(command, [0]);
    }
    if (command === 0x0900) {
      const info = new Array(14).fill(0);
      info[11] = 1;
      info[12] = 81;
      return this.reply(command, info);
    }
    if (command === 0x0901) return this.reply(command, [0x00, 0x09]);
    if (command === 0x0002) {
      if (this.busy-- > 0) return this.reply(command, [0xff]);
      return this.reply(command, [...this.settings, 0, 0, 0]);
    }
    if (command === 0x0003) {
      const scale = data[1] ? 2 : 1;
      return this.reply(command, [
        data[0],
        data[1],
        this.stages.length,
        this.active,
        this.split,
        ...this.stages.flatMap((d) => [(d * scale) & 255, (d * scale) >> 8]),
      ]);
    }
    if (command === 0x0009) return this.reply(command, [this.lod]);
  }
  private store(command: number, d: number[]) {
    if (command === 0x0102) this.settings = d.slice(0, 9);
    if (command === 0x0104) {
      this.active = d[1];
      if (!d[2]) this.stages[d[1]] = d[3] | (d[4] << 8);
    }
    if (command === 0x0109) this.lod = d[1];
  }
}
const hid = (m: Mchose) => m as unknown as MchoseHid;
const zeros = new Array(10).fill(0);

it("names a mouse by cable id, or by exact name behind its receiver", () => {
  const of = (productId: number, name = "") =>
    mchoseModelFor({ vendorId: 0x3837, productId, name })?.name;
  expect(of(0x403d)).toBe("MCHOSE A7 V3 Ultra");
  expect(of(0x1014, "RealTek MCHOSE K5 Pro")).toBe("MCHOSE K5 Pro");
  expect(of(0x1014, "2.4G Dongle")).toBeUndefined();
  // V7 has its own receiver id.
  expect(of(0x1014, "MCHOSE V7")).toBeUndefined();
  expect(isMchose({ vendorId: 0x3837, productId: 0x1014 })).toBe(true);
  // An older-generation id from the same vendor.
  expect(isMchose({ vendorId: 0x3837, productId: 0x100b })).toBe(false);
});

it("builds frames with an XOR checksum", () => {
  expect([...mchoseFrame(0x0109, [0, 3]).slice(0, 10)]).toEqual([
    1,
    1,
    2,
    0x09,
    0x01,
    0,
    0,
    0,
    3,
    1 ^ 2 ^ 9 ^ 1 ^ 3,
  ]);
});

it("reads without writing, waiting while the mouse is busy", async () => {
  const m = new Mchose();
  m.busy = 2;
  expect(await readMchose(hid(m), 5)).toMatchObject({
    model: { name: "MCHOSE A7 V3" },
    firmware: "9",
    battery: { percent: 81, charging: true },
    profile: 1,
    hertz: 1000,
    active: 2,
    lod: 1,
    motionSync: true,
    angleSnap: false,
    ripple: false,
    leftDebounce: 4,
    rightDebounce: 6,
    sleep: 3,
  });
  expect(m.writes).toEqual([]);
  expect(m.opened).toBe(false);
  await expect(
    readMchose(hid(new Mchose(0x1014, "2.4G Dongle")), 5),
  ).rejects.toThrow("cable");
});

it("changes one value and keeps the rest of the settings block", async () => {
  const cases: [MchoseChange, number[]][] = [
    [{ kind: "hertz", value: 8000 }, [0, 0x61, 0x61, 3, 0, 0x30, 5, 4, 6]],
    [{ kind: "sleep", value: 0 }, [0, 0x31, 0x31, 3, 1, 0x30, 5, 4, 6]],
    [{ kind: "sleep", value: 30 }, [0, 0x31, 0x31, 30, 0, 0x30, 5, 4, 6]],
    [{ kind: "leftDebounce", value: 9 }, [0, 0x31, 0x31, 3, 0, 0x30, 5, 9, 6]],
    [{ kind: "rightDebounce", value: 1 }, [0, 0x31, 0x31, 3, 0, 0x30, 5, 4, 1]],
    [{ kind: "lod", value: 2 }, [0, 0x31, 0x31, 3, 0, 0x50, 5, 4, 6]],
    [{ kind: "ripple", value: true }, [0, 0x31, 0x31, 3, 0, 0x34, 5, 4, 6]],
    [{ kind: "angleSnap", value: true }, [0, 0x31, 0x31, 3, 0, 0x38, 5, 4, 6]],
    [
      { kind: "motionSync", value: false },
      [0, 0x31, 0x31, 3, 0, 0x20, 5, 4, 6],
    ],
  ];
  for (const [change, block] of cases) {
    const m = new Mchose();
    await applyMchose(hid(m), change, 5);
    expect(m.writes).toEqual([[0x0102, ...block, ...zeros]]);
  }
});

it("writes DPI, stage choice and 3955 lift-off with their own commands", async () => {
  const m = new Mchose(0x403d, "MCHOSE A7 V3 Ultra");
  await applyMchose(hid(m), { kind: "dpi", value: 3200 }, 5);
  expect(m.writes).toEqual([[0x0104, 0, 1, 0, 0x80, 0x0c]]);
  m.writes = [];
  const s = await applyMchose(hid(m), { kind: "active", value: 3 }, 5);
  expect(s.active).toBe(3);
  expect(m.writes).toEqual([[0x0104, 0, 2, 0, 0x40, 0x06]]);
  m.writes = [];
  expect((await applyMchose(hid(m), { kind: "lod", value: 1.7 }, 5)).lod).toBe(
    1.7,
  );
  expect(m.writes).toEqual([[0x0109, 0, 4]]);
});

it("refuses bad values and reports silence or an unconfirmed write", async () => {
  const m = new Mchose();
  await expect(
    applyMchose(hid(m), { kind: "dpi", value: 100 }, 5),
  ).rejects.toThrow("200");
  await expect(
    applyMchose(hid(m), { kind: "lod", value: 0.7 }, 5),
  ).rejects.toThrow("not offered");
  m.settings[5] |= 128; // glass mode
  await expect(
    applyMchose(hid(m), { kind: "lod", value: 2 }, 5),
  ).rejects.toThrow("does not report");
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyMchose(hid(m), { kind: "ripple", value: true }, 5),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(1);
  m.silent = true;
  await expect(readMchose(hid(m), 5)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});
