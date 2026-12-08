import { expect, it } from "vitest";
import type { BatteryHid } from "@/services/hardware/maya";
import {
  applyXvi,
  readXvi,
  xviModelFor,
  xviName,
  type XviChange,
} from "@/services/hardware/xvi";
import catalog from "@/services/hardware/xviMice.json";

/**
 * An emulated mouse of the 64-byte platform: answers feature report 0 in the
 * layout measured on a MAYA X (a1 00 02 len category opcode value…).
 */
class XviMouse {
  opened = false;
  profile = 2;
  profiles = 3;
  rate = 1;
  active = 2;
  dpi = [400, 800, 1600];
  lod = [1, 3];
  flags: Record<number, number> = { 0x04: 0, 0x09: 1, 0x0a: 0, 0x13: 0 };
  debounce = 4;
  sleep = 300;
  /** Hitscan button records by id: function, data (web app defaults). */
  buttons: Record<number, number[]> = {
    1: [1, 1],
    2: [1, 2],
    3: [1, 3],
    5: [1, 5],
    4: [1, 4],
    0x14: [7, 6],
  };
  unsupported = new Set<string>();
  relaySilence = 0;
  leadingZero = false;
  ignoreWrites = false;
  /** Target byte the firmware answers to. */
  target = 2;
  buttonRate = 1;
  /** Stored bytes after the enabled stages (LunaFury keeps them). */
  dormant: number[] | null = null;
  /** Stage count the last DPI table read asked for. */
  tableArg = 0;
  writes: number[][] = [];
  private reply = new Uint8Array(64);
  private asked = 0;
  productName = "mouse";
  collections = [
    {
      usagePage: 0xffff,
      usage: 0,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ];
  constructor(
    public vendorId = 0x36a7,
    public productId = 0xa864,
  ) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(0);
    expect(p).toHaveLength(64);
    const [, , target, length, category, opcode] = p;
    expect(target).toBe(this.target);
    const read = (opcode & 0x80) !== 0;
    this.asked = p[7];
    if (category === 1 && opcode === 0x81) this.tableArg = p[7];
    if (!read) {
      this.writes.push([category, opcode, length, ...p.slice(6, 6 + length)]);
      if (!this.ignoreWrites) this.write(category, opcode, p);
    }
    const value = read ? this.value(category, opcode) : [...p.slice(6, 8)];
    const status = this.unsupported.has(`${category}:${opcode}`)
      ? 0xa2
      : this.relaySilence > 0 && this.relaySilence--
        ? 0xa0
        : 0xa1;
    this.reply = new Uint8Array(64);
    this.reply.set([status, 0, 2, length, category, opcode]);
    if (status === 0xa1) this.reply.set(value, 6);
  }
  async receiveFeatureReport() {
    const bytes = this.leadingZero
      ? new Uint8Array([0, ...this.reply.slice(0, 63)])
      : this.reply;
    return new DataView(bytes.slice().buffer);
  }
  private value(category: number, opcode: number): number[] {
    const p = this.profile;
    if (category === 3) {
      const [fn, ...data] = this.buttons[this.asked];
      return [p, this.asked, 0, fn, data.length, ...data];
    }
    if (category === 0) {
      if (opcode === 0x85) return [p];
      if (opcode === 0x81) return [1, 0, 2, 7];
      if (opcode === 0x83) return [0, 81];
      if (opcode === 0x88) return [p, this.debounce];
      if (opcode === 0x86) return [this.profiles];
      if (opcode === 0x9f) return [p, this.buttonRate];
      return [p, this.sleep >> 8, this.sleep & 255];
    }
    if (opcode === 0x80) return [p, this.rate];
    if (opcode === 0x81)
      return [
        p,
        this.dpi.length,
        ...this.dpi.flatMap((d) => [d >> 8, d & 255, d >> 8, d & 255]),
        ...(this.dormant ?? []),
      ];
    if (opcode === 0x82) return [p, this.active];
    if (opcode === 0x88) return [p, ...this.lod];
    return [p, this.flags[opcode & 0x7f]];
  }
  private write(category: number, opcode: number, p: Uint8Array) {
    if (category === 0 && opcode === 0x05) {
      this.profile = p[6];
      return;
    }
    expect(p[6]).toBe(this.profile);
    const v = p[7];
    if (category === 3) {
      this.buttons[v] = [p[9], ...p.slice(11, 11 + p[10])];
      return;
    }
    if (category === 0 && opcode === 0x08) this.debounce = v;
    else if (category === 0 && opcode === 0x1f) this.buttonRate = v;
    else if (category === 0) this.sleep = (p[7] << 8) | p[8];
    else if (opcode === 0x00) this.rate = v;
    else if (opcode === 0x02) this.active = v;
    else if (opcode === 0x08) this.lod[0] = v;
    else if (opcode === 0x01) {
      this.dpi = Array.from(
        { length: v },
        (_, i) => (p[8 + i * 4] << 8) | p[9 + i * 4],
      );
      if (this.dormant) this.dormant = [...p.slice(8 + v * 4, 6 + 26)];
    } else this.flags[opcode] = v;
  }
}
const hid = (m: XviMouse) => m as unknown as BatteryHid;
const model = (vendorId: number, productId: number) =>
  xviModelFor({ vendorId, productId });

