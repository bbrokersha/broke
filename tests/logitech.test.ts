import { expect, it } from "vitest";
import {
  applyLogi,
  parseDpiList,
  readLogi,
  type LogiHid,
} from "@/services/hardware/logitech";

it("expands DPI lists with step markers (0xE000 | step) as Solaar does", () => {
  // 200, then every 50 up to 4000, then 8000 — terminated by 0x0000.
  const bytes = [0x00, 0xc8, 0xe0, 0x32, 0x0f, 0xa0, 0x1f, 0x40, 0, 0];
  const list = parseDpiList(bytes);
  expect(list[0]).toBe(200);
  expect(list[1]).toBe(250);
  expect(list.at(-2)).toBe(4000);
  expect(list.at(-1)).toBe(8000);
  expect(list).toHaveLength((4000 - 200) / 50 + 2);
  expect(() => parseDpiList([0xe0, 0x32, 0x0f, 0xa0])).toThrow();
});

const FEATURES = [
  0x0000, 0x0005, 0x1004, 0x2111, 0x2121, 0x2201, 0x8061, 0x8100,
];
/** A HID++ 2.0 mouse behind a Lightspeed receiver, in slot 2. */
class Receiver extends EventTarget {
  vendorId = 0x046d;
  productId = 0xc539;
  productName = "USB Receiver";
  opened = false;
  collections = [
    {
      usagePage: 0xff00,
      usage: 2,
      outputReports: [
        { reportId: 0x11, items: [{ reportSize: 8, reportCount: 19 }] },
      ],
    },
  ];
  features = FEATURES;
  slot = 2;
  name = "G PRO X SUPERLIGHT";
  dpi = 800;
  dpiY = 800;
  lod = 1;
  rateIndex = 3; // 1000 Hz
  shift = [2, 12]; // ratchet, threshold 12
  wheel = 0x01; // target bit set, hires off, normal
  onboard = 1;
  hostOnly = false; // DPI writes ignored while onboard (like real devices)
  sent: number[][] = [];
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
    expect(id).toBe(0x11);
    expect(p.length).toBe(19);
    this.sent.push([...p]);
    const [slot, index, address, ...a] = p;
    const fn = address >> 4;
    if (slot !== this.slot) {
      this.reply(0x10, [slot, 0x8f, index, address, 0x09]); // HID++ 1.0 error
      return;
    }
    const ok = (params: number[]) =>
      this.reply(0x11, [slot, index, address, ...params]);
    const feature = this.features[index];
    if (index === 0 && fn === 0) {
      const id = (a[0] << 8) | a[1];
      return ok([Math.max(0, this.features.indexOf(id))]);
    }
    if (index === 0 && fn === 1) return ok([4, 2, a[2]]);
    if (feature === 0x0005) {
      if (fn === 0) return ok([this.name.length]);
      const chunk = this.name.slice(a[0], a[0] + 16);
      return ok([...chunk].map((c) => c.charCodeAt(0)));
    }
    if (feature === 0x1004 && fn === 1) return ok([64, 4, 1, 0]);
    if (feature === 0x2201) {
      if (fn === 1) return ok([0, 0x00, 0x64, 0xe0, 0x32, 0x63, 0x9c, 0, 0]); // 100…25500 step 50
      if (fn === 2) return ok([0, this.dpi >> 8, this.dpi & 0xff, 0x03, 0x20]);
      if (fn === 3) {
        if (!(this.hostOnly && this.onboard === 1))
          this.dpi = (a[1] << 8) | a[2];
        return ok([0, a[1], a[2]]);
      }
    }
    if (feature === 0x2202) {
      if (fn === 1) return ok([0, 0, 0x03]); // Y axis and lift-off distance
      if (fn === 2)
        return ok([0, a[1], a[2], 0x00, 0x64, 0xe0, 0x32, 0x63, 0x9c, 0, 0]);
      if (fn === 5)
        return ok([
          0,
          this.dpi >> 8,
          this.dpi & 0xff,
          0x03,
          0x20,
          this.dpi >> 8,
          this.dpi & 0xff,
          0x03,
          0x20,
          this.lod,
        ]);
      if (fn === 6) {
        if (!(this.hostOnly && this.onboard === 1)) {
          this.dpi = (a[1] << 8) | a[2];
          this.dpiY = (a[3] << 8) | a[4];
          this.lod = a[5];
        }
        return ok([]);
      }
    }
    if (feature === 0x8061) {
      if (fn === 1) return ok([0x00, 0x7f]); // 125 … 8000
      if (fn === 2) return ok([this.rateIndex]);
      if (fn === 3) {
        this.rateIndex = a[0];
        return ok([]);
      }
    }
    if (feature === 0x2111) {
      if (fn === 1) return ok(this.shift);
      if (fn === 2) {
        this.shift = [a[0], a[1]];
        return ok([]);
      }
    }
    if (feature === 0x2121) {
      if (fn === 0) return ok([8, 0x08]);
      if (fn === 1) return ok([this.wheel, 0]);
      if (fn === 2) {
        this.wheel = a[0];
        return ok([]);
      }
    }
    if (feature === 0x8100) {
      if (fn === 2) return ok([this.onboard]);
      if (fn === 1) {
        this.onboard = a[0];
        return ok([]);
      }
    }
    this.reply(0x11, [slot, 0xff, index, address, 0x02]); // HID++ 2.0 error
  }
}
const hid = (r: Receiver) => r as unknown as LogiHid;

