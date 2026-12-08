import { describe, expect, it } from "vitest";
import {
  applyMchoseA5,
  isMchoseA5,
  mchoseA5Interface,
  readMchoseA5,
  type MchoseA5Hid,
} from "@/services/hardware/mchoseA5";
import { isMchose } from "@/services/hardware/mchose";
import { isMchoseV2 } from "@/services/hardware/mchoseV2";
import { xviModelFor } from "@/services/hardware/xvi";

const FAST = { settle: 0, poll: 0 };

/**
 * A first-generation A5 Pro Max as OpenMouse describes it (7b3b657,
 * src/drivers/mchose/a5-gen1-hid.ts and its test): feature report on the
 * 0xFFFF collection, replies [0xA1, _, _, length, page, command, data…]
 * with the report id in front, and a reply that is late by `lag` reads.
 */
class Mouse implements MchoseA5Hid {
  vendorId = 0x2023;
  productName = "MCHOSE A5 Pro Max";
  opened = false;
  collections = [
    { usagePage: 0x0001, usage: 0x0002 },
    {
      usagePage: 0xffff,
      usage: 0x0001,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ];
  profile = 1;
  polling = 1;
  table: Record<number, number[]> = {
    1: [400, 800, 1600, 3200, 6400, 12000],
    2: [800, 1600],
    3: [1200],
  };
  active: Record<number, number> = { 1: 3, 2: 1, 3: 1 };
  debounce: Record<number, number> = { 1: 4, 2: 2, 3: 8 };
  lod = 1;
  toggles: Record<number, number> = { 0x04: 0, 0x09: 1, 0x0a: 0 };
  sleep = 900;
  sent: number[][] = [];
  /** Commands the firmware ignores (no reply ever). */
  silent = new Set<number>();
  /** Writes the firmware takes but does not keep. */
  ignore = new Set<number>();
  lag = 0;
  private reply = new Array(64).fill(0);
  private pending = 0;
  constructor(public productId = 0xf019) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(reportId: number, data: Uint8Array) {
    expect(reportId).toBe(0);
    expect(data.length).toBe(64);
    const r = [...data];
    // A repeat of the same request does not restart the firmware's delay.
    const last = this.sent[this.sent.length - 1];
    const repeat = !!last && last.every((b, i) => b === r[i]);
    this.sent.push(r);
    const [, , route, length, page, command] = r;
    expect(route).toBe(2);
    const d = r.slice(6);
    const key = (page << 8) | command;
    if (!repeat) this.pending = this.lag;
    if (this.silent.has(key)) {
      this.reply = new Array(64).fill(0);
      return;
    }
    const out = [0xa1, 0, 2, length, page, command];
    const p = this.profile;
    if (!this.ignore.has(key)) {
      if (key === 0x0005) this.profile = d[0];
      if (key === 0x0100) this.polling = d[0];
      if (key === 0x0102) this.active[d[0]] = d[1];
      if (key === 0x0101) {
        expect(length).toBe(2 + d[1] * 4);
        this.table[d[0]] = Array.from({ length: d[1] }, (_, i) => {
          expect(d[2 + i * 4]).toBe(d[4 + i * 4]);
          return (d[2 + i * 4] << 8) | d[3 + i * 4];
        });
      }
      if (key === 0x0108) this.lod = d[0];
      if ([0x0104, 0x0109, 0x010a].includes(key)) this.toggles[command] = d[0];
      if (key === 0x0008) this.debounce[d[0]] = d[1];
      if (key === 0x0007) this.sleep = (d[0] << 8) | d[1];
    }
    if (key === 0x0081) out.push(1, 0, 15, 0);
    if (key === 0x0083) out.push(0, 82);
    if (key === 0x0085) out.push(p);
    if (key === 0x0087) out.push(this.sleep >> 8, this.sleep & 255);
    if (key === 0x0088) out.push(d[0], this.debounce[d[0]]);
    if (key === 0x0180) out.push(this.polling);
    if (key === 0x0181) {
      const t = this.table[d[0]];
      out.push(d[0], t.length);
      for (const v of t) out.push(v >> 8, v & 255, v >> 8, v & 255);
    }
    if (key === 0x0182) out.push(d[0], this.active[d[0]]);
    if (key === 0x0188) out.push(this.lod);
    if ([0x0184, 0x0189, 0x018a].includes(key))
      out.push(this.toggles[command & 0x7f]);
    this.reply = [...out, ...new Array(64 - out.length).fill(0)];
  }
  async receiveFeatureReport(reportId: number) {
    const body =
      this.pending-- > 0 ? [0xa0, ...new Array(63).fill(0)] : this.reply;
    return new DataView(new Uint8Array([reportId, ...body]).buffer);
  }
  writes() {
    return this.sent.filter((r) => !(r[5] & 0x80)).map((r) => [r[4], r[5]]);
  }
}

describe("MCHOSE A5 Pro Max (first generation)", () => {
  it("claims only the cable and 1K receiver ids, and no other driver does", () => {
    for (const productId of [0xf019, 0xf013]) {
      const d = { vendorId: 0x2023, productId };
      expect(isMchoseA5(d)).toBe(true);
      expect(isMchose(d)).toBe(false);
      expect(isMchoseV2(d)).toBe(false);
      expect(xviModelFor(d)).toBeNull();
    }
    expect(isMchoseA5({ vendorId: 0x2023, productId: 0xf015 })).toBe(false);
    expect(isMchoseA5({ vendorId: 0x3837, productId: 0xf019 })).toBe(false);
    expect(mchoseA5Interface(new Mouse())).toBe(true);
    const plain = new Mouse();
    plain.collections = [plain.collections[0]];
    expect(mchoseA5Interface(plain)).toBe(false);
  });

  it("reads every setting without writing anything", async () => {
    const m = new Mouse();
    const s = await readMchoseA5(m, FAST);
    expect(s).toMatchObject({
      profile: 1,
      firmware: "01.00.15.00",
      battery: { percent: 82, charging: false },
      hertz: 1000,
      stages: [400, 800, 1600, 3200, 6400, 12000],
      active: 3,
      lod: 1,
      motionSync: true,
      angleSnap: false,
      ripple: false,
      debounce: 4,
      sleep: 900,
    });
    expect(s.model.rates).toEqual([125, 500, 1000]);
    expect(m.writes()).toEqual([]);
    expect(m.opened).toBe(false);
  });

  it("waits out late replies and asks once more after the fourth read", async () => {
    const m = new Mouse();
    m.lag = 5;
    const s = await readMchoseA5(m, FAST);
    expect(s.hertz).toBe(1000);
    const profileAsks = m.sent.filter((r) => r[4] === 0 && r[5] === 0x85);
    expect(profileAsks).toHaveLength(2);
  });

  it("keeps the source's per-profile and global framing", async () => {
    const m = new Mouse(0xf013);
    await applyMchoseA5(m, { kind: "hertz", value: 250 }, FAST);
    await applyMchoseA5(m, { kind: "lod", value: 2 }, FAST);
    await applyMchoseA5(m, { kind: "sleep", value: 300 }, FAST);
    await applyMchoseA5(m, { kind: "debounce", value: 6 }, FAST);
    await applyMchoseA5(m, { kind: "ripple", value: true }, FAST);
    const sentAs = (page: number, command: number) =>
      m.sent.find((r) => r[4] === page && r[5] === command)!.slice(3, 9);
    expect(sentAs(1, 0x00)).toEqual([1, 1, 0x00, 4, 0, 0]);
    expect(sentAs(1, 0x08)).toEqual([1, 1, 0x08, 2, 0, 0]);
    expect(sentAs(0, 0x07)).toEqual([2, 0, 0x07, 1, 0x2c, 0]);
    expect(sentAs(0, 0x08)).toEqual([2, 0, 0x08, 1, 6, 0]);
    expect(sentAs(1, 0x0a)).toEqual([1, 1, 0x0a, 1, 0, 0]);
    const s = await readMchoseA5(m, FAST);
    expect(s).toMatchObject({
      hertz: 250,
      lod: 2,
      sleep: 300,
      debounce: 6,
      ripple: true,
    });
  });

  it("changes a stage value, keeps the others and the stage in use", async () => {
    const m = new Mouse();
    const s = await applyMchoseA5(
      m,
      { kind: "dpi", stage: 2, value: 950 },
      FAST,
    );
    expect(s.stages).toEqual([400, 950, 1600, 3200, 6400, 12000]);
    expect(s.active).toBe(3);
    expect(m.writes()).toEqual([
      [1, 0x01],
      [1, 0x02],
    ]);
  });

  it("works on the profile in use and switches profiles", async () => {
    const m = new Mouse();
    let s = await applyMchoseA5(m, { kind: "profile", value: 2 }, FAST);
    expect(s).toMatchObject({ profile: 2, stages: [800, 1600], active: 1 });
    s = await applyMchoseA5(m, { kind: "active", value: 2 }, FAST);
    expect(s.active).toBe(2);
    expect(m.active[1]).toBe(3);
    s = await applyMchoseA5(m, { kind: "count", value: 4 }, FAST);
    expect(s.stages).toEqual([800, 1600, 1600, 1600]);
    s = await applyMchoseA5(m, { kind: "count", value: 1 }, FAST);
    expect(s).toMatchObject({ stages: [800], active: 1 });
    expect(m.table[1]).toHaveLength(6);
  });

  it("refuses what the mouse does not offer, before writing", async () => {
    const m = new Mouse();
    const refuse = (
      change: Parameters<typeof applyMchoseA5>[1],
      text: RegExp,
    ) => expect(applyMchoseA5(m, change, FAST)).rejects.toThrow(text);
    await refuse({ kind: "hertz", value: 250 }, /polling rate/);
    await refuse({ kind: "dpi", stage: 1, value: 26050 }, /50 to 26000/);
    await refuse({ kind: "dpi", stage: 1, value: 425 }, /steps of 50/);
    await refuse({ kind: "dpi", stage: 7, value: 800 }, /6 DPI stages/);
    await refuse({ kind: "profile", value: 4 }, /3 profiles/);
    await refuse({ kind: "count", value: 0 }, /1 to 6/);
    await refuse({ kind: "lod", value: 3 }, /low or high/);
    await refuse({ kind: "debounce", value: 16 }, /0 to 15/);
    await refuse({ kind: "sleep", value: 0 }, /listed sleep/);
    expect(m.writes()).toEqual([]);
  });

  it("reports a write the mouse did not keep", async () => {
    const m = new Mouse();
    m.ignore.add(0x0109);
    await expect(
      applyMchoseA5(m, { kind: "motionSync", value: false }, FAST),
    ).rejects.toThrow("The mouse did not confirm the new value.");
  });

  it("leaves out settings the firmware does not answer", async () => {
    const m = new Mouse();
    m.silent.add(0x0184);
    m.silent.add(0x0087);
    const s = await readMchoseA5(m, FAST);
    expect(s.angleSnap).toBeNull();
    expect(s.sleep).toBeNull();
    await expect(
      applyMchoseA5(m, { kind: "angleSnap", value: true }, FAST),
    ).rejects.toThrow("does not report this setting");
    expect(m.writes()).toEqual([]);
  });

  it("stops on values it does not recognise", async () => {
    const m = new Mouse();
    m.profile = 5;
    await expect(readMchoseA5(m, FAST)).rejects.toThrow("does not recognise");
    const n = new Mouse();
    n.table[1] = [400, 30000];
    await expect(readMchoseA5(n, FAST)).rejects.toThrow("does not recognise");
  });

  it("says so when the mouse stays silent", async () => {
    const m = new Mouse();
    m.silent.add(0x0085);
    await expect(readMchoseA5(m, FAST)).rejects.toThrow("did not answer");
    expect(m.opened).toBe(false);
  });
});
