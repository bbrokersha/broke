import { describe, expect, it } from "vitest";
import {
  applyGearhub,
  gearhubFrame,
  isGearhub,
  readGearhub,
  type GearhubChange,
  type GearhubHid,
} from "@/services/hardware/gearhub";

const action = {
  left: [1, 0, 0xf0, 0],
  right: [1, 0, 0xf1, 0],
  middle: [1, 0, 0xf2, 0],
  back: [1, 0, 0xf3, 0],
  forward: [1, 0, 0xf4, 0],
  dpi: [20, 0, 0, 0],
};

/**
 * A GearHub-V5 mouse as OpenMouse (7b3b657, src/drivers/gearhub/hid.ts)
 * describes it: unnumbered 64-byte feature reports, a checksum in byte 7,
 * and on the receiver the F6 / F7 / command / F7 / FC relay before an answer
 * can be read.
 */
class Mouse {
  vendorId = 0x3151;
  productId: number;
  productName = "mouse";
  opened = false;
  collections = [{ usagePage: 0xffff, usage: 0x02 }];
  deviceId: number;
  online = true;
  options = new Uint8Array(64);
  dpi = new Uint8Array(64);
  keys = new Uint8Array(64);
  writes: number[][] = [];
  /** Write frames are acknowledged but dropped. */
  ignoreWrites = false;
  private selected = false;
  private pending: Uint8Array | null = null;
  private next: Uint8Array | null = null;
  constructor(deviceId: number, productId = 0x402d, ajazz = false) {
    this.deviceId = deviceId;
    this.productId = productId;
    this.options.set([0xd3]);
    this.options[9] = 1; // 1000 Hz
    this.options[10] = 4; // debounce
    this.options[12] = 0x04; // ripple on
    this.options.set([60, 0], 44);
    this.options.set([60, 0], 40);
    this.options[52] = 0;
    this.options[53] = 1;
    this.options[30] = 0x5a; // an unknown byte that must survive
    const table = ajazz
      ? [800, 0, 1600, 0, 0, 3200, 0, 0]
      : [400, 800, 1600, 3200, 6400, 12800];
    this.dpi.set([0xd4, 0, 2, table.length]);
    table.forEach((v, i) => {
      this.dpi.set([v & 255, v >> 8], 8 + i * 2);
      this.dpi.set([v & 255, v >> 8], 24 + i * 2);
      this.dpi.set([i * 10, 200, 30], 40 + i * 3);
    });
    const order = ajazz
      ? [action.left, action.right, action.middle, action.forward, action.back]
      : [action.left, action.right, action.middle, action.back, action.forward];
    [...order, action.dpi].forEach((a, i) => this.keys.set(a, i * 4));
    this.keys[24] = 7; // a macro on slot 6, untouched
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private get relay() {
    return this.productId !== 0x4026;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    expect(data).toHaveLength(64);
    const cmd = data[0];
    if (this.relay && cmd === 0xf6) return void (this.selected = data[1] === 5);
    if (this.relay && cmd === 0xf7) {
      this.next = Uint8Array.from([1, 0, 77, 1, this.online ? 0 : 1, 1]);
      return;
    }
    if (this.relay && cmd === 0xfc) {
      this.next = this.pending;
      return;
    }
    expect(data[7]).toBe(gearhubFrame(data.subarray(0, 7))[7]);
    if (this.relay) expect(this.selected).toBe(true);
    let reply = new Uint8Array(64);
    if (cmd === 0x8f)
      reply.set([0x8f, this.deviceId & 255, this.deviceId >> 8, 0, 0]);
    else if (cmd === 0x80) reply.set([0x80, 2, 3]);
    else if (cmd === 0xd3) reply = this.options.slice();
    else if (cmd === 0xd4) reply = this.dpi.slice();
    else if (cmd === 0xd0) reply = this.keys.slice();
    else {
      this.writes.push([...data]);
      if (this.ignoreWrites) return;
      if (cmd === 0x53) {
        this.options = data.slice();
        this.options[0] = 0xd3;
      }
      if (cmd === 0x54) {
        this.dpi = data.slice();
        this.dpi[0] = 0xd4;
      }
      if (cmd === 0x50) this.keys.set(data.subarray(8, 12), data[2] * 4);
      return;
    }
    if (this.relay) this.pending = reply;
    else this.next = reply;
  }
  async receiveFeatureReport(id: number) {
    expect(id).toBe(0);
    const r = this.next ?? new Uint8Array(64);
    this.next = null;
    return new DataView(r.slice().buffer);
  }
}
const hid = (m: Mouse) => m as unknown as GearhubHid;

describe("GearHub-V5 mice", () => {
  it("claims the receivers and the cable on the ODM vendor id only", () => {
    expect(isGearhub({ vendorId: 0x3151, productId: 0x402d })).toBe(true);
    expect(isGearhub({ vendorId: 0x3151, productId: 0x5007 })).toBe(true);
    expect(isGearhub({ vendorId: 0x3151, productId: 0x4026 })).toBe(true);
    // Bluetooth is not taken; another vendor's 0x4026 is not ours.
    expect(isGearhub({ vendorId: 0x3151, productId: 0x402c })).toBe(false);
    expect(isGearhub({ vendorId: 0x3837, productId: 0x4026 })).toBe(false);
  });

  it("reads an AJ179 PRO through the receiver without writing", async () => {
    const m = new Mouse(1851, 0x402d, true);
    const s = await readGearhub(hid(m), 0);
    expect(s).toMatchObject({
      model: { name: "AJAZZ AJ179 PRO", sensor: "PAW3395" },
      link: "receiver",
      firmware: "3.02",
      battery: 77,
      hertz: 1000,
      lod: 1,
      debounce: 4,
      angleSnap: true,
      ripple: true,
      sleep: 60,
    });
    // Eight slots, three filled; slot 2 is the second filled one.
    expect(s.stages.map((v) => v.x)).toEqual([800, 1600, 3200]);
    expect(s.active).toBe(2);
    expect(s.rates).toContain(8000);
    // AJAZZ keeps Forward in slot 3 and Back in slot 4.
    expect(s.buttons!.map((b) => b.action)).toEqual([
      "Left click",
      "Right click",
      "Middle click",
      "Back",
      "Forward",
      "DPI cycle",
    ]);
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("writes one setting, keeps the rest of the block and reads it back", async () => {
    const m = new Mouse(1851, 0x4026, true);
    const cases: [GearhubChange, (w: number[]) => void][] = [
      [{ kind: "hertz", value: 500 }, (w) => expect(w[9]).toBe(2)],
      [{ kind: "lod", value: 2 }, (w) => expect(w[52]).toBe(1)],
      [{ kind: "debounce", value: 0 }, (w) => expect(w[10]).toBe(0)],
      [{ kind: "angleSnap", value: false }, (w) => expect(w[53]).toBe(0)],
      [{ kind: "ripple", value: false }, (w) => expect(w[12]).toBe(0)],
      [
        { kind: "sleep", value: 300 },
        (w) => {
          expect(w.slice(44, 46)).toEqual([44, 1]);
          expect(w.slice(40, 42)).toEqual([44, 1]);
        },
      ],
    ];
    for (const [change, check] of cases) {
      m.writes = [];
      await applyGearhub(hid(m), change, 0);
      expect(m.writes).toHaveLength(1);
      const w = m.writes[0];
      expect(w[0]).toBe(0x53);
      expect([w[17], w[18], w[30]]).toEqual([255, 8, 0x5a]);
      check(w);
    }
    // The cable stops at 1000 Hz.
    await expect(
      applyGearhub(hid(m), { kind: "hertz", value: 8000 }, 0),
    ).rejects.toThrow("does not offer");
  });

  it("changes a stage in the eight-slot table and keeps every slot and colour", async () => {
    const m = new Mouse(1851, 0x402d, true);
    const before = m.dpi.slice();
    const s = await applyGearhub(
      hid(m),
      { kind: "dpi", stage: 3, value: 26000 },
      0,
    );
    expect(s.stages[2]).toEqual({ x: 26000, y: 26000 });
    const w = m.writes[0];
    expect(w.slice(0, 4)).toEqual([0x54, 0, 2, 8]);
    // Stage 3 is wire slot 5.
    expect(w.slice(18, 20)).toEqual([26000 & 255, 26000 >> 8]);
    expect(w.slice(40, 64)).toEqual([...before.subarray(40, 64)]);
    await applyGearhub(hid(m), { kind: "active", value: 1 }, 0);
    expect(m.dpi[2]).toBe(0);
    await expect(
      applyGearhub(hid(m), { kind: "dpi", stage: 1, value: 26050 }, 0),
    ).rejects.toThrow("26000");
  });

  it("remaps a side button in the right slot and protects Left click", async () => {
    const m = new Mouse(1851, 0x402d, true);
    const s = await applyGearhub(
      hid(m),
      { kind: "button", index: 3, action: "Middle click" },
      0,
    );
    expect(s.buttons![3].action).toBe("Middle click");
    // Back is slot 4 on AJAZZ.
    expect(m.writes[0].slice(0, 3)).toEqual([0x50, 0, 4]);
    expect(m.writes[0].slice(8, 12)).toEqual(action.middle);
    expect(m.keys[24]).toBe(7);
    m.writes = [];
    await expect(
      applyGearhub(hid(m), { kind: "button", index: 0, action: "Back" }, 0),
    ).rejects.toThrow("Left click");
    expect(m.writes).toEqual([]);
  });

  it("uses the shared layout and three lift-off heights on an R2", async () => {
    const m = new Mouse(1893, 0x402d);
    const s = await readGearhub(hid(m), 0);
    expect(s.model.name).toBe("Attack Shark R2");
    expect(s.stages).toHaveLength(6);
    expect(s.lod).toBe(0.7);
    await applyGearhub(hid(m), { kind: "lod", value: 1 }, 0);
    expect(m.options[52]).toBe(1);
    await applyGearhub(
      hid(m),
      { kind: "button", index: 3, action: "Forward" },
      0,
    );
    expect(m.writes.at(-1)!.slice(0, 3)).toEqual([0x50, 0, 3]);
  });

  it("keeps read-only models read-only and refuses unknown ones", async () => {
    const r3 = new Mouse(1643);
    expect((await readGearhub(hid(r3), 0)).model.name).toBe("Attack Shark R3");
    await expect(
      applyGearhub(hid(r3), { kind: "debounce", value: 2 }, 0),
    ).rejects.toThrow("only read");
    expect(r3.writes).toEqual([]);
    await expect(readGearhub(hid(new Mouse(4242)), 0)).rejects.toThrow(
      "does not know",
    );
  });

  it("reports an absent mouse and an unconfirmed write", async () => {
    const m = new Mouse(2285);
    m.online = false;
    await expect(readGearhub(hid(m), 0)).rejects.toThrow("no mouse linked");
    m.online = true;
    m.ignoreWrites = true;
    await expect(
      applyGearhub(hid(m), { kind: "ripple", value: false }, 0),
    ).rejects.toThrow("did not confirm");
    expect(m.opened).toBe(false);
  });
});