it("knows WLmouse, LAMZU and Hitscan ids and leaves MAYA X to its driver", () => {
  expect(Object.keys(catalog)).toHaveLength(85);
  expect(xviName(model(0x36a7, 0xa864)!)).toBe("WLmouse HUAN");
  expect(xviName(model(0x36a7, 0xa882)!)).toBe("WLmouse receiver");
  expect(model(0x37b0, 0x0011)?.brand).toBe("LAMZU");
  expect(model(0x3770, 0x0194)?.stages).toBe(4);
  expect(model(0x373e, 0x001c)).toBeNull();
  expect(model(0x373e, 0x001e)).toBeNull();
});

it("reads every setting without writing, with or without a leading zero", async () => {
  for (const leadingZero of [false, true]) {
    const m = new XviMouse();
    m.leadingZero = leadingZero;
    const s = await readXvi(hid(m), 0);
    expect(s).toMatchObject({
      profile: 2,
      firmware: "1.0.2.7",
      battery: { percent: 81, charging: false },
      hertz: 1000,
      active: 2,
      lod: { mm: 1, mode: 3 },
      motionSync: true,
      angleSnap: false,
      ripple: false,
      debounce: 4,
      sleep: 300,
    });
    expect(s.stages.map((d) => d.x)).toEqual([400, 800, 1600]);
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  }
});

it("changes each setting with one command and reads it back", async () => {
  const m = new XviMouse();
  const cases: [XviChange, number[]][] = [
    [{ kind: "hertz", value: 8000 }, [1, 0x00, 2, 2, 128]],
    [{ kind: "active", value: 3 }, [1, 0x02, 2, 2, 3]],
    [{ kind: "lod", value: 0.7 }, [1, 0x08, 3, 2, 135, 3]],
    [{ kind: "motionSync", value: false }, [1, 0x09, 2, 2, 0]],
    [{ kind: "angleSnap", value: true }, [1, 0x04, 2, 2, 1]],
    [{ kind: "ripple", value: true }, [1, 0x0a, 2, 2, 1]],
    [{ kind: "debounce", value: 8 }, [0, 0x08, 2, 2, 8]],
    [{ kind: "sleep", value: 600 }, [0, 0x07, 3, 2, 2, 88]],
  ];
  for (const [change, bytes] of cases) {
    m.writes = [];
    await applyXvi(hid(m), change, 0);
    expect(m.writes).toEqual([bytes]);
  }
  m.writes = [];
  const s = await applyXvi(hid(m), { kind: "dpi", stage: 2, value: 3200 }, 0);
  expect(s.stages.map((d) => d.x)).toEqual([400, 3200, 1600]);
  expect(m.writes).toHaveLength(1);
  expect(m.writes[0].slice(0, 9)).toEqual([1, 1, 26, 2, 3, 1, 144, 1, 144]);
});

