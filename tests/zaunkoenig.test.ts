import { describe, expect, it } from "vitest";
import {
  applyZaunkoenig,
  decodeZk,
  encodeZk,
  isZaunkoenig,
  readZaunkoenig,
  zaunkoenigModelFor,
  type ZaunkoenigHid,
} from "@/services/hardware/zaunkoenig";

const M3K = zaunkoenigModelFor({ vendorId: 0x0483, productId: 0xa462 })!;
const M2K = zaunkoenigModelFor({ vendorId: 0x0483, productId: 0xa3cf })!;

/** An emulated Zaunkoenig; Chrome puts the report id first. */
class Zk {
  opened = false;
  vendorId = 0x0483;
  productName = "M3K";
  collections = [{ usagePage: 0xff00, usage: 1 }];
  firmware = "parawizard new v0.8.2";
  word = 0x220f;
  writes: number[][] = [];
  ignore = false;
  constructor(public productId = 0xa462) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(3);
    this.writes.push([...data]);
    if (!this.ignore) this.word = data[0] | (data[1] << 8);
  }
  async receiveFeatureReport(id: number) {
    const b =
      id === 2
        ? [2, ...[...this.firmware].map((c) => c.charCodeAt(0)), 0, 0]
        : [3, this.word & 255, this.word >> 8, 0, 0];
    return new DataView(Uint8Array.from(b).buffer);
  }
}
const hid = (m: Zk) => m as unknown as ZaunkoenigHid;

describe("Zaunkoenig", () => {
  it("is recognised only with its vendor collection", () => {
    expect(isZaunkoenig(new Zk())).toBe(true);
    expect(isZaunkoenig({ ...new Zk(), collections: [] })).toBe(false);
    expect(zaunkoenigModelFor({ vendorId: 0x0483, productId: 0x5740 })).toBe(
      null,
    );
  });

  it("decodes the documented M3K factory word", () => {
    expect(decodeZk(M3K, 0x220f)).toEqual({
      dpi: 800,
      rateCode: 0,
      highSpeed: true,
      lod: 2,
      angleSnap: false,
      rightHanded: true,
    });
    expect(encodeZk(M3K, decodeZk(M3K, 0x220f))).toBe(0x220f);
  });

  it("stores M2K lift-off in mm and DPI in steps of 100", () => {
    const c = decodeZk(M2K, (3 << 9) | 7);
    expect(c.lod).toBe(3);
    expect(c.dpi).toBe(800);
    expect(() => decodeZk(M2K, 1 << 9)).toThrow();
  });

  it("changes one setting and reads the word back", async () => {
    const m = new Zk();
    const s = await applyZaunkoenig(hid(m), { kind: "dpi", value: 1600 });
    expect(s.dpi).toBe(1600);
    expect(m.writes).toEqual([[0x1f, 0x22, 0, 0]]);
    const r = await applyZaunkoenig(hid(m), {
      kind: "rightHanded",
      value: false,
    });
    expect(r.rightHanded).toBe(false);
    expect(m.word & 0x8000).toBe(0x8000);
  });

  it("keeps the stored rate while Full-speed runs at 1000 Hz", async () => {
    const m = new Zk();
    const s = await applyZaunkoenig(hid(m), {
      kind: "highSpeed",
      value: false,
    });
    expect(s.hertz).toBe(1000);
    expect(s.rateCode).toBe(0);
    await expect(
      applyZaunkoenig(hid(m), { kind: "hertz", value: 4000 }),
    ).rejects.toThrow(/High-speed/);
    expect(m.writes).toHaveLength(1);
  });

  it("refuses unknown firmware and unkept values", async () => {
    const old = new Zk();
    old.firmware = "parawizard v0.5";
    await expect(readZaunkoenig(hid(old))).rejects.toThrow(/firmware/);
    const m = new Zk();
    m.ignore = true;
    await expect(
      applyZaunkoenig(hid(m), { kind: "lod", value: 3 }),
    ).rejects.toThrow(/confirm/);
    expect(m.opened).toBe(false);
  });
});
