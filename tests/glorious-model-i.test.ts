import { describe, expect, it } from "vitest";
import {
  applyGlorious,
  isGloriousModelI,
  readGlorious,
  type GloriousHid,
} from "@/services/hardware/gloriousModelI";

/**
 * A Model I with the stored-profile layout OpenMouse read from a physical
 * unit: answers carry 0xA0 first and status 1; a profile read answers 1041
 * bytes; the combined write (A0 0D 1F) lands in the profile.
 */
class ModelI {
  vendorId = 0x22d4;
  productId = 0x1503;
  productName = "Model I";
  opened = false;
  collections = [{ usagePage: 0xff01, usage: 0x02 }];
  active = 1;
  profiles = [1, 2, 3].map((n) => {
    const p = new Uint8Array(1041);
    p.set([0xa0, 1]);
    p.set([n, 1, 10, 0, 0, 3, 2], 16);
    [400, 800, 1600].forEach((d, i) =>
      p.set([d & 255, d >> 8, d & 255, d >> 8], 23 + i * 4),
    );
    p.set([255, 0, 0, 0, 255, 0, 0, 0, 255], 48);
    p.set([0x11, 0x22], 81); // buttons, never touched
    return p;
  });
  writes: Uint8Array[] = [];
  /** Answer profile reads with an empty block until the next write. */
  stallNext = 0;
  stalled = false;
  private answer = new Map<number, Uint8Array>();
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    const f = Uint8Array.from([id, ...data]);
    const ack = (len: number, extra: number[] = []) => {
      const r = new Uint8Array(len);
      r.set([0xa0, 1]);
      r.set(extra, 16);
      return r;
    };
    if (id === 0xa1 && f[1] === 0x0b && f[2] === 0x03)
      this.answer.set(0xa1, ack(64, [this.active]));
    else if (id === 0xa1 && f[1] === 0x0b && f[2] === 0x04) {
      this.active = f[5];
      this.answer.set(0xa1, ack(64));
    } else if (id === 0xa1 && f[1] === 0x0b && f[2] === 0x07) {
      const p = this.profiles[this.active - 1].slice();
      if (this.stalled) p.fill(0, 17, 81);
      this.answer.set(0xa0, p);
    } else if (id === 0xa0 && f[1] === 0x0d && f[2] === 0x1f) {
      this.writes.push(f);
      this.stalled = this.stallNext-- > 0;
      const p = this.profiles[f[5] - 1];
      p.set(f.subarray(16, 46), 17);
      for (let i = 0; i < 6; i++)
        p.set(f.subarray(50 + i * 5, 53 + i * 5), 48 + i * 3);
      p[69] = f[17];
      this.answer.set(0xa0, ack(1041));
    } else throw new Error("unexpected frame");
  }
  async receiveFeatureReport(id: number) {
    return new DataView(this.answer.get(id)!.slice().buffer);
  }
}
const hid = (m: ModelI) => m as unknown as GloriousHid;

describe("Glorious Model I", () => {
  it("is matched by its own ids only", () => {
    expect(isGloriousModelI({ vendorId: 0x22d4, productId: 0x1503 })).toBe(
      true,
    );
    expect(isGloriousModelI({ vendorId: 0x258a, productId: 0x1503 })).toBe(
      false,
    );
  });

  it("reads the active profile without writing", async () => {
    const m = new ModelI();
    expect(await readGlorious(hid(m), 0)).toEqual({
      profile: 1,
      hertz: 1000,
      debounce: 10,
      lod: 1,
      stages: [
        { x: 400, y: 400 },
        { x: 800, y: 800 },
        { x: 1600, y: 1600 },
      ],
      active: 2,
    });
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("writes the whole table with one change and keeps colours and buttons", async () => {
    const m = new ModelI();
    const s = await applyGlorious(
      hid(m),
      { kind: "dpi", stage: 3, value: 3200 },
      0,
    );
    expect(s.stages[2]).toEqual({ x: 3200, y: 3200 });
    expect(m.writes).toHaveLength(1);
    const f = m.writes[0];
    expect([...f.subarray(0, 6)]).toEqual([0xa0, 0x0d, 0x1f, 0, 0, 1]);
    expect([...f.subarray(16, 23)]).toEqual([1, 10, 0, 0, 3, 2, 0x90]);
    expect([...f.subarray(50, 55)]).toEqual([255, 0, 0, 1, 1]);
    expect([...m.profiles[0].subarray(81, 83)]).toEqual([0x11, 0x22]);
    await applyGlorious(hid(m), { kind: "hertz", value: 500 }, 0);
    await applyGlorious(hid(m), { kind: "lod", value: 2 }, 0);
    expect((await readGlorious(hid(m), 0)).hertz).toBe(500);
    expect(m.profiles[0][20]).toBe(1);
  });

  it("sends a write again when the mouse answers with an empty block", async () => {
    const m = new ModelI();
    m.stallNext = 1;
    const s = await applyGlorious(hid(m), { kind: "debounce", value: 4 }, 0);
    expect(s.debounce).toBe(4);
    expect(m.writes).toHaveLength(2);
    m.stallNext = 5;
    await expect(
      applyGlorious(hid(m), { kind: "debounce", value: 6 }, 0),
    ).rejects.toThrow("sent 3 times");
    expect(m.writes).toHaveLength(5);
  });

  it("refuses values it cannot store, before writing", async () => {
    const m = new ModelI();
    for (const change of [
      { kind: "dpi", stage: 1, value: 125 },
      { kind: "dpi", stage: 5, value: 800 },
      { kind: "hertz", value: 2000 },
      { kind: "debounce", value: 3 },
      { kind: "lod", value: 3 },
    ] as const)
      await expect(applyGlorious(hid(m), change, 0)).rejects.toThrow();
    m.profiles[0][22] = 0;
    await expect(
      applyGlorious(hid(m), { kind: "hertz", value: 500 }, 0),
    ).rejects.toThrow("active DPI stage");
    expect(m.writes).toEqual([]);
  });

  it("switches the profile and reads the new one", async () => {
    const m = new ModelI();
    const s = await applyGlorious(hid(m), { kind: "profile", value: 3 }, 0);
    expect(s.profile).toBe(3);
    expect(m.active).toBe(3);
  });
});