it("sends LAMZU and Hitscan only what their sources document", async () => {
  const lamzu = new XviMouse(0x37b0, 0x0011);
  const a = await readXvi(hid(lamzu), 0);
  expect(a).toMatchObject({
    hertz: 1000,
    active: 2,
    lod: null,
    motionSync: null,
    debounce: null,
    sleep: null,
  });
  const hitscan = new XviMouse(0x3770, 0x0194);
  const b = await readXvi(hid(hitscan), 0);
  expect(b).toMatchObject({
    battery: { percent: 81, charging: false },
    active: null,
    lod: { mm: 1 },
    profiles: 3,
    debounce: null,
    motionSync: true,
    sleep: 300,
  });
  expect(a.profiles).toBeNull();
  expect(model(0x3770, 0x0300)?.rates).toEqual([125, 250, 500, 1000]);
  for (const [m, change] of [
    [lamzu, { kind: "lod", value: 2 }],
    [lamzu, { kind: "sleep", value: 60 }],
    [hitscan, { kind: "active", value: 1 }],
    [hitscan, { kind: "debounce", value: 4 }],
  ] as [XviMouse, XviChange][])
    await expect(applyXvi(hid(m), change, 0)).rejects.toThrow(
      "does not support",
    );
  await expect(
    applyXvi(hid(lamzu), { kind: "profile", value: 1 }, 0),
  ).rejects.toThrow("does not support");
  await expect(
    applyXvi(hid(hitscan), { kind: "profile", value: 4 }, 0),
  ).rejects.toThrow("3 profiles");
  expect([...lamzu.writes, ...hitscan.writes]).toEqual([]);
  // Lift-off without a mode byte; 0.7 mm is 7 | 0x80.
  await applyXvi(hid(hitscan), { kind: "lod", value: 0.7 }, 0);
  const s = await applyXvi(hid(hitscan), { kind: "profile", value: 1 }, 0);
  expect(s.profile).toBe(1);
  expect(hitscan.writes).toEqual([
    [1, 0x08, 2, 2, 0x87],
    [0, 0x05, 1, 1],
  ]);
});

it("reads Hitscan buttons and rebinds one, keeping Left click somewhere", async () => {
  const m = new XviMouse(0x3770, 0x0194);
  const s = await readXvi(hid(m), 0);
  expect(s.buttons?.[5]).toEqual({ fn: 7, data: [6] });
  expect(m.writes).toEqual([]);
  // Forward (record id 5) becomes Ctrl + C.
  const after = await applyXvi(
    hid(m),
    { kind: "button", index: 3, binding: { fn: 4, data: [1, 0x06] } },
    0,
  );
  expect(after.buttons?.[3]).toEqual({ fn: 4, data: [1, 0x06] });
  expect(m.writes).toEqual([[3, 0x00, 7, 2, 5, 0, 4, 2, 1, 0x06]]);
  m.writes = [];
  await expect(
    applyXvi(
      hid(m),
      { kind: "button", index: 0, binding: { fn: 7, data: [1] } },
      0,
    ),
  ).rejects.toThrow("Left click");
  await expect(
    applyXvi(
      hid(m),
      { kind: "button", index: 1, binding: { fn: 9, data: [1] } },
      0,
    ),
  ).rejects.toThrow("listed action");
  expect(m.writes).toEqual([]);
  // WLmouse has no documented button table: nothing is read or offered.
  expect((await readXvi(hid(new XviMouse()), 0)).buttons).toBeNull();
});

