import { describe, expect, it } from "vitest";
import {
  applyVaxee,
  isVaxee,
  readVaxee,
  vaxeeData,
  vaxeeRates,
  type VaxeeHid,
} from "@/services/hardware/vaxee";

/**
 * An emulated VAXEE: stores each command's value and answers a read with
 * [report id, 0xA5, command, 1, length, data…], as Chrome on Windows does.
 * The starting values are the E1 Wireless replies OpenMouse captured.
 */
class Vx {
  opened = false;
  vendorId = 0x3057;
  productName = "VAXEE 4K Wireless 1.0";
  collections = [
    { usagePage: 0xff05, usage: 1, featureReports: [{ reportId: 0x0e }] },
  ];
  values: Record<number, number[]> = {
    0x0a: [0x10, 0x10],
    0x02: [3],
    0x07: [2],
    0x09: [1],
    0x0b: [7],
    0x10: [0],
    0x05: [5],
    0x08: [1],
    0x13: [0],
    0x01: [0x59, 0x00],
  };
  stages = [400, 800, 800, 3200];
  writes: number[][] = [];
  ignore = false;
  private reply: number[] = [];
  constructor(public productId = 0x2001) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, f: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(0x0e);
    expect(f).toHaveLength(63);
    const [magic, cmd, type, n] = f;
    expect(magic).toBe(0xa5);
    const args = [...f.slice(4, 4 + n)];
    if (type === 2) {
      this.writes.push([cmd, ...args]);
      if (!this.ignore) {
        if (cmd === 0x04) this.stages[args[0] - 1] = args[1] | (args[2] << 8);
        else this.values[cmd] = args;
      }
      this.reply = [0xa5, cmd, 3, 1, 1];
      return;
    }
    const data =
      cmd === 0x04
        ? [
            args[0],
            this.stages[args[0] - 1] & 255,
            this.stages[args[0] - 1] >> 8,
          ]
        : this.values[cmd];
    this.reply = [0xa5, cmd, 1, data.length, ...data];
  }
  async receiveFeatureReport(id: number) {
    const b = new Uint8Array(64);
    b.set([id, ...this.reply]);
    return new DataView(b.buffer);
  }
}
const hid = (m: Vx) => m as unknown as VaxeeHid;

describe("VAXEE", () => {
  it("knows the Control Center ids and each receiver's rates", () => {
    expect(isVaxee({ vendorId: 0x3057, productId: 0x1010 })).toBe(true);
    expect(isVaxee({ vendorId: 0x3057, productId: 0x9999 })).toBe(false);
    expect(vaxeeRates({ vendorId: 0x3057, productId: 0x2001 })).toEqual([
      500, 1000, 2000, 4000,
    ]);
    expect(vaxeeRates({ vendorId: 0x3057, productId: 0x1010 })).toEqual([
      500, 1000,
    ]);
  });

  it("reads replies with or without the report id", () => {
    const withId = new DataView(
      Uint8Array.from([0x0e, 0xa5, 0x04, 1, 3, 4, 0x80, 0x0c]).buffer,
    );
    const without = new DataView(
      Uint8Array.from([0xa5, 0x04, 1, 3, 4, 0x80, 0x0c]).buffer,
    );
    expect(vaxeeData(withId, 4, 3)).toEqual([4, 0x80, 0x0c]);
    expect(vaxeeData(without, 4, 3)).toEqual([4, 0x80, 0x0c]);
    expect(() => vaxeeData(withId, 2, 1)).toThrow();
  });

  it("decodes the captured E1 state", async () => {
    const s = await readVaxee(hid(new Vx()), 0);
    expect(s).toMatchObject({
      name: "VAXEE E1 Wireless",
      receiver: true,
      firmware: "59",
      battery: 35,
      charging: false,
      active: 2,
      stages: [400, 800, 800, 3200],
      hertz: 1000,
      lod: "low",
      clickMs: 0,
      competitive: true,
      motionSync: false,
      stable: false,
    });
  });

  it("reselects the active stage after changing its DPI", async () => {
    const m = new Vx();
    const s = await applyVaxee(
      hid(m),
      { kind: "dpi", stage: 2, value: 1600 },
      0,
    );
    expect(s.stages[2]).toBe(1600);
    expect(m.writes).toEqual([
      [0x04, 3, 0x40, 0x06],
      [0x02, 3],
    ]);
  });

  it("writes click latency, tracking and lift-off codes", async () => {
    const m = new Vx();
    await applyVaxee(hid(m), { kind: "clickMs", value: 2 }, 0);
    await applyVaxee(hid(m), { kind: "motionSync", value: true }, 0);
    await applyVaxee(hid(m), { kind: "competitive", value: false }, 0);
    await applyVaxee(hid(m), { kind: "lod", value: "high" }, 0);
    await applyVaxee(hid(m), { kind: "stable", value: true }, 0);
    expect(m.writes).toEqual([
      [0x05, 1],
      [0x08, 3],
      [0x08, 4],
      [0x09, 2],
      [0x13, 1],
    ]);
  });

  it("uses two tracking bytes on the newer models", async () => {
    const m = new Vx(0x2002);
    m.values[0x08] = [1, 0];
    const s = await applyVaxee(hid(m), { kind: "motionSync", value: true }, 0);
    expect(s.motionSync).toBe(true);
    expect(m.writes).toEqual([[0x08, 1, 1]]);
  });

  it("refuses what the firmware refuses, before writing", async () => {
    const cable = new Vx(0x1010);
    await expect(
      applyVaxee(hid(cable), { kind: "competitive", value: false }, 0),
    ).rejects.toThrow(/cable/);
    await expect(
      applyVaxee(hid(cable), { kind: "hertz", value: 4000 }, 0),
    ).rejects.toThrow();
    const fast = new Vx();
    fast.values[0x07] = [4];
    await expect(
      applyVaxee(hid(fast), { kind: "competitive", value: false }, 0),
    ).rejects.toThrow(/1000 Hz/);
    await expect(
      applyVaxee(hid(fast), { kind: "dpi", stage: 0, value: 125 }, 0),
    ).rejects.toThrow();
    expect([...cable.writes, ...fast.writes]).toEqual([]);
  });

  it("fails when the mouse does not keep the value", async () => {
    const m = new Vx();
    m.ignore = true;
    await expect(
      applyVaxee(hid(m), { kind: "hertz", value: 500 }, 0),
    ).rejects.toThrow(/confirm/);
    expect(m.opened).toBe(false);
  });
});
