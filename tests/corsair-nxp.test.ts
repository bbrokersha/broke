import { describe, expect, it } from "vitest";
import {
  applyCorsairNxp,
  nxpInterface,
  nxpModelFor,
  readCorsairNxp,
} from "@/services/hardware/corsairNxp";
import type { NxpHid } from "@/services/hardware/corsairNxp";

/**
 * An NXP Corsair mouse as ckb-next (e22eaf2, dpi.c) and OpenRGB describe it:
 * 64-byte frames without a report id, [0x0E get | 0x07 set, 0x13, sub, 1, …].
 * A get is answered with its first four bytes and the value; the firmware
 * query (0x0E 0x01) carries the device type at byte 0x14 (0xC1 = mouse).
 */
class Mouse extends EventTarget {
  vendorId = 0x1b1c;
  productId = 0x1b12;
  productName = "M65 RGB Gaming Mouse";
  opened = false;
  collections = [{ usagePage: 0xffc2, usage: 2 }];
  type = 0xc1;
  mask = 0b000111;
  stage = 1;
  lift = 2;
  snap = 0;
  stages = [400, 800, 1600, 3200, 6400, 8200].map((dpi, i) => ({
    dpi,
    y: dpi,
    color: [i * 10, 0x80, 0xff - i],
  }));
  /** Answer through feature reports only (OpenRGB's fallback). */
  featureOnly = false;
  ignoreSet = false;
  sets: number[][] = [];
  private pending: number[] | null = null;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private answer(q: number[]): number[] | null {
    const d = new Array(64).fill(0);
    if (q[0] === 0x0e && q[1] === 0x01) {
      d[0] = 0x0e;
      d[1] = 0x01;
      d[0x14] = this.type;
      return d;
    }
    if (q[0] === 0x0e && q[1] === 0x13 && q[3] === 1) {
      d.splice(0, 4, ...q.slice(0, 4));
      const sub = q[2];
      if (sub >= 0xd0 && sub < 0xd6) {
        const s = this.stages[sub & 0x0f];
        d.splice(
          5,
          7,
          s.dpi & 0xff,
          s.dpi >> 8,
          s.y & 0xff,
          s.y >> 8,
          ...s.color,
        );
      } else
        d[4] =
          sub === 0x05
            ? this.mask
            : sub === 0x02
              ? this.stage
              : sub === 0x03
                ? this.lift
                : sub === 0x04
                  ? this.snap
                  : 0;
      return d;
    }
    if (q[0] === 0x07 && q[1] === 0x13) {
      this.sets.push(q.slice(0, 12));
      if (this.ignoreSet) return null;
      const sub = q[2];
      if (sub >= 0xd0 && sub < 0xd6)
        this.stages[sub & 0x0f] = {
          dpi: q[5] | (q[6] << 8),
          y: q[7] | (q[8] << 8),
          color: q.slice(9, 12),
        };
      if (sub === 0x05) this.mask = q[4];
      if (sub === 0x02) this.stage = q[4];
      if (sub === 0x03) this.lift = q[4];
      if (sub === 0x04) this.snap = q[4];
    }
    return null;
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    expect(p.length).toBe(64);
    const d = this.answer([...p]);
    if (!d || this.featureOnly) return;
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: new DataView(new Uint8Array(d).buffer),
        }),
      ),
    );
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    this.pending = this.answer([...p]);
  }
  async receiveFeatureReport() {
    // hidapi on some systems hands back the report id byte first.
    const d = [0, ...(this.pending ?? new Array(64).fill(0))];
    return new DataView(new Uint8Array(d).buffer);
  }
}
const hid = (m: Mouse) => m as unknown as NxpHid;

