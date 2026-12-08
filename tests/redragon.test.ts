import { describe, expect, it } from "vitest";
import {
  applyRedragon,
  isRedragon,
  readRedragon,
  type RedragonHid,
} from "@/services/hardware/redragon";

/**
 * A Holtek Redragon mouse with the memory map OpenMouse (7b3b657,
 * src/redragon/holtek.ts) documents: reads F2, writes F3 inside F5 00/01.
 */
class Holtek {
  vendorId = 0x04d9;
  opened = false;
  productName = "Redragon";
  collections = [
    {
      usagePage: 0xffa0,
      usage: 0x01,
      featureReports: [{ reportId: 2, items: [] }],
    },
  ];
  mem = new Uint8Array(0x500);
  session = false;
  frames: number[][] = [];
  writes: number[][] = [];
  ignore = false;
  private answer: number[] = [];
  constructor(
    public productId = 0xfc61,
    private base = 0x32,
  ) {
    this.mem.set([1, 0], 0x2c); // profile 2
    this.mem[0x102] = 1; // its active stage 2
    // M612 codes 14+position: 500, 1000, 2000, 3000, 4000.
    [0x0e, 0x1b, 0x35, 0x4f, 0x6a].forEach((v, i) =>
      this.mem.set([1, v, i === 4 ? 1 : 0, v, i === 4 ? 1 : 0], 0x104 + 6 * i),
    );
    this.mem.set([2, 0, 2, 0, 2, 0, 2, 0, 2, 0], 0x32); // 500 Hz in every profile
    this.mem.set([1, 0], 0x2a); // lift-off medium
  }
  async open() {
    this.opened = true;
  }
  async close() {
    expect(this.session).toBe(false);
    this.opened = false;
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(2);
    expect(p).toHaveLength(15);
    const b = [...p];
    this.frames.push(b.slice(0, 4));
    const [cmd, lo, hi, len] = b;
    const at = lo | (hi << 8);
    if (cmd === 0xf2)
      this.answer = [
        0x08,
        lo,
        this.base + hi,
        len,
        0,
        0xfa,
        0xfa,
        ...this.mem.slice(at, at + len),
      ];
    else if (cmd === 0xf5) this.session = b[1] === 0;
    else if (cmd === 0xf3) {
      // Only the profile byte may be written outside a session.
      if (at !== 0x2c) expect(this.session).toBe(true);
      this.writes.push([at, ...b.slice(7, 7 + len)]);
      if (!this.ignore) this.mem.set(b.slice(7, 7 + len), at);
    } else expect(cmd).toBe(0xf1);
  }
  async receiveFeatureReport() {
    const d = new Uint8Array(15);
    d.set(this.answer);
    return new DataView(d.buffer);
  }
}
const hid = (m: Holtek) => m as unknown as RedragonHid;

describe("Redragon Holtek mice", () => {
  it("knows the three catalogued mice only", () => {
    expect(isRedragon({ vendorId: 0x04d9, productId: 0xfc61 })).toBe(true);
    expect(isRedragon({ vendorId: 0x04d9, productId: 0xfc5e })).toBe(true);
    expect(isRedragon({ vendorId: 0x04d9, productId: 0xa09f })).toBe(false);
  });

  it("reads the active profile's stages, polling and lift-off", async () => {
    const s = await readRedragon(hid(new Holtek()), 0);
    expect(s).toMatchObject({
      profile: 2,
      active: 2,
      stages: [500, 1000, 2000, 3000, 8000],
      hertz: 500,
      lod: null,
    });
    const m724 = new Holtek(0xfc7a);
    m724.mem.set([1, 4, 0, 4, 0], 0x104); // 200 DPI
    expect((await readRedragon(hid(m724), 0)).lod).toBe(1);
  });

  it("snaps DPI to the vendor slider and keeps the enabled byte", async () => {
    const m = new Holtek();
    m.mem[0x104 + 6 * 2] = 0; // stage 3 disabled
    const s = await applyRedragon(
      hid(m),
      { kind: "dpi", stage: 3, value: 4105 },
      0,
    );
    expect(s.stages[2]).toBe(4100);
    // Position 93 is the first of range 1: 93 - 39 = 0x36.
    expect(m.writes).toEqual([[0x104 + 12, 0, 0x36, 1, 0x36, 1]]);
    expect(m.frames.filter((f) => f[0] === 0xf1).map((f) => f[2])).toEqual([
      4, 1, 2, 8, 16,
    ]);
  });

  it("uses the M724 table and its doubled range above 6200", async () => {
    const m = new Holtek(0xfc7a);
    const s = await applyRedragon(
      hid(m),
      { kind: "dpi", stage: 1, value: 6400 },
      0,
    );
    expect(s.stages[0]).toBe(6400);
    expect(m.writes[0]).toEqual([0x104, 1, 72, 1, 72, 1]);
    expect(
      (await applyRedragon(hid(m), { kind: "lod", value: 2 }, 0)).lod,
    ).toBe(2);
  });

  it("switches profile outside a session, then commits", async () => {
    const m = new Holtek();
    const s = await applyRedragon(hid(m), { kind: "profile", value: 4 }, 0);
    expect(s.profile).toBe(4);
    expect(m.writes).toEqual([[0x2c, 3, 0]]);
    const tail = m.frames.slice(m.frames.findIndex((f) => f[0] === 0xf3));
    expect(tail.slice(1, 7).map((f) => f[2])).toEqual([1, 4, 1, 2, 8, 16]);
  });

  it("writes polling and active stage for the active profile", async () => {
    const m = new Holtek();
    await applyRedragon(hid(m), { kind: "hertz", value: 1000 }, 0);
    await applyRedragon(hid(m), { kind: "active", value: 5 }, 0);
    expect(m.writes).toEqual([
      [0x34, 1, 0],
      [0x102, 4],
    ]);
  });

  it("answers from another firmware family are refused", async () => {
    // An M901 answers with base 0x60; a mouse claiming FC5E with 0x32 is not one.
    await expect(
      readRedragon(hid(new Holtek(0xfc5e, 0x32)), 0),
    ).rejects.toThrow("does not recognise");
    expect((await readRedragon(hid(new Holtek(0xfc5e, 0x60)), 0)).profile).toBe(
      2,
    );
  });

  it("refuses bad values, an ignored write and a busy mouse, and closes the session", async () => {
    const m = new Holtek();
    await expect(
      applyRedragon(hid(m), { kind: "lod", value: 1 }, 0),
    ).rejects.toThrow("no lift-off");
    await expect(
      applyRedragon(hid(m), { kind: "dpi", stage: 1, value: 9000 }, 0),
    ).rejects.toThrow("500 to 8000");
    await expect(
      applyRedragon(hid(m), { kind: "hertz", value: 2000 }, 0),
    ).rejects.toThrow("1000 Hz");
    expect(m.writes).toEqual([]);
    m.ignore = true;
    await expect(
      applyRedragon(hid(m), { kind: "hertz", value: 125 }, 0),
    ).rejects.toThrow("did not confirm");
    expect(m.session).toBe(false);
    m.opened = true;
    await expect(readRedragon(hid(m), 0)).rejects.toThrow("busy");
  });
});
