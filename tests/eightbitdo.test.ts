import { describe, expect, it } from "vitest";
import {
  applyEightBitDo,
  isEightBitDo,
  readEightBitDo,
  type EightBitDoHid,
} from "@/services/hardware/eightBitDo";

type Listener = (e: { reportId: number; data: DataView }) => void;
const le = (v: number) => [v & 255, v >> 8];

/**
 * An R8 receiver as OpenMouse (7b3b657, docs/8bitdo-retro-r8.md) recorded
 * it: every mouse request is first acknowledged with 0x21, then answered.
 */
class R8 {
  vendorId = 0x2dc8;
  productId = 0x5206;
  productName = "8BitDo Retro R8 Mouse Adapter";
  opened = false;
  collections = [{ usagePage: 0xff00, usage: 0x01 }];
  linked = 1;
  /** Answer only with the acknowledgement this many times. */
  drop = 0;
  table = [
    [800, 1200, 1600, 2400, 3200, 6400],
    [800, 1200, 1600, 2400, 3200, 6400],
  ];
  mask = 0x3f;
  active = 1;
  rates = [250, 500, 1000, 2000, 4000, 0];
  rate = 1;
  lod = 1;
  writes: number[][] = [];
  private listeners = new Set<Listener>();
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
    const d = new Uint8Array(64);
    d.set(bytes);
    for (const l of [...this.listeners])
      l({ reportId: 0, data: new DataView(d.buffer) });
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    expect(p).toHaveLength(64);
    const [a, b, cmd, op] = p;
    queueMicrotask(() => {
      if (a === 0x06) return this.emit([0x26, b, cmd, 0x11, this.linked]);
      expect([a, b]).toEqual([1, 6]);
      // Never ids that drop the mouse off the receiver.
      expect([0x1e, 0x20]).not.toContain(cmd);
      this.emit([0x21, 6, cmd, 1, 0, 0, 0x14]);
      if (this.drop-- > 0) return;
      const head = [1, 6, cmd];
      if (op === 4) {
        this.writes.push([cmd, ...p.slice(4, 20)]);
        const q = p.slice(4);
        if (cmd === 0x26) this.lod = q[0];
        if (cmd === 0x12) this.active = q[1];
        if (cmd === 0x0d) this.rate = q[1];
        if (cmd === 0x28)
          this.table[q[0]] = Array.from(
            { length: 6 },
            (_, i) => q[2 + i * 2] | (q[3 + i * 2] << 8),
          );
        return this.emit([...head, 0x14]);
      }
      let body: number[] = [];
      if (cmd === 0x12)
        body = [6, this.active, ...le(this.table[0][this.active])];
      if (cmd === 0x28)
        body = [p[4], this.mask, ...this.table[p[4]].flatMap(le)];
      if (cmd === 0x0d) body = [5, this.rate, 0, 0, ...this.rates.flatMap(le)];
      if (cmd === 0x26) body = [this.lod];
      if (cmd === 0x25) body = [0, 0, 0, 1];
      this.emit([...head, 0x11, ...body]);
    });
  }
}
const hid = (m: R8) => m as unknown as EightBitDoHid;

describe("8BitDo Retro R8", () => {
  it("claims only the receiver", () => {
    expect(isEightBitDo({ vendorId: 0x2dc8, productId: 0x5206 })).toBe(true);
    // Bluetooth has no mapped vendor channel.
    expect(isEightBitDo({ vendorId: 0x2dc8, productId: 0x5205 })).toBe(false);
  });

  it("reads the mouse past the receiver's acknowledgement, without writing", async () => {
    const m = new R8();
    m.mask = 0x3b; // stage 3 off
    expect(await readEightBitDo(hid(m), 50, 0)).toEqual({
      edition: "N Edition",
      rates: [250, 500, 1000, 2000, 4000],
      hertz: 500,
      stages: [800, 1200, 2400, 3200, 6400],
      active: 2,
      lod: 1,
    });
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("writes in the vendor tool's layouts and reads back", async () => {
    const m = new R8();
    await applyEightBitDo(hid(m), { kind: "hertz", value: 1000 }, 50, 0);
    expect(m.writes[0].slice(0, 9)).toEqual([0x0d, 5, 2, 0, 0, 0, 0, 250, 0]);
    m.writes = [];
    await applyEightBitDo(hid(m), { kind: "lod", value: 2 }, 50, 0);
    expect(m.writes).toEqual([[0x26, 2, ...Array(15).fill(0)]]);
    m.writes = [];
    await applyEightBitDo(hid(m), { kind: "active", value: 1 }, 50, 0);
    expect(m.writes[0].slice(0, 5)).toEqual([0x12, 6, 0, ...le(800)]);
    m.writes = [];
    // The active stage: X, Y, then the active selection with the new value.
    const s = await applyEightBitDo(
      hid(m),
      { kind: "dpi", stage: 1, value: 6350 },
      50,
      0,
    );
    expect(s.stages[0]).toBe(6350);
    expect(m.writes.map((w) => w.slice(0, 2))).toEqual([
      [0x28, 0],
      [0x28, 1],
      [0x12, 6],
    ]);
    expect(m.table[1][0]).toBe(6350);
  });

  it("retries a read the mouse missed, and reports a sleeping mouse", async () => {
    const m = new R8();
    m.drop = 1;
    expect((await readEightBitDo(hid(m), 50, 0)).hertz).toBe(500);
    m.linked = 0;
    await expect(readEightBitDo(hid(m), 50, 0)).rejects.toThrow("asleep");
  });

  it("refuses values it cannot store, before writing", async () => {
    const m = new R8();
    for (const change of [
      { kind: "hertz", value: 8000 },
      { kind: "dpi", stage: 1, value: 26050 },
      { kind: "dpi", stage: 7, value: 800 },
    ] as const)
      await expect(applyEightBitDo(hid(m), change, 50, 0)).rejects.toThrow();
    expect(m.writes).toEqual([]);
  });
});
