import { describe, expect, it } from "vitest";
import {
  packAtkMacro,
  readAtkExtras,
  readAtkMacro,
  setAtkButton,
  setAtkMacro,
  setAtkProfile,
  unpackAtkMacro,
  type AtkHid,
  type MacroStep,
} from "@/services/hardware/atk";

const record = (klass: number, v1: number, v2 = 0) => [
  klass,
  v1,
  v2,
  (0x55 - klass - v1 - v2) & 0xff,
];

/**
 * An ATK mouse with the button table at 0x60 and macro slots from 0x300, as
 * OpenMouse (7b3b657, src/atk) describes them: reads answer from memory,
 * writes land in memory, 0x0E reports the bank and 0x0F switches it.
 */
class Mouse extends EventTarget {
  vendorId = 0x373b;
  productId = 0x103f;
  productName = "MAD R";
  opened = false;
  memory = new Map<number, number>();
  writes: number[][] = [];
  bank = 0;
  /** Macro writes at or above this address are dropped (a failing slot). */
  dropFrom = Infinity;
  collections = [
    {
      usagePage: 0xff04,
      usage: 2,
      outputReports: [{ reportId: 8 }],
      featureReports: [{ reportId: 8 }],
    },
  ];
  constructor() {
    super();
    [
      record(1, 1),
      record(1, 2),
      record(1, 4),
      record(1, 8),
      record(1, 16),
      record(2, 1),
    ].forEach((r, i) => this.put(0x60 + i * 4, r));
  }
  put(address: number, bytes: number[]) {
    bytes.forEach((b, i) => this.memory.set(address + i, b));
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
  async sendReport(_id: number, p: Uint8Array) {
    if (p[0] === 0x0e) this.reply([0x0e, 0, 0, 0, 1, this.bank]);
    if (p[0] === 0x08) {
      const address = (p[2] << 8) | p[3];
      const data = Array.from(
        { length: p[4] },
        (_, i) => this.memory.get(address + i) ?? 0,
      );
      this.reply([0x08, 0, p[2], p[3], p[4], ...data]);
    }
  }
  async sendFeatureReport(_id: number, p: Uint8Array) {
    const address = (p[2] << 8) | p[3];
    if (p[0] === 0x07) {
      const data = [...p.slice(5, 5 + p[4])];
      this.writes.push([address, ...data]);
      if (address < this.dropFrom) this.put(address, data);
    }
    if (p[0] === 0x0f) this.bank = p[5];
  }
}
const hid = (m: Mouse) => m as unknown as AtkHid;
const signal = () => new AbortController().signal;

const macro: MacroStep[] = [
  { kind: "key-down", code: 0x04, delay: 30 },
  { kind: "key-up", code: 0x04, delay: 25 },
  { kind: "mouse-down", code: 1, delay: 50 },
  { kind: "mouse-up", code: 1, delay: 50 },
  { kind: "wheel-down", code: 0, delay: 40 },
];

describe("ATK buttons, macros and profiles", () => {
  it("packs a macro the way the slot stores it and reads it back", () => {
    const bytes = packAtkMacro(macro);
    expect(bytes.slice(0, 9)).toEqual([8, 2, 2, 2, 2, 2, 2, 2, 2]);
    const body = bytes.slice(31);
    // A wheel step takes two actions: the turn and its release.
    expect(body[0]).toBe(6);
    expect(body.slice(1, 6)).toEqual([0x81, 0x04, 0, 0, 30]);
    expect(body.slice(21, 31)).toEqual([6, 255, 0, 0, 40, 6, 0, 0, 0, 40]);
    expect(body.reduce((a, b) => a + b, 0) & 0xff).toBe(0x55);
    expect(unpackAtkMacro(body[0], body.slice(1, -1))).toEqual(macro);
  });

  it("raises a gap under 20 ms except after the last step", () => {
    const body = packAtkMacro([
      { kind: "key-down", code: 5, delay: 3 },
      { kind: "key-up", code: 5, delay: 0 },
    ]).slice(31);
    expect(body[5]).toBe(20);
    expect(body[10]).toBe(0);
  });

  it("refuses steps it cannot store", () => {
    expect(() =>
      packAtkMacro([{ kind: "mouse-down", code: 3, delay: 0 }]),
    ).toThrow();
    expect(() =>
      packAtkMacro(Array(71).fill({ kind: "key-down", code: 4, delay: 20 })),
    ).toThrow(/70/);
    expect(() => unpackAtkMacro(1, [0x83, 1, 0, 0, 20])).toThrow();
  });

  it("reads the buttons and the active profile without writing", async () => {
    const m = new Mouse();
    m.bank = 2;
    const e = await readAtkExtras(hid(m), signal());
    expect(e.profile).toBe(3);
    expect(e.buttons?.[5]).toEqual({ klass: 2, v1: 1, v2: 0 });
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("changes one button record and keeps its neighbour", async () => {
    const m = new Mouse();
    const list = await setAtkButton(
      hid(m),
      3,
      { klass: 2, v1: 2, v2: 0 },
      signal(),
    );
    expect(list[3]).toEqual({ klass: 2, v1: 2, v2: 0 });
    expect(m.writes).toEqual([[0x68, ...record(1, 4), ...record(2, 2)]]);
  });

  it("writes nothing when the button table does not check out", async () => {
    const m = new Mouse();
    m.put(0x68, [1, 4, 0, 0]);
    expect((await readAtkExtras(hid(m), signal())).buttons).toBeNull();
    await expect(
      setAtkButton(hid(m), 0, { klass: 0, v1: 0, v2: 0 }, signal()),
    ).rejects.toThrow(/Nothing was changed/);
    expect(m.writes).toEqual([]);
  });

  it("stores a macro in its slot, binds it and loads it again", async () => {
    const m = new Mouse();
    const list = await setAtkMacro(hid(m), 4, 2, 254, macro, signal());
    expect(list[4]).toEqual({ klass: 6, v1: 2, v2: 254 });
    expect(m.writes[0][0]).toBe(0x300 + 2 * 384);
    expect(await readAtkMacro(hid(m), 2, signal())).toEqual(macro);
    expect(await readAtkMacro(hid(m), 0, signal())).toEqual([]);
  });

  it("puts the slot back and leaves the button when a macro does not stick", async () => {
    const m = new Mouse();
    const base = 0x300 + 384;
    m.dropFrom = base + 40;
    await expect(setAtkMacro(hid(m), 1, 1, 0, macro, signal())).rejects.toThrow(
      /put back/,
    );
    expect(m.memory.get(base + 31) ?? 0).toBe(0);
    expect(m.writes.some(([a]) => a < 0x300)).toBe(false);
  });

  it("switches the profile and confirms it", async () => {
    const m = new Mouse();
    expect(await setAtkProfile(hid(m), 4, signal())).toBe(4);
    expect(m.bank).toBe(3);
    await expect(setAtkProfile(hid(m), 5, signal())).rejects.toThrow();
  });
});