describe("Corsair NXP mice", () => {
  it("claims only the listed NXP mice on the FFC2 interface", () => {
    expect(nxpModelFor({ vendorId: 0x1b1c, productId: 0x1b12 })?.max).toBe(
      8200,
    );
    expect(nxpModelFor({ vendorId: 0x1b1c, productId: 0x1b74 })?.max).toBe(
      16000,
    );
    // Bragi Ironclaw, and NXP models whose stored profile ckb-next never loads.
    for (const productId of [0x1b4c, 0x1b34, 0x1b3e, 0x1b8b, 0x1b5a, 0x1b5d])
      expect(nxpModelFor({ vendorId: 0x1b1c, productId })).toBeNull();
    expect(nxpModelFor({ vendorId: 0x046d, productId: 0x1b12 })).toBeNull();
    const m = new Mouse();
    expect(nxpInterface(hid(m))).toBe(true);
    m.collections = [{ usagePage: 1, usage: 2 }];
    expect(nxpInterface(hid(m))).toBe(false);
  });

  it("reads the hardware profile and closes the device", async () => {
    const m = new Mouse();
    const s = await readCorsairNxp(hid(m));
    expect(s.name).toBe("Corsair M65 RGB");
    expect(s.stages.map((x) => x.dpi)).toEqual([
      400, 800, 1600, 3200, 6400, 8200,
    ]);
    expect(s.stages[2].color).toEqual([20, 0x80, 0xfd]);
    expect(s).toMatchObject({
      enabled: 0b111,
      current: 1,
      lift: 2,
      snap: false,
    });
    expect(m.opened).toBe(false);
    expect(m.sets).toEqual([]);
  });

  it("writes nothing to a device that is not a Corsair mouse", async () => {
    const m = new Mouse();
    m.type = 0xc0;
    await expect(
      applyCorsairNxp(hid(m), { kind: "lift", value: 3 }),
    ).rejects.toThrow("does not report itself as a Corsair mouse");
    expect(m.sets).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("writes a stage's DPI and keeps its indicator colour", async () => {
    const m = new Mouse();
    const s = await applyCorsairNxp(hid(m), {
      kind: "dpi",
      stage: 2,
      value: 1850,
    });
    expect(m.sets).toEqual([
      [
        0x07,
        0x13,
        0xd2,
        1,
        0,
        1850 & 0xff,
        1850 >> 8,
        1850 & 0xff,
        1850 >> 8,
        20,
        0x80,
        0xfd,
      ],
    ]);
    expect(s.stages[2]).toEqual({
      dpi: 1850,
      y: 1850,
      color: [20, 0x80, 0xfd],
    });
  });

  it("refuses DPI outside the model's range or step", async () => {
    const m = new Mouse();
    for (const value of [50, 8250, 1825])
      await expect(
        applyCorsairNxp(hid(m), { kind: "dpi", stage: 1, value }),
      ).rejects.toThrow("100–8200 DPI in steps of 50");
    expect(m.sets).toEqual([]);
  });

  it("keeps the stage rules", async () => {
    const m = new Mouse();
    const bad = [
      [{ kind: "enabled", stage: 0, on: false }, "sniper stage is always on"],
      [{ kind: "enabled", stage: 1, on: false }, "another stage the starting"],
      [{ kind: "current", value: 0 }, "not the sniper stage"],
      [{ kind: "current", value: 4 }, "That stage is off"],
      [{ kind: "lift", value: 6 }, "Lift height is 1–5"],
    ] as const;
    for (const [change, message] of bad)
      await expect(applyCorsairNxp(hid(m), change)).rejects.toThrow(message);
    m.mask = 0b000010;
    m.stage = 1;
    await expect(
      applyCorsairNxp(hid(m), { kind: "enabled", stage: 1, on: false }),
    ).rejects.toThrow("Keep at least one stage on");
    expect(m.sets).toEqual([]);

    let s = await applyCorsairNxp(hid(m), {
      kind: "enabled",
      stage: 4,
      on: true,
    });
    expect(s.enabled).toBe(0b010010);
    s = await applyCorsairNxp(hid(m), { kind: "current", value: 4 });
    expect(s.current).toBe(4);
    expect(m.sets).toEqual([
      [0x07, 0x13, 0x05, 1, 0b010010, 0, 0, 0, 0, 0, 0, 0],
      [0x07, 0x13, 0x02, 1, 4, 0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it("sets lift height and angle snapping", async () => {
    const m = new Mouse();
    expect(
      (await applyCorsairNxp(hid(m), { kind: "lift", value: 5 })).lift,
    ).toBe(5);
    expect(
      (await applyCorsairNxp(hid(m), { kind: "snap", on: true })).snap,
    ).toBe(true);
    expect(m.sets[1].slice(0, 6)).toEqual([0x07, 0x13, 0x04, 1, 1, 0x05]);
  });

  it("falls back to feature reports when no input report answers", async () => {
    const m = new Mouse();
    m.featureOnly = true;
    const s = await applyCorsairNxp(hid(m), { kind: "lift", value: 4 }, 30);
    expect(s.lift).toBe(4);
    expect(m.lift).toBe(4);
  });

  it("reports a write the mouse did not keep", async () => {
    const m = new Mouse();
    m.ignoreSet = true;
    await expect(
      applyCorsairNxp(hid(m), { kind: "lift", value: 4 }),
    ).rejects.toThrow("The mouse did not confirm the new value.");
    expect(m.opened).toBe(false);
  });
});