it("finds the device behind a receiver and reads every listed feature", async () => {
  const r = new Receiver();
  const s = await readLogi(hid(r));
  expect(s.name).toBe("G PRO X SUPERLIGHT");
  expect(s.battery).toEqual({ percent: 64, status: "Charging" });
  expect(s.dpi?.value).toBe(800);
  expect(s.dpi?.choices[0]).toBe(100);
  expect(s.dpi?.choices.at(-1)).toBe(25500);
  expect(s.rate).toEqual({
    hz: 1000,
    choices: [125, 250, 500, 1000, 2000, 4000, 8000],
    extended: true,
  });
  expect(s.smartShift).toEqual({
    freespin: false,
    threshold: 12,
    enhanced: true,
  });
  expect(s.wheel).toEqual({ hires: false, invert: false, canInvert: true });
  expect(s.onboard).toEqual({ onboard: true });
  // Slot 1 was asked first and answered with an error; slot 2 is the mouse.
  expect(r.sent[0][0]).toBe(1);
  expect(r.sent.at(-1)![0]).toBe(2);
  expect(r.opened).toBe(false);
});
it("applies each setting once with exact HID++ calls and reads it back", async () => {
  const r = new Receiver();
  await applyLogi(hid(r), { kind: "onboard", onboard: false });
  expect(r.onboard).toBe(2);
  const dpiIndex = FEATURES.indexOf(0x2201);
  r.sent = [];
  const after = await applyLogi(hid(r), { kind: "dpi", value: 1600 });
  expect(after.dpi?.value).toBe(1600);
  const writes = r.sent.filter((p) => p[1] === dpiIndex && p[2] >> 4 === 3);
  expect(writes).toHaveLength(1);
  expect(writes[0].slice(0, 6)).toEqual([2, dpiIndex, 0x3b, 0, 0x06, 0x40]);
  expect((await applyLogi(hid(r), { kind: "rate", hz: 4000 })).rate?.hz).toBe(
    4000,
  );
  expect(r.rateIndex).toBe(5);
  await applyLogi(hid(r), {
    kind: "smartShift",
    freespin: false,
    threshold: 30,
  });
  expect(r.shift).toEqual([2, 30]);
  await applyLogi(hid(r), { kind: "wheel", hires: true, invert: true });
  expect(r.wheel).toBe(0x07); // target bit kept, hires and invert set
});
it("never claims a change the device did not take, and refuses values it does not offer", async () => {
  const r = new Receiver();
  r.hostOnly = true; // onboard mode ignores DPI writes
  await expect(applyLogi(hid(r), { kind: "dpi", value: 1600 })).rejects.toThrow(
    "host mode",
  );
  r.sent = [];
  await expect(applyLogi(hid(r), { kind: "dpi", value: 1234 })).rejects.toThrow(
    "not offered",
  );
  expect(
    r.sent.some((p) => p[2] >> 4 === 3 && p[1] === FEATURES.indexOf(0x2201)),
  ).toBe(false);
});
it("talks to a wired / Bluetooth device at index 0xFF", async () => {
  const r = new Receiver();
  r.productId = 0xc08b; // G502 HERO on its cable
  r.slot = 0xff;
  expect((await readLogi(hid(r))).dpi?.value).toBe(800);
  expect(r.sent.every((p) => p[0] === 0xff)).toBe(true);
});

const EXT_FEATURES = [0x0000, 0x0005, 0x1004, 0x2121, 0x2202, 0x8061, 0x8100];
it("reads extended DPI (0x2202) with a lift-off distance, as the Superlight 2 reports it", async () => {
  const r = new Receiver();
  r.features = EXT_FEATURES;
  const s = await readLogi(hid(r));
  expect(s.dpi).toMatchObject({ value: 800, extended: true, lod: 1 });
  expect(s.dpi?.choices[0]).toBe(100);
  expect(s.dpi?.choices.at(-1)).toBe(25500);
});
it("writes extended DPI and lift-off distance in one exact call each and reads them back", async () => {
  const r = new Receiver();
  r.features = EXT_FEATURES;
  const f = EXT_FEATURES.indexOf(0x2202);
  await applyLogi(hid(r), { kind: "onboard", onboard: false });
  r.sent = [];
  const a = await applyLogi(hid(r), { kind: "dpi", value: 1600 });
  expect(a.dpi).toMatchObject({ value: 1600, lod: 1 });
  expect(r.dpi).toBe(1600);
  expect(r.dpiY).toBe(1600);
  const writes = r.sent.filter((p) => p[1] === f && p[2] >> 4 === 6);
  expect(writes).toHaveLength(1);
  expect(writes[0].slice(0, 10)).toEqual([
    2,
    f,
    0x6b,
    0,
    0x06,
    0x40,
    0x06,
    0x40,
    1,
    0,
  ]);
  r.sent = [];
  const b = await applyLogi(hid(r), { kind: "lod", value: 2 });
  expect(b.dpi).toMatchObject({ value: 1600, lod: 2 });
  expect(
    r.sent.filter((p) => p[1] === f && p[2] >> 4 === 6)[0].slice(3, 9),
  ).toEqual([0, 0x06, 0x40, 0x06, 0x40, 2]);
});
it("refuses lift-off distance where the mouse has none and never claims an ignored write", async () => {
  const plain = new Receiver();
  await expect(
    applyLogi(hid(plain), { kind: "lod", value: 2 }),
  ).rejects.toThrow("no lift-off");
  const r = new Receiver();
  r.features = EXT_FEATURES;
  await expect(applyLogi(hid(r), { kind: "lod", value: 7 })).rejects.toThrow(
    "low, medium or high",
  );
  r.hostOnly = true;
  await expect(applyLogi(hid(r), { kind: "lod", value: 0 })).rejects.toThrow(
    "host mode",
  );
});
