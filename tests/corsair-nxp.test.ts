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
  collections: {
    usagePage: number;
    usage: number;
    outputReports?: { reportId: number }[];
    featureReports?: { reportId: number }[];
  }[] = [
    {
      usagePage: 0xffc2,
      usage: 4,
      outputReports: [{ reportId: 0 }],
      featureReports: [{ reportId: 0 }],
    },
  ];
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
/**
 * A NIGHTSWORD RGB (or wired IRONCLAW RGB) as OpenMouse recorded it
 * (9ad3834, captures/corsair-nightsword, corsair-ironclaw-rgb): only feature
 * reports answer, the stored profile (byte 3 = 1) reads as zeros, GET carries
 * DPI big-endian and SET little-endian, a stage write to a slot whose mask bit
 * is off is ignored, and on the IRONCLAW d4/d5 never keep a value.
 */
class LiveMouse extends EventTarget {
  vendorId = 0x1b1c;
  opened = false;
  collections = [
    { usagePage: 0xffc2, usage: 4, featureReports: [{ reportId: 0 }] },
  ];
  mask = 0x0f;
  stage = 2;
  lift = 5;
  snap = 0;
  stages = [400, 800, 2400, 5700, 0, 0].map((dpi, i) => ({
    dpi,
    y: dpi,
    color: i === 0 ? [0xff, 0xff, 0] : i < 4 ? [0, 0xbf, 0xff] : [0, 0, 0],
  }));
  /** Hand back the previous buffer once, as seen in the wild. */
  staleOnce = false;
  /** Product id the firmware reply names, when it differs from the device. */
  reportedId: number | null = null;
  sets: number[][] = [];
  inputs = 0;
  private last = new Array(64).fill(0);
  constructor(
    public productId = 0x1b5c,
    public slots = 6,
  ) {
    super();
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport() {
    // Accepted, but this firmware never answers on inputreport.
    this.inputs++;
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    expect(p.length).toBe(64);
    const q = [...p];
    const d = new Array(64).fill(0);
    if (q[0] === 0x07) {
      this.sets.push(q.slice(0, 12));
      const sub = q[2];
      if (q[3] !== 0) return;
      if (sub >= 0xd0 && sub < 0xd6) {
        const i = sub & 0x0f;
        if (!(this.mask & (1 << i))) return;
        this.stages[i] =
          i < this.slots
            ? {
                dpi: q[5] | (q[6] << 8),
                y: q[7] | (q[8] << 8),
                color: q.slice(9, 12),
              }
            : { dpi: 0, y: 0, color: q.slice(9, 12) };
      }
      if (sub === 0x05) this.mask = q[4];
      if (sub === 0x02) this.stage = q[4];
      if (sub === 0x03) this.lift = q[4];
      if (sub === 0x04) this.snap = q[4];
      return; // No reply to a SET: the buffer keeps the last GET.
    }
    if (q[0] === 0x0e && q[1] === 0x01) {
      d.splice(0, 17, 0x0e, 1, 0, 0, 1, 1, 0, 1, 0x41, 0x03, 0x08, 0x03);
      const pid = this.reportedId ?? this.productId;
      d.splice(12, 5, 0x1c, 0x1b, pid & 0xff, pid >> 8, 1);
    } else if (q[0] === 0x0e && q[1] === 0x13) {
      d.splice(0, 4, ...q.slice(0, 4));
      const sub = q[2];
      if (q[3] === 0) {
        const be = (v: number) => [v >> 8, v & 0xff];
        if (sub >= 0xd0 && sub < 0xd6) {
          const s = this.stages[sub & 0x0f];
          d.splice(5, 7, ...be(s.dpi), ...be(s.y), ...s.color);
        } else if (sub === 0x02) {
          const s = this.stages[this.stage];
          d.splice(4, 5, this.stage, ...be(s.dpi), ...be(s.y));
        } else
          d[4] =
            sub === 0x05
              ? this.mask
              : sub === 0x03
                ? this.lift
                : sub === 0x04
                  ? this.snap
                  : 0;
      }
    }
    if (this.staleOnce) {
      this.staleOnce = false;
      return;
    }
    this.last = d;
  }
  async receiveFeatureReport() {
    return new DataView(new Uint8Array(this.last).buffer);
  }
}
const hid = (m: Mouse | LiveMouse) => m as unknown as NxpHid;

describe("Corsair NXP mice", () => {
  it("claims only the listed NXP mice on the FFC2 interface", () => {
    expect(nxpModelFor({ vendorId: 0x1b1c, productId: 0x1b12 })?.max).toBe(
      8200,
    );
    expect(nxpModelFor({ vendorId: 0x1b1c, productId: 0x1b5c })).toMatchObject({
      live: true,
      slots: 6,
      max: 18000,
    });
    expect(nxpModelFor({ vendorId: 0x1b1c, productId: 0x1b5d })).toMatchObject({
      live: true,
      slots: 4,
    });
    // Bragi IRONCLAW WIRELESS; NXP models without a checked path, the Glaive
    // RGB PRO included (same firmware generation as the NIGHTSWORD).
    for (const productId of [0x1b4c, 0x1b34, 0x1b3e, 0x1b8b, 0x1b5a, 0x1b74])
      expect(nxpModelFor({ vendorId: 0x1b1c, productId })).toBeNull();
    expect(nxpModelFor({ vendorId: 0x046d, productId: 0x1b12 })).toBeNull();
    const m = new Mouse();
    expect(nxpInterface(hid(m))).toBe(true);
    // The mouse interface's FFC2 collection (usage 3, input only) never answers.
    m.collections = [{ usagePage: 0xffc2, usage: 3 }];
    expect(nxpInterface(hid(m))).toBe(false);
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
    ).rejects.toThrow("does not report itself as this Corsair mouse");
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
      [{ kind: "enabled", stage: 1, on: false }, "another stage the current"],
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

describe("Corsair NXP mice with live settings (NIGHTSWORD, IRONCLAW)", () => {
  it("reads live settings big-endian through feature reports only", async () => {
    const m = new LiveMouse();
    const s = await readCorsairNxp(hid(m));
    expect(m.inputs).toBe(0);
    expect(s).toMatchObject({
      name: "Corsair NIGHTSWORD RGB",
      live: true,
      firmware: "3.41",
      enabled: 0x0f,
      current: 2,
      lift: 5,
      snap: false,
    });
    expect(s.stages.map((x) => x.dpi)).toEqual([400, 800, 2400, 5700, 0, 0]);
    expect(s.stages[0].color).toEqual([0xff, 0xff, 0]);
    expect(m.sets).toEqual([]);
  });

  it("writes DPI little-endian with the colour, on the live settings", async () => {
    const m = new LiveMouse();
    const s = await applyCorsairNxp(hid(m), {
      kind: "dpi",
      stage: 2,
      value: 1600,
    });
    expect(m.sets).toEqual([
      [0x07, 0x13, 0xd2, 0, 0, 0x40, 0x06, 0x40, 0x06, 0, 0xbf, 0xff],
    ]);
    expect(s.stages[2]).toEqual({ dpi: 1600, y: 1600, color: [0, 0xbf, 0xff] });
  });

  it("refuses DPI for a stage that is off, which the mouse would ignore", async () => {
    const m = new LiveMouse();
    await expect(
      applyCorsairNxp(hid(m), { kind: "dpi", stage: 4, value: 1600 }),
    ).rejects.toThrow("Turn it on first");
    expect(m.sets).toEqual([]);
  });

  it("switches the current stage, lift and snapping with byte 3 = 0", async () => {
    const m = new LiveMouse();
    expect(
      (await applyCorsairNxp(hid(m), { kind: "current", value: 1 })).current,
    ).toBe(1);
    expect(
      (await applyCorsairNxp(hid(m), { kind: "lift", value: 3 })).lift,
    ).toBe(3);
    m.staleOnce = true;
    expect(
      (await applyCorsairNxp(hid(m), { kind: "snap", on: true })).snap,
    ).toBe(true);
    expect(m.sets.map((x) => x.slice(0, 5))).toEqual([
      [0x07, 0x13, 0x02, 0, 1],
      [0x07, 0x13, 0x03, 0, 3],
      [0x07, 0x13, 0x04, 0, 1],
    ]);
  });

  it("keeps the IRONCLAW to four slots and shows an unset lift", async () => {
    const m = new LiveMouse(0x1b5d, 4);
    m.lift = 0;
    m.mask = 0x03;
    m.stage = 1;
    const s = await readCorsairNxp(hid(m));
    expect(s.name).toBe("Corsair IRONCLAW RGB");
    expect(s.stages).toHaveLength(4);
    expect(s.lift).toBeNull();
    await expect(
      applyCorsairNxp(hid(m), { kind: "enabled", stage: 4, on: true }),
    ).rejects.toThrow("Choose one of the listed stages");
  });

  it("writes nothing when the firmware names another product", async () => {
    const m = new LiveMouse();
    m.reportedId = 0x1b5d;
    await expect(
      applyCorsairNxp(hid(m), { kind: "lift", value: 3 }),
    ).rejects.toThrow("does not report itself as this Corsair mouse");
    expect(m.sets).toEqual([]);
  });
});
