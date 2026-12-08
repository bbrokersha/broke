import { describe, expect, it } from "vitest";
import {
  applyHidpp10Dpi,
  hidpp10Choices,
  hidpp10Interface,
  hidpp10ModelFor,
  hidpp10Raw,
  hidpp10Table,
  readHidpp10,
} from "@/services/hardware/logitechHidpp10";
import type { LogiHid } from "@/services/hardware/logitech";

/**
 * A HID++ 1.0 mouse as libratbag (f77322f, src/hidpp10.c) talks to it:
 * register 0x63 holds the current resolution (long, X and Y; short with one
 * byte on the G9), 0x64 the milliseconds between reports. Unknown registers
 * answer with the 0x8F error.
 */
class Mouse extends EventTarget {
  vendorId = 0x046d;
  opened = false;
  productName = "G500s Laser Gaming Mouse";
  collections = [
    {
      usagePage: 0xff00,
      usage: 1,
      outputReports: [{ reportId: 0x10 }, { reportId: 0x11 }],
    },
  ];
  raw = [16, 0]; // X, Y raw
  interval: number | null = 1;
  ignoreSet = false;
  sent: [number, number[]][] = [];
  constructor(
    public productId = 0xc24e,
    public index = 0xff,
  ) {
    super();
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  reply(id: number, bytes: number[]) {
    const d = new Uint8Array(id === 0x10 ? 6 : 19);
    d.set(bytes);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: id,
          data: new DataView(d.buffer),
        }),
      ),
    );
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(p.length).toBe(id === 0x10 ? 6 : 19);
    this.sent.push([id, [...p]]);
    const [idx, sub, reg, a, b, c, d] = p;
    expect(idx).toBe(this.index);
    if (reg === 0x63 && sub === 0x83)
      return this.reply(0x11, [
        idx,
        sub,
        reg,
        this.raw[0] & 0xff,
        this.raw[0] >> 8,
        this.raw[1] & 0xff,
        this.raw[1] >> 8,
      ]);
    if (reg === 0x63 && sub === 0x81)
      return this.reply(0x10, [idx, sub, reg, this.raw[0], 0]);
    if (reg === 0x63 && (sub === 0x82 || sub === 0x80)) {
      if (!this.ignoreSet)
        this.raw = sub === 0x82 ? [a | (b << 8), c | (d << 8)] : [a, a];
      return this.reply(id, [idx, sub, reg]);
    }
    if (reg === 0x64 && sub === 0x81 && this.interval)
      return this.reply(0x10, [idx, sub, reg, this.interval]);
    this.reply(0x10, [idx, 0x8f, sub, reg, 0x02]);
  }
}
const hid = (m: Mouse) => m as unknown as LogiHid;
const ids = (productId: number) => ({ vendorId: 0x046d, productId });

describe("Logitech HID++ 1.0", () => {
  it("knows the libratbag models and leaves HID++ 2.0 mice alone", () => {
    expect(hidpp10ModelFor(ids(0xc24e))?.name).toBe("Logitech G500s");
    expect(hidpp10ModelFor(ids(0xc531))?.index).toBe(1);
    expect(hidpp10ModelFor(ids(0xc539))).toBe(null);
    expect(hidpp10Interface(hid(new Mouse()))).toBe(true);
  });

  it("builds DPI tables as libratbag does", () => {
    const g9 = hidpp10ModelFor(ids(0xc048))!;
    expect(hidpp10Table(g9.dpi).slice(0, 2)).toEqual([
      [0x80, 200],
      [0x81, 400],
    ]);
    const g500 = hidpp10ModelFor(ids(0xc068))!;
    const table = hidpp10Table(g500.dpi);
    expect(table).toHaveLength(242);
    expect(table[0]).toEqual([1, 25]);
    expect(table[241]).toEqual([242, 5700]);
    expect(hidpp10Raw(g500, 800)).toBe(34); // 34 × 23.53 = 800.02
    const g500s = hidpp10ModelFor(ids(0xc24e))!;
    expect(hidpp10Choices(g500s)).toHaveLength(164);
    expect(hidpp10Raw(g500s, 8200)).toBe(164);
  });

  it("reads the current DPI and the polling rate without writing", async () => {
    const m = new Mouse();
    m.raw = [16, 16];
    expect(await readHidpp10(hid(m), 200)).toEqual({
      name: "Logitech G500s",
      dpi: 800,
      dpiY: null,
      hertz: 1000,
    });
    expect(m.sent.map(([id, p]) => [id, p[1], p[2]])).toEqual([
      [0x10, 0x83, 0x63],
      [0x10, 0x81, 0x64],
    ]);
    m.raw = [16, 32];
    m.interval = null;
    expect(await readHidpp10(hid(m), 200)).toMatchObject({
      dpi: 800,
      dpiY: 1600,
      hertz: null,
    });
  });

  it("sets X and Y on the long register and reads them back", async () => {
    const m = new Mouse();
    const s = await applyHidpp10Dpi(hid(m), 1600, 200, 0);
    const set = m.sent.find(([, p]) => p[1] === 0x82)!;
    expect(set[0]).toBe(0x11);
    expect(set[1].slice(0, 7)).toEqual([0xff, 0x82, 0x63, 32, 0, 32, 0]);
    expect(s).toMatchObject({ dpi: 1600, dpiY: null });
  });

  it("uses the short one-byte register on the G9 and index 1 behind the G700 receiver", async () => {
    const g9 = new Mouse(0xc048);
    g9.raw = [0x80, 0x80];
    const s = await applyHidpp10Dpi(hid(g9), 1000, 200, 0);
    expect(g9.sent.find(([, p]) => p[1] === 0x80)![1].slice(0, 4)).toEqual([
      0xff, 0x80, 0x63, 0x84,
    ]);
    expect(s.dpi).toBe(1000);
    const rx = new Mouse(0xc531, 1);
    rx.raw = [34, 34];
    expect((await readHidpp10(hid(rx), 200)).dpi).toBe(800);
  });

  it("refuses values outside the table and an unconfirmed change", async () => {
    const m = new Mouse();
    await expect(applyHidpp10Dpi(hid(m), 8250, 200, 0)).rejects.toThrow(
      "50–8200",
    );
    await expect(applyHidpp10Dpi(hid(m), 825, 200, 0)).rejects.toThrow(
      "offers",
    );
    expect(m.sent).toEqual([]);
    m.ignoreSet = true;
    await expect(applyHidpp10Dpi(hid(m), 1600, 200, 0)).rejects.toThrow(
      "did not confirm",
    );
  });

  it("reports a refused register and a silent mouse", async () => {
    const m = new Mouse();
    m.sendReport = async (id, p) => {
      m.sent.push([id, [...p]]);
      m.reply(0x10, [p[0], 0x8f, p[1], p[2], 0x02]);
    };
    await expect(readHidpp10(hid(m), 200)).rejects.toThrow("error 2");
    const quiet = new Mouse();
    quiet.sendReport = async () => {};
    await expect(readHidpp10(hid(quiet), 50)).rejects.toThrow("did not answer");
    expect(quiet.opened).toBe(false);
  });
});
