import { describe, expect, it } from "vitest";
import {
  applyDareu,
  dareuChecksum,
  dareuDpiFromId,
  dareuDpiId,
  isDareu,
  readDareu,
  type DareuHid,
} from "@/services/hardware/dareu";

type Listener = (e: { reportId: number; data: DataView }) => void;
const cs = (b: number[]) => dareuChecksum([...b, 0]);

/**
 * A TM265 receiver with the memory layout OpenMouse (7b3b657,
 * src/dareu/index.ts) reads: one checksum byte after each value.
 */
class Tm265 {
  vendorId = 0x260d;
  productId = 0x1114;
  productName = "2.4G Receiver";
  opened = false;
  collections = [
    { usagePage: 0xff05, usage: 0x00 },
    { usagePage: 0xff02, usage: 0x02 },
  ];
  linked = 1;
  /** Addresses whose writes the firmware ignores. */
  stuck = new Set<number>();
  mem = new Uint8Array(0x2000);
  writes: number[][] = [];
  private listeners = new Set<Listener>();
  constructor() {
    const put = (a: number, v: number[]) => this.mem.set(v, a);
    const one = (a: number, v: number) => put(a, [v, cs([v])]);
    one(0, 1); // 1000 Hz
    one(2, 3); // three stages
    one(4, 1); // second active
    [800, 1600, 3200].forEach((dpi, i) => {
      const id = dareuDpiId(dpi)!;
      const r = [id & 255, id & 255, id >> 8];
      put(12 + i * 4, [...r, cs(r)]);
    });
    one(76, 1); // steady
    one(78, 127); // brightness 5
    one(80, 3); // speed
    one(82, 1); // indicator on
    one(173, 6); // indicator sleep 60 s
    one(181, 1); // sleep on
    one(183, 30); // 300 s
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
  private emit(bytes: number[]) {
    const d = new Uint8Array(16);
    d.set(bytes);
    for (const l of [...this.listeners])
      l({ reportId: 8, data: new DataView(d.buffer) });
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(id).toBe(8);
    expect(p).toHaveLength(16);
    expect(p[15]).toBe(dareuChecksum([8, ...p]));
    const [cmd, , hi, lo, len] = p;
    // Only status, battery, firmware and memory reads/writes go out.
    expect([3, 4, 7, 8, 18]).toContain(cmd);
    const addr = (hi << 8) | lo;
    queueMicrotask(() => {
      // An unsolicited event first; it must be ignored.
      this.emit([10, 0, 0, 0, 0, 1]);
      if (cmd === 3) return this.emit([3, 0, 0, 0, 0, this.linked]);
      if (cmd === 4) return this.emit([4, 0, 0, 0, 0, 80, 0]);
      if (cmd === 18) return this.emit([18, 0, 0, 0, 0, 1, 0x23]);
      if (cmd === 8)
        return this.emit([
          8,
          0,
          hi,
          lo,
          len,
          ...this.mem.slice(addr, addr + len),
        ]);
      this.writes.push([addr, ...p.slice(5, 5 + len)]);
      if (!this.stuck.has(addr)) this.mem.set(p.slice(5, 5 + len), addr);
      this.emit([7, 0, hi, lo, len]);
    });
  }
}
const hid = (m: Tm265) => m as unknown as DareuHid;

describe("Dareu A950 PRO Mg", () => {
  it("claims only the receiver whose path was checked on hardware", () => {
    expect(isDareu({ vendorId: 0x260d, productId: 0x1114 })).toBe(true);
    expect(isDareu({ vendorId: 0x260d, productId: 0x1117 })).toBe(false);
  });

  it("encodes DPI past 12800 with the high page", () => {
    expect(dareuDpiId(12800)).toBe(255);
    expect(dareuDpiId(13000)).toBe(0x4403);
    expect(dareuDpiId(26000)).toBe(0x8807);
    expect(dareuDpiId(150)).toBe(2);
    expect(dareuDpiId(125)).toBeNull();
    for (const v of [100, 12850, 25650, 26000])
      expect(dareuDpiFromId(dareuDpiId(v)!)).toBe(v);
  });

  it("reads every setting and ignores unsolicited events", async () => {
    const s = await readDareu(hid(new Tm265()));
    expect(s).toEqual({
      battery: 80,
      charging: false,
      firmware: "1.23",
      hertz: 1000,
      stages: [800, 1600, 3200],
      active: 2,
      led: { mode: 1, brightness: 5, speed: 3 },
      ledSleep: 60,
      sleep: 300,
    });
  });

  it("writes one DPI record and reads it back", async () => {
    const m = new Tm265();
    const s = await applyDareu(hid(m), { kind: "dpi", stage: 3, value: 13000 });
    expect(s.stages).toEqual([800, 1600, 13000]);
    expect(m.writes).toEqual([[20, 3, 3, 0x44, cs([3, 3, 0x44])]]);
  });

  it("writes polling and the active stage with their checksums", async () => {
    const m = new Tm265();
    expect(
      (await applyDareu(hid(m), { kind: "hertz", value: 4000 })).hertz,
    ).toBe(4000);
    expect(
      (await applyDareu(hid(m), { kind: "active", value: 3 })).active,
    ).toBe(3);
    expect(m.writes).toEqual([
      [0, 32, cs([32])],
      [4, 2, cs([2])],
    ]);
  });

  it("turns the indicator off with one write and on in vendor order", async () => {
    const m = new Tm265();
    const off = await applyDareu(hid(m), {
      kind: "led",
      value: { mode: 0, brightness: 5, speed: 3 },
    });
    expect(off.led?.mode).toBe(0);
    expect(m.writes).toEqual([[82, 0, cs([0])]]);
    m.writes = [];
    const on = await applyDareu(hid(m), {
      kind: "led",
      value: { mode: 2, brightness: 10, speed: 1 },
    });
    expect(on.led).toEqual({ mode: 2, brightness: 10, speed: 1 });
    expect(m.writes.map((w) => w[0])).toEqual([82, 76, 78, 80]);
  });

  it("disables sleep without touching the timeout", async () => {
    const m = new Tm265();
    expect((await applyDareu(hid(m), { kind: "sleep", value: 0 })).sleep).toBe(
      0,
    );
    expect(m.writes).toEqual([[181, 0, cs([0])]]);
    expect(
      (await applyDareu(hid(m), { kind: "ledSleep", value: 600 })).ledSleep,
    ).toBe(600);
  });

  it("refuses bad values, a sleeping mouse and an unconfirmed write", async () => {
    const m = new Tm265();
    await expect(
      applyDareu(hid(m), { kind: "dpi", stage: 4, value: 800 }),
    ).rejects.toThrow("3 DPI stages");
    await expect(
      applyDareu(hid(m), { kind: "dpi", stage: 1, value: 125 }),
    ).rejects.toThrow("steps of 50");
    await expect(
      applyDareu(hid(m), { kind: "hertz", value: 8000 }),
    ).rejects.toThrow("offers");
    expect(m.writes).toEqual([]);
    m.stuck.add(0);
    await expect(
      applyDareu(hid(m), { kind: "hertz", value: 500 }),
    ).rejects.toThrow("did not confirm");
    m.linked = 0;
    await expect(readDareu(hid(m))).rejects.toThrow("asleep");
  });

  it("waits for an earlier operation on the receiver instead of failing", async () => {
    // Switching devices and straight back leaves the previous panel's
    // read finishing; the new panel waits for it to close the receiver.
    const m = new Tm265();
    m.opened = true;
    setTimeout(() => (m.opened = false), 60);
    expect((await readDareu(hid(m))).hertz).toBe(1000);
  });
});
