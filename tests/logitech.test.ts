import { expect, it } from "vitest";
import {
  applyLogi,
  parseDpiList,
  readLogi,
  type LogiHid,
} from "@/services/hardware/logitech";
import { storedLedEffect } from "@/services/hardware/logitechLighting";
import { g102Profile } from "./g102-profile";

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
  ledHost = 0;
  ledReadable = 1;
  /** zone 0 keys (offered effect ids by index), zone 1 logo */
  ledEffects = [
    [0x00, 0x01, 0x03, 0x04, 0x0a],
    [0x00, 0x01],
  ];
  ledCurrent = [
    { idx: 1, params: [0xff, 0x80, 0x00, 0, 0, 0, 0, 0, 0, 0] },
    { idx: 0, params: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  ];
  brightness = 500;
  brightnessOn = 1;
  blocked = 0;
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
    if (feature === 0x8070) {
      if (fn === 0) return ok([2, 0, 0, 0, this.ledReadable]);
      if (fn === 1)
        return ok([a[0], 0, a[0] === 0 ? 1 : 2, this.ledEffects[a[0]].length]);
      if (fn === 2) {
        const id = this.ledEffects[a[0]][a[1]];
        return ok([a[0], a[1], id >> 8, id & 0xff, 0, 0, 0x13, 0x88]);
      }
      if (fn === 3) {
        this.ledCurrent[a[0]] = { idx: a[1], params: a.slice(2, 12) };
        return ok([]);
      }
      if (fn === 7) return ok([this.ledHost]);
      if (fn === 8) {
        this.ledHost = a[0];
        return ok([]);
      }
      if (fn === 14)
        return ok([this.ledCurrent[a[0]].idx, ...this.ledCurrent[a[0]].params]);
    }
    if (feature === 0x8040) {
      if (fn === 0) return ok([0x03, 0xe8, 0x04, 0x04, 0x00, 0x0a]);
      if (fn === 1) return ok([this.brightness >> 8, this.brightness & 0xff]);
      if (fn === 2) {
        this.brightness = (a[0] << 8) | a[1];
        return ok([]);
      }
      if (fn === 3) return ok([this.brightnessOn]);
      if (fn === 4) {
        this.brightnessOn = a[0];
        return ok([]);
      }
    }
    if (feature === 0x4521) {
      if (fn === 0) return ok([0x1f]);
      if (fn === 1) return ok([this.blocked]);
      if (fn === 2) {
        this.blocked = a[0];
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

const KEYBOARD = [0x0000, 0x0005, 0x1004, 0x8070, 0x8040, 0x4521];
const keyboard = () => {
  const r = new Receiver();
  r.features = KEYBOARD;
  return r;
};
it("reads lighting zones, the current effect, brightness and key blocking", async () => {
  const s = await readLogi(hid(keyboard()));
  expect(s.lighting?.host).toBe(false);
  expect(s.lighting?.zones).toHaveLength(2);
  expect(s.lighting?.zones[0].effects.map((e) => e.name)).toEqual([
    "Off",
    "Static",
    "Cycle",
    "Wave",
    "Breathe",
  ]);
  expect(s.lighting?.zones[0].current).toEqual({
    id: 0x01,
    values: { color: 0xff8000 },
  });
  expect(s.brightness).toEqual({ value: 500, min: 10, max: 1000, onOff: true });
  expect(s.keyBlock).toEqual({ options: [1, 2, 4, 8, 16], mask: 0 });
});
it("sets an effect under host control with exact packets and confirms it by reading", async () => {
  const r = keyboard();
  const f = KEYBOARD.indexOf(0x8070);
  const after = await applyLogi(hid(r), {
    kind: "ledEffect",
    zone: 0,
    id: 0x01,
    values: { color: 0x112233 },
  });
  expect(r.ledHost).toBe(1); // host control switched on first
  expect(after.lighting?.zones[0].current?.values.color).toBe(0x112233);
  const writes = r.sent.filter((p) => p[1] === f && p[2] >> 4 === 3);
  expect(writes).toHaveLength(1);
  expect(writes[0].slice(3, 16)).toEqual([
    0, 1, 0x11, 0x22, 0x33, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  // Wave on a G512-style keyboard: period split low/high, direction at 7.
  await applyLogi(hid(r), {
    kind: "ledEffect",
    zone: 0,
    id: 0x04,
    values: { period: 3000, direction: 2 },
  });
  expect(r.ledCurrent[0]).toEqual({
    idx: 3,
    params: [0, 0, 0, 0, 0, 0, 0xb8, 2, 0x64, 0x0b],
  });
  const wave = (await readLogi(hid(r))).lighting!.zones[0].current;
  expect(wave).toEqual({ id: 0x04, values: { period: 3000, direction: 2 } });
});
it("refuses lighting it cannot confirm or that is out of range", async () => {
  const r = keyboard();
  await expect(
    applyLogi(hid(r), {
      kind: "ledEffect",
      zone: 0,
      id: 0x0a,
      values: { period: 50 },
    }),
  ).rejects.toThrow("period must be");
  await expect(
    applyLogi(hid(r), { kind: "ledEffect", zone: 1, id: 0x03, values: {} }),
  ).rejects.toThrow("not offered");
  r.ledReadable = 0;
  r.sent = [];
  await expect(
    applyLogi(hid(r), { kind: "ledEffect", zone: 0, id: 0x01, values: {} }),
  ).rejects.toThrow("does not report its lighting");
  const led = KEYBOARD.indexOf(0x8070);
  expect(
    r.sent.some((p) => p[1] === led && (p[2] >> 4 === 3 || p[2] >> 4 === 8)),
  ).toBe(false);
});
it("writes brightness, including the on/off switch, and key blocking", async () => {
  const r = keyboard();
  const b = KEYBOARD.indexOf(0x8040);
  const k = KEYBOARD.indexOf(0x4521);
  expect(
    (await applyLogi(hid(r), { kind: "brightness", value: 250 })).brightness
      ?.value,
  ).toBe(250);
  expect(r.brightness).toBe(250);
  r.sent = [];
  expect(
    (await applyLogi(hid(r), { kind: "brightness", value: 0 })).brightness
      ?.value,
  ).toBe(0);
  expect(r.brightnessOn).toBe(0);
  expect(r.sent.some((p) => p[1] === b && p[2] >> 4 === 2)).toBe(false);
  await expect(
    applyLogi(hid(r), { kind: "brightness", value: 5000 }),
  ).rejects.toThrow("0 to 1000");
  expect(
    (await applyLogi(hid(r), { kind: "keyBlock", mask: 0x10 })).keyBlock?.mask,
  ).toBe(0x10);
  expect(r.sent.filter((p) => p[1] === k && p[2] >> 4 === 2)[0][3]).toBe(0x10);
  await expect(
    applyLogi(hid(r), { kind: "keyBlock", mask: 0x20 }),
  ).rejects.toThrow("cannot block");
});

/** G102 / G203 Lightsync on its cable, as OpenRGB and Solaar describe it. */
class Lightsync extends Receiver {
  override productId = 0xc092;
  override productName = "G102 LIGHTSYNC Gaming Mouse";
  override slot = 0xff;
  override name = "G102 LIGHTSYNC";
  override features = [0x0000, 0x0005, 0x2201, 0x8100, 0x8071, 0x8081];
  mode = [0, 0];
  /** Effect ids by index, as a physical G102 LIGHTSYNC reports them. */
  ids = [0x00, 0x01, 0x03, 0x04, 0x0a, 0x0d, 0x0e];
  override async sendReport(id: number, p: Uint8Array) {
    const [slot, index, address, ...a] = p;
    const f = this.features[index];
    const fn = address >> 4;
    if (slot !== 0xff || (f !== 0x8071 && f !== 0x8081))
      return super.sendReport(id, p);
    this.sent.push([...p]);
    const ok = (x: number[]) => this.reply(0x11, [0xff, index, address, ...x]);
    if (f === 0x8071 && fn === 0) {
      if (a[0] === 0xff) return ok([0xff, 0xff, 1, 0, 0, 0, 1]);
      if (a[1] === 0xff) return ok([a[0], 0xff, 0, 1, this.ids.length, 0]);
      const e = this.ids[a[1]];
      return ok([a[0], a[1], e >> 8, e & 0xff, 0, 0, 0, 0]);
    }
    if (f === 0x8071 && fn === 5) {
      if (a[0] === 1) this.mode = [a[1], a[2]];
      return ok([a[0], ...this.mode]);
    }
    if ((f === 0x8071 && fn === 1) || (f === 0x8081 && (fn === 1 || fn === 7)))
      return ok([]);
    this.reply(0x11, [0xff, 0xff, index, address, 0x02]);
  }
  /** Lighting writes as [feature, function, parameters…]. */
  lit() {
    return this.sent
      .filter((p) => p[1] === 4 || p[1] === 5)
      .map((p) => [this.features[p[1]], p[2] >> 4, ...p.slice(3)])
      .filter(
        ([f, fn, sub]) => f === 0x8081 || fn === 1 || (fn === 5 && sub === 1),
      );
  }
}
const pad = (bytes: number[]) => [...bytes, ...Array(16).fill(0)].slice(0, 16);
const effectId = (s: Awaited<ReturnType<typeof readLogi>>, name: string) =>
  s.lighting!.zones[0].effects.find((e) => e.name === name)!.id;

it("G102 Lightsync: lists its effects and LEDs without writing anything", async () => {
  const m = new Lightsync();
  const s = await readLogi(hid(m));
  expect(s.lighting).toMatchObject({
    host: false,
    readable: false,
    sendOnly: true,
    leds: 3,
  });
  expect(s.lighting!.zones).toHaveLength(1);
  expect(s.lighting!.zones[0].current).toBeNull();
  expect(s.lighting!.zones[0].effects.map((e) => e.name)).toEqual([
    "Off",
    "Static",
    "Cycle",
    "Wave",
    "Breathe",
    "Effect 0xd",
    "Colour mix",
  ]);
  expect(m.lit()).toEqual([]);
});
it("G102 Lightsync: every effect carries OpenRGB's bytes, after taking control once", async () => {
  const m = new Lightsync();
  const s = await readLogi(hid(m));
  const send = (name: string, values = {}) =>
    applyLogi(hid(m), {
      kind: "ledEffect",
      zone: 0,
      id: effectId(s, name),
      values,
    });
  m.sent = [];
  const after = await send("Static", { color: 0x112233 });
  expect(after.lighting!.host).toBe(true);
  await send("Off");
  await send("Cycle", { period: 0x1234, intensity: 0 });
  await send("Breathe", { color: 0x112233, period: 0x1234, intensity: 80 });
  await send("Wave", { period: 0x1234, intensity: 80, direction: 6 });
  await send("Colour mix", { period: 0x1234, intensity: 80 });
  const fx = (...b: number[]) => [0x8071, 1, ...pad([0, ...b])];
  expect(m.lit()).toEqual([
    [0x8071, 5, ...pad([1, 3, 7])],
    fx(1, 0x11, 0x22, 0x33, 2, 0, 0, 0, 0, 0, 0, 1),
    fx(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1),
    fx(2, 0, 0, 0, 0, 0, 0x12, 0x34, 1, 0, 0, 1),
    fx(4, 0x11, 0x22, 0x33, 0x12, 0x34, 0, 80, 0, 0, 0, 1),
    fx(3, 0, 0, 0, 0, 0, 0, 0x34, 6, 80, 0x12, 1),
    fx(6, 0, 0, 0, 0, 0, 0, 0x34, 0x12, 80, 0, 1),
  ]);
});
it("G102 Lightsync: an effect is stored the way libratbag and the mouse's own profile have it", async () => {
  const s = await readLogi(hid(new Lightsync()));
  const stored = (name: string, values = {}) =>
    storedLedEffect(s.lighting!, 0, effectId(s, name), values);
  expect(stored("Off")).toEqual(Array(11).fill(0));
  expect(stored("Static", { color: 0x112233 })).toEqual([
    1, 0x11, 0x22, 0x33, 0, 0, 0, 0, 0, 0, 0,
  ]);
  expect(stored("Cycle", { period: 0x1234, intensity: 80 })).toEqual([
    3, 0, 0, 0, 0, 0, 0x12, 0x34, 80, 0, 0,
  ]);
  expect(
    stored("Breathe", { color: 0x112233, period: 0x1234, intensity: 80 }),
  ).toEqual([0x0a, 0x11, 0x22, 0x33, 0x12, 0x34, 0, 80, 0, 0, 0]);
  // The factory profile holds this wave with 0, which stands for 100 %.
  const factory = g102Profile().slice(208, 219);
  factory[9] = 100;
  expect(
    stored("Wave", { period: 8000, direction: 1, intensity: 100 }),
  ).toEqual(factory);
  expect(() => stored("Colour mix")).toThrow("not documented");
  expect(() => stored("Cycle", { period: 1 })).toThrow("1000 to 20000");
  const other = { ...s.lighting!, savable: false };
  expect(() => storedLedEffect(other, 0, 0, {})).toThrow("cannot store");
});
it("G102 Lightsync: colours each LED, and hands control back to the mouse", async () => {
  const m = new Lightsync();
  const colors = [0xff0000, 0x00ff00, 0x0000ff];
  await applyLogi(hid(m), { kind: "ledColors", colors });
  const set = [
    0x8081,
    1,
    ...pad([1, 255, 0, 0, 2, 0, 255, 0, 3, 0, 0, 255, 0xff]),
  ];
  const show = [0x8081, 7, ...pad([])];
  expect(m.lit()).toEqual([
    [0x8071, 5, ...pad([1, 3, 7])],
    set,
    show,
    set,
    show,
  ]);
  const s = await applyLogi(hid(m), { kind: "ledHost", on: false });
  expect(s.lighting!.host).toBe(false);
  expect(m.mode).toEqual([0, 0]);
});
it("G102 Lightsync: refuses what it does not offer before writing, and a control switch that did not take", async () => {
  const m = new Lightsync();
  const s = await readLogi(hid(m));
  const wave = effectId(s, "Wave");
  const refuse = (change: Parameters<typeof applyLogi>[1], why: string) =>
    expect(applyLogi(hid(m), change)).rejects.toThrow(why);
  await refuse({ kind: "ledColors", colors: [1, 2] }, "Choose 3 colours");
  await refuse(
    { kind: "ledColors", colors: [1, 2, 0x1000000] },
    "Choose 3 colours",
  );
  await refuse(
    { kind: "ledEffect", zone: 1, id: wave, values: {} },
    "not offered",
  );
  await refuse(
    { kind: "ledEffect", zone: 0, id: 0x0d, values: {} },
    "does not know the parameters",
  );
  await refuse(
    { kind: "ledEffect", zone: 0, id: wave, values: { period: 50 } },
    "period must be",
  );
  expect(m.lit().filter(([f, fn]) => f === 0x8081 || fn === 1)).toEqual([]);
  // The mouse answers but keeps its own control: never reported as done.
  Object.defineProperty(m, "mode", { get: () => [0, 0], set: () => {} });
  await refuse({ kind: "ledHost", on: true }, "did not confirm");
  // Other devices have no such LEDs.
  await expect(
    applyLogi(hid(keyboard()), { kind: "ledColors", colors: [1, 2, 3] }),
  ).rejects.toThrow("no separately coloured LEDs");
});
it("G102 Prodigy: sends an effect it cannot read back, other unreadable devices still refuse", async () => {
  const m = new Receiver();
  m.productId = 0xc084;
  m.slot = 0xff;
  m.features = [0x0000, 0x0005, 0x2201, 0x8070];
  m.ledReadable = 0;
  const s = await readLogi(hid(m));
  expect(s.lighting).toMatchObject({ readable: false, sendOnly: true });
  await applyLogi(hid(m), {
    kind: "ledEffect",
    zone: 0,
    id: effectId(s, "Static"),
    values: { color: 0x112233 },
  });
  expect(m.ledHost).toBe(1);
  expect(m.ledCurrent[0]).toEqual({
    idx: 1,
    params: [0x11, 0x22, 0x33, 2, 0, 0, 0, 0, 0, 0],
  });
  // When it does report its effect, the change is confirmed by reading.
  m.ledReadable = 1;
  const read = await readLogi(hid(m));
  expect(read.lighting!.sendOnly).toBe(false);
  expect(read.lighting!.zones[0].current?.values).toEqual({ color: 0x112233 });
});
