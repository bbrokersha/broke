import { describe, expect, it } from "vitest";
import {
  applyCorsair,
  isCorsairBragi,
  readCorsair,
  type CorsairHid,
} from "@/services/hardware/corsair";

/**
 * A Bragi device: answers GET (2) and SET (1) with [slot, command, status,
 * value u32 LE] as OpenMouse's SCIMITAR RGB ELITE captures show. A receiver
 * relays slot 1 to a paired IRONCLAW.
 */
class Bragi extends EventTarget {
  vendorId = 0x1b1c;
  opened = false;
  productName = "Corsair";
  sent: number[][] = [];
  sizes: number[] = [];
  props: Record<number, number> = {
    0x01: 4,
    0x02: 660,
    0x03: 1,
    0x06: 3,
    0x07: 0,
    0x21: 800,
    0x22: 800,
  };
  child: Record<number, number> = {
    0x01: 4,
    0x03: 1,
    0x0f: 870,
    0x10: 2,
    0x12: 0x1b4c,
    0x21: 1600,
    0x22: 1600,
  };
  collections = [
    { usagePage: 0xff42, usage: 1, outputReports: [{ reportId: 0 }] },
  ];
  constructor(public productId = 0x1be3) {
    super();
    if (productId === 0x1bdc) this.props = { 0x36: 0b10 };
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    this.sizes.push(p.length);
    const slot = p[0] & 7;
    const table = slot ? this.child : this.props;
    let status = 0,
      value = 0;
    if (p[1] === 0x01) {
      this.sent.push([slot, p[2], p[4] | (p[5] << 8)]);
      if (p[2] === 0x21 && (p[4] | (p[5] << 8)) > 18000) status = 1;
      else table[p[2]] = p[4] | (p[5] << 8);
    } else if (p[2] === 0x13) value = 1 | (2 << 8) | (21 << 16);
    else if (p[2] in table) value = table[p[2]];
    else status = 5;
    const r = new Uint8Array(p.length);
    r.set([
      slot,
      p[1],
      status,
      value & 255,
      (value >> 8) & 255,
      value >> 16,
      0,
    ]);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: new DataView(r.buffer),
        }),
      ),
    );
  }
}
const hid = (m: Bragi) => m as unknown as CorsairHid;

describe("Corsair Bragi", () => {
  it("knows the two mice and two receivers, not the headsets", () => {
    expect(isCorsairBragi({ vendorId: 0x1b1c, productId: 0x1be3 })).toBe(true);
    expect(isCorsairBragi({ vendorId: 0x1b1c, productId: 0x1bdc })).toBe(true);
    expect(isCorsairBragi({ vendorId: 0x1b1c, productId: 0x0a14 })).toBe(false);
  });

  it("reads a SCIMITAR RGB ELITE with 128-byte requests and no writes", async () => {
    const m = new Bragi();
    const s = await readCorsair(hid(m), 200);
    expect(s).toMatchObject({
      name: "SCIMITAR RGB ELITE",
      firmware: "1.2.21",
      mode: "hardware",
      hertz: 1000,
      battery: null,
      dpi: { x: 800, y: 800 },
      lod: "Medium",
      angleSnap: false,
      brightness: 66,
      writable: true,
    });
    expect(new Set(m.sizes)).toEqual(new Set([128]));
    expect(m.sent).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("writes X then Y, lift-off and brightness, each read back", async () => {
    const m = new Bragi();
    expect(
      (await applyCorsair(hid(m), { kind: "dpi", x: 1200, y: 1000 }, 200)).dpi,
    ).toEqual({ x: 1200, y: 1000 });
    await applyCorsair(hid(m), { kind: "lod", value: "High" }, 200);
    await applyCorsair(hid(m), { kind: "brightness", value: 100 }, 200);
    await applyCorsair(hid(m), { kind: "angleSnap", value: true }, 200);
    expect(m.sent).toEqual([
      [0, 0x21, 1200],
      [0, 0x22, 1000],
      [0, 0x06, 4],
      [0, 0x02, 1000],
      [0, 0x07, 1],
    ]);
  });

  it("refuses out-of-range DPI and anything while iCUE holds software mode", async () => {
    const m = new Bragi();
    await expect(
      applyCorsair(hid(m), { kind: "dpi", x: 18050, y: 800 }, 200),
    ).rejects.toThrow("18,000");
    m.props[0x03] = 2;
    const s = await readCorsair(hid(m), 200);
    expect(s.writable).toBe(false);
    await expect(
      applyCorsair(hid(m), { kind: "angleSnap", value: true }, 200),
    ).rejects.toThrow("software mode");
    expect(m.sent).toEqual([]);
  });

  it("reads the IRONCLAW behind a receiver on its slot, read-only", async () => {
    const m = new Bragi(0x1bdc);
    const s = await readCorsair(hid(m), 200);
    expect(s).toMatchObject({
      name: "IRONCLAW RGB WIRELESS",
      receiver: true,
      battery: { percent: 87, state: "Discharging" },
      dpi: { x: 1600, y: 1600 },
      lod: null,
      writable: false,
    });
    await expect(
      applyCorsair(hid(m), { kind: "dpi", x: 800, y: 800 }, 200),
    ).rejects.toThrow("only reads");
    expect(m.sent).toEqual([]);
    m.props[0x36] = 0;
    await expect(readCorsair(hid(m), 200)).rejects.toThrow("no mouse");
  });
});