it("writes RAWM lift-off without a mode byte and offers no debounce", async () => {
  const m = new XviMouse(0x373e, 0x0099);
  const s = await readXvi(hid(m), 0);
  expect(s).toMatchObject({ debounce: null, motionSync: true, active: 2 });
  await applyXvi(hid(m), { kind: "lod", value: 2 }, 0);
  expect(m.writes).toEqual([[1, 0x08, 2, 2, 2]]);
});

it("does not write LOD over an unknown mode", async () => {
  const m = new XviMouse();
  m.lod = [1, 5];
  await expect(applyXvi(hid(m), { kind: "lod", value: 2 }, 0)).rejects.toThrow(
    "lift-off mode",
  );
  expect(m.writes).toEqual([]);
});

it("refuses values the model does not offer", async () => {
  const m = new XviMouse(0x36a7, 0xa886); // BEAST MINI: 1000 Hz, no 0.7 mm
  for (const change of [
    { kind: "hertz", value: 4000 },
    { kind: "lod", value: 0.7 },
    { kind: "dpi", stage: 4, value: 800 },
    { kind: "dpi", stage: 1, value: 30000 },
    { kind: "debounce", value: 3 },
    { kind: "sleep", value: 90 },
  ] as XviChange[])
    await expect(applyXvi(hid(m), change, 0)).rejects.toThrow();
  expect(m.writes).toEqual([]);
});

it("asks again through a silent receiver, hides unsupported settings, reports an unconfirmed write", async () => {
  const m = new XviMouse();
  m.relaySilence = 2;
  m.unsupported.add("1:138").add("0:131"); // ripple, battery
  const s = await readXvi(hid(m), 0);
  expect(s.ripple).toBeNull();
  expect(s.battery).toBeNull();
  expect(s.hertz).toBe(1000);
  await expect(
    applyXvi(hid(m), { kind: "ripple", value: true }, 0),
  ).rejects.toThrow("does not support");
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyXvi(hid(m), { kind: "debounce", value: 1 }, 0),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(1);
  m.relaySilence = 1000;
  await expect(readXvi(hid(m), 0)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});

it("drives a LunaFury LUNA33 with its own quirks", async () => {
  expect(xviName(model(0x373e, 0x0032)!)).toBe("LunaFury LUNA33");
  // The cable answers target 0, sleep 0xFFFF means never, three profiles
  // without a count read, button scan rate on its own command.
  const m = new XviMouse(0x373e, 0x0032);
  m.target = 0;
  m.sleep = 0xffff;
  m.unsupported.add("0:134");
  m.dormant = [0, 50, 0, 50, 0x75, 0x30, 0x75, 0x30, 0x12, 0x34];
  const s = await readXvi(hid(m), 0);
  expect(s).toMatchObject({ profiles: 3, sleep: 0, buttonRate: 1000 });
  expect(s.debounce).toBeNull();
  await applyXvi(hid(m), { kind: "dpi", stage: 2, value: 1200 }, 0);
  expect(m.dpi).toEqual([400, 1200, 1600]);
  // Dormant slots and trailing bytes went back unchanged.
  expect(m.dormant).toEqual([
    0, 50, 0, 50, 0x75, 0x30, 0x75, 0x30, 0x12, 0x34, 0, 0,
  ]);
  expect((await applyXvi(hid(m), { kind: "sleep", value: 600 }, 0)).sleep).toBe(
    600,
  );
  m.writes = [];
  expect((await applyXvi(hid(m), { kind: "sleep", value: 0 }, 0)).sleep).toBe(
    0,
  );
  expect(m.writes).toEqual([[0, 0x07, 3, 2, 0xff, 0xff]]);
  await expect(
    applyXvi(hid(m), { kind: "buttonRate", value: 8000 }, 0),
  ).rejects.toThrow("button rate");
  await expect(
    applyXvi(hid(m), { kind: "profile", value: 4 }, 0),
  ).rejects.toThrow("3 profiles");

  const r = new XviMouse(0x373e, 0x0033);
  r.buttonRate = 32;
  expect((await readXvi(hid(r), 0)).buttonRate).toBe(2000);
  const after = await applyXvi(hid(r), { kind: "buttonRate", value: 8000 }, 0);
  expect(after.buttonRate).toBe(8000);
  expect(r.writes).toEqual([[0, 0x1f, 2, 2, 128]]);
});

it("drives a Vancer Akitsu with only its hardware-checked settings", async () => {
  expect(xviName(model(0x373e, 0x0067)!)).toBe(
    "Vancer Akitsu Medium 3950 receiver",
  );
  const m = new XviMouse(0x373e, 0x0066);
  m.lod = [0x87, 0];
  const s = await readXvi(hid(m), 0);
  // Five stages asked for, as the Arbiter Web HUB does.
  expect(m.tableArg).toBe(5);
  expect(s).toMatchObject({
    active: null,
    profiles: null,
    lod: { mm: 0.7 },
    motionSync: true,
    debounce: 4,
    sleep: 300,
  });
  expect(s.buttons).toBeNull();
  expect(m.writes).toEqual([]);
  const after = await applyXvi(hid(m), { kind: "lod", value: 2 }, 0);
  expect(after.lod?.mm).toBe(2);
  expect(m.writes).toEqual([[1, 0x08, 2, 2, 2]]);
  await applyXvi(hid(m), { kind: "lod", value: 0.7 }, 0);
  expect(m.writes[1]).toEqual([1, 0x08, 2, 2, 0x87]);
  await expect(
    applyXvi(hid(m), { kind: "hertz", value: 250 }, 0),
  ).rejects.toThrow("polling rate");
  await expect(
    applyXvi(hid(m), { kind: "active", value: 1 }, 0),
  ).rejects.toThrow("does not support");
});

it("toggles Vancer 20K FPS with read back and leaves it off other brands", async () => {
  const m = new XviMouse(0x373e, 0x0067);
  expect((await readXvi(hid(m), 0)).tracking).toBe(false);
  const s = await applyXvi(hid(m), { kind: "tracking", value: true }, 0);
  expect(s.tracking).toBe(true);
  expect(m.writes).toEqual([[1, 0x13, 2, 2, 1]]);
  // WLmouse has no such command in its sources: not read, not written.
  const w = new XviMouse();
  expect((await readXvi(hid(w), 0)).tracking).toBeUndefined();
  await expect(
    applyXvi(hid(w), { kind: "tracking", value: true }, 0),
  ).rejects.toThrow("does not support");
});

it("maps LunaFury's five buttons with Left fixed and macros left alone", async () => {
  const m = new XviMouse(0x373e, 0x0033);
  m.buttons[4] = [0x10, 1, 2]; // a macro on Back
  const s = await readXvi(hid(m), 0);
  // No read of 0x14: that is the bottom power button on this mouse.
  expect(s.buttons).toHaveLength(5);
  const key = { fn: 4, data: [1, 0x06] };
  const after = await applyXvi(
    hid(m),
    { kind: "button", index: 1, binding: key },
    0,
  );
  expect(after.buttons?.[1]).toEqual(key);
  expect(m.writes).toEqual([[3, 0, 7, 2, 2, 0, 4, 2, 1, 6]]);
  await expect(
    applyXvi(hid(m), { kind: "button", index: 0, binding: key }, 0),
  ).rejects.toThrow("Left stays");
  await expect(
    applyXvi(hid(m), { kind: "button", index: 4, binding: key }, 0),
  ).rejects.toThrow("Macros");
  await expect(
    applyXvi(
      hid(m),
      { kind: "button", index: 2, binding: { fn: 8, data: [3] } },
      0,
    ),
  ).rejects.toThrow("listed action");
  expect(m.writes).toHaveLength(1);
});
