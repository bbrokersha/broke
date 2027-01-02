import { expect, it } from "vitest";
import type { LogiHid } from "@/services/hardware/logitech";
import { g102Profile } from "./g102-profile";
import {
  applyProfile,
  buttonLabel,
  crc16,
  decodeButton,
  encodeButton,
  readProfiles,
  type ProfilePatch,
} from "@/services/hardware/logitechProfiles";

const SIZE = 255; // not a multiple of 16: exercises the awkward last chunk
const LIMITS = {
  dpis: [400, 800, 1200, 1600, 3200, 6400],
  ratesMs: [1, 2, 4, 8],
};

/** A profile sector the way Solaar lays it out, checksum included. */
function profile(o: { dpis?: number[]; name?: string; badCrc?: boolean } = {}) {
  const b = new Uint8Array(SIZE).fill(0xff);
  b[0] = 1;
  b[1] = 1;
  b[2] = 3;
  (o.dpis ?? [400, 800, 1600, 3200, 6400]).forEach((v, i) => {
    b[3 + i * 2] = v & 0xff;
    b[4 + i * 2] = v >> 8;
  });
  b.set([0, 255, 0], 13);
  b[16] = 0;
  b[17] = 0;
  b.fill(0, 18, 32);
  const buttons = [
    [0x80, 0x01, 0x00, 0x01], // left click
    [0x80, 0x01, 0x00, 0x02], // right click
    [0x80, 0x01, 0x00, 0x04], // middle click
    [0x80, 0x01, 0x00, 0x08], // back
    [0x00, 0x00, 0x10, 0x20], // a macro BROKE must leave alone
  ];
  buttons.forEach((x, i) => b.set(x, 32 + i * 4));
  const name = o.name ?? "Work";
  b.fill(0xff, 160, 208);
  [...name].forEach((c, i) => {
    b[160 + i * 2] = c.charCodeAt(0);
    b[161 + i * 2] = 0;
  });
  b.fill(0, 160 + name.length * 2, 162 + name.length * 2);
  const crc = crc16(b, SIZE - 2);
  b[SIZE - 2] = crc >> 8;
  b[SIZE - 1] = (crc & 0xff) ^ (o.badCrc ? 0xff : 0);
  return b;
}

class Mouse extends EventTarget {
  vendorId = 0x046d;
  productId = 0xc09b;
  productName = "G PRO X SUPERLIGHT 2";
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
  sectors = new Map<number, Uint8Array>();
  mode = 1;
  active = 1;
  /** "none" stores faithfully; "drop" ignores writes; "corrupt" flips a byte. */
  store: "none" | "drop" | "corrupt" = "none";
  corruptOnce = false;
  ignoreActive = false;
  writes: number[] = [];
  private pending: { sector: number; size: number; data: number[] } | null =
    null;
  constructor() {
    super();
    const control = new Uint8Array(SIZE).fill(0xff);
    control.set([0, 1, 1, 0, 0, 2, 1, 0, 0, 3, 0, 0, 0xff, 0xff, 0, 0], 0);
    this.sectors.set(0, control);
    this.sectors.set(1, profile());
    this.sectors.set(
      2,
      profile({ name: "FPS", dpis: [800, 1600, 3200, 6400, 400] }),
    );
    this.sectors.set(3, profile({ name: "Off" }));
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private reply(bytes: number[]) {
    const d = new Uint8Array(19);
    d.set(bytes);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0x11,
          data: new DataView(d.buffer),
        }),
      ),
    );
  }
  async sendReport(_id: number, p: Uint8Array) {
    const [slot, index, address, ...a] = p;
    const fn = address >> 4;
    const ok = (x: number[]) => this.reply([slot, index, address, ...x]);
    if (index === 0 && fn === 0)
      return ok([((a[0] << 8) | a[1]) === 0x8100 ? 1 : 0]);
    if (index === 0 && fn === 1) return ok([4, 2, a[2]]);
    if (index !== 1) return this.reply([slot, 0xff, index, address, 2]);
    if (fn === 0) return ok([1, 3, 0, 3, 0, 5, 16, SIZE >> 8, SIZE & 0xff, 0]);
    if (fn === 1) {
      this.mode = a[0];
      return ok([]);
    }
    if (fn === 2) return ok([this.mode]);
    if (fn === 3) {
      if (!this.ignoreActive) this.active = (a[0] << 8) | a[1];
      return ok([]);
    }
    if (fn === 4) return ok([this.active >> 8, this.active & 0xff, 0]);
    if (fn === 5) {
      const sector = (a[0] << 8) | a[1];
      const offset = (a[2] << 8) | a[3];
      const mem = this.sectors.get(sector) ?? new Uint8Array(SIZE).fill(0xff);
      return ok(Array.from({ length: 16 }, (_, i) => mem[offset + i] ?? 0xff));
    }
    if (fn === 6) {
      this.pending = {
        sector: (a[0] << 8) | a[1],
        size: (a[4] << 8) | a[5],
        data: [],
      };
      return ok([]);
    }
    if (fn === 7) {
      this.pending!.data.push(...a.slice(0, 16));
      return ok([]);
    }
    if (fn === 8) {
      const w = this.pending!;
      this.pending = null;
      this.writes.push(w.sector);
      const data = Uint8Array.from(w.data.slice(0, w.size));
      if (this.store === "corrupt" || this.corruptOnce) {
        data[10] ^= 0xff;
        this.corruptOnce = false;
      }
      if (this.store !== "drop") this.sectors.set(w.sector, data);
      return ok([]);
    }
    this.reply([slot, 0xff, index, address, 2]);
  }
}
const hid = (m: Mouse) => m as unknown as LogiHid;
const edit = (sector: number, patch: ProfilePatch) =>
  ({ kind: "profile", sector, patch }) as const;

it("computes the CRC-16/CCITT-FALSE the profile memory uses", () => {
  expect(crc16(new TextEncoder().encode("123456789"))).toBe(0x29b1);
});
it("encodes and decodes the four-byte button entries", () => {
  const cases = [
    { type: "none" },
    { type: "mouse", code: 0x0008 },
    { type: "key", modifiers: 0x05, key: 0x1a },
    { type: "consumer", code: 0x00e2 },
    { type: "function", id: 0x03, data: 0 },
  ] as const;
  for (const c of cases) expect(decodeButton(encodeButton(c))).toEqual(c);
  expect(encodeButton({ type: "function", id: 3, data: 0 })).toEqual([
    0x90, 0x03, 0xff, 0x00,
  ]);
  expect(buttonLabel({ type: "key", modifiers: 0x05, key: 0x1a })).toBe(
    "Ctrl + Alt + W",
  );
  expect(decodeButton([0x00, 0x00, 0x10, 0x20]).type).toBe("other");
});
it("reads the profile list, DPI stages, buttons, names and checks every checksum", async () => {
  const m = new Mouse();
  const p = await readProfiles(hid(m));
  expect(p).toMatchObject({
    mode: "onboard",
    active: 1,
    size: SIZE,
    buttonCount: 5,
  });
  expect(
    p!.profiles.map((x) => [x.sector, x.name, x.enabled, x.valid, x.writable]),
  ).toEqual([
    [1, "Work", true, true, true],
    [2, "FPS", true, true, true],
    [3, "Off", false, true, true],
  ]);
  expect(p!.profiles[0].dpis).toEqual([400, 800, 1600, 3200, 6400]);
  expect(p!.profiles[0].buttons.map((b) => b.type)).toEqual([
    "mouse",
    "mouse",
    "mouse",
    "mouse",
    "other",
  ]);
  expect(m.opened).toBe(false);
});
it("rewrites one profile: only the edited bytes change and the checksum is recomputed", async () => {
  const m = new Mouse();
  const before = Uint8Array.from(m.sectors.get(1)!);
  const after = await applyProfile(
    hid(m),
    edit(1, {
      dpis: [800, 1200, 1600, 3200, 6400],
      defaultIndex: 2,
      rateMs: 2,
      buttons: [{ index: 3, action: { type: "function", id: 3, data: 0 } }],
    }),
    LIMITS,
  );
  expect(m.writes).toEqual([1]);
  const now = m.sectors.get(1)!;
  expect([...now.slice(3, 13)]).toEqual([
    0x20, 0x03, 0xb0, 0x04, 0x40, 0x06, 0x80, 0x0c, 0x00, 0x19,
  ]);
  expect([now[0], now[1], now[2]]).toEqual([2, 2, 3]);
  expect([...now.slice(44, 48)]).toEqual([0x90, 0x03, 0xff, 0x00]);
  // everything else, including the macro button and the name, is untouched
  const edited = new Set([
    0,
    1,
    ...Array.from({ length: 10 }, (_, i) => 3 + i),
    44,
    45,
    46,
    47,
    SIZE - 2,
    SIZE - 1,
  ]);
  for (let i = 0; i < SIZE; i++)
    if (!edited.has(i)) expect(now[i]).toBe(before[i]);
  expect((now[SIZE - 2] << 8) | now[SIZE - 1]).toBe(crc16(now, SIZE - 2));
  expect(after?.profiles[0]).toMatchObject({
    dpis: [800, 1200, 1600, 3200, 6400],
    defaultIndex: 2,
    rateMs: 2,
  });
  expect(after?.profiles[0].buttons[3]).toEqual({
    type: "function",
    id: 3,
    data: 0,
  });
  expect(after?.profiles[1].name).toBe("FPS");
});
it("refuses what it cannot do safely before writing anything", async () => {
  const m = new Mouse();
  const reject = (c: ReturnType<typeof edit>, text: string) =>
    expect(applyProfile(hid(m), c, LIMITS)).rejects.toThrow(text);
  await reject(edit(1, { dpis: [800, 1234, 1600, 3200, 6400] }), "not offered");
  await reject(edit(1, { dpis: [800] }), "Five DPI");
  await reject(edit(1, { defaultIndex: 5 }), "1 to 5");
  await reject(edit(1, { rateMs: 3 }), "not offered for profiles");
  await reject(
    edit(1, { buttons: [{ index: 9, action: { type: "none" } }] }),
    "does not exist",
  );
  await reject(
    edit(1, { buttons: [{ index: 4, action: { type: "none" } }] }),
    "macro",
  );
  await reject(edit(7, { defaultIndex: 1 }), "does not exist");
  await reject(
    edit(1, { dpis: [400, 800, 1600, 3200, 6400] }),
    "Nothing would change",
  );
  m.sectors.set(2, profile({ name: "FPS", badCrc: true }));
  await reject(edit(2, { defaultIndex: 1 }), "checksum is wrong");
  expect(m.writes).toEqual([]);
});
it("puts the old profile back when the mouse does not store the new one", async () => {
  const m = new Mouse();
  const before = Uint8Array.from(m.sectors.get(1)!);
  m.corruptOnce = true; // the first write goes wrong, the restore is clean
  await expect(
    applyProfile(hid(m), edit(1, { defaultIndex: 3 }), LIMITS),
  ).rejects.toThrow("earlier profile was restored");
  expect([...m.sectors.get(1)!]).toEqual([...before]);
  expect(m.writes).toEqual([1, 1]);
  const n = new Mouse();
  n.store = "corrupt";
  await expect(
    applyProfile(hid(n), edit(1, { defaultIndex: 3 }), LIMITS),
  ).rejects.toThrow("could not be restored");
  const d = new Mouse();
  d.store = "drop";
  await expect(
    applyProfile(hid(d), edit(1, { defaultIndex: 3 }), LIMITS),
  ).rejects.toThrow("earlier profile was restored");
});
it("switches the active profile in onboard mode and confirms it by reading", async () => {
  const m = new Mouse();
  m.mode = 2; // host mode
  const a = await applyProfile(
    hid(m),
    { kind: "activeProfile", sector: 2 },
    LIMITS,
  );
  expect(m.mode).toBe(1);
  expect(m.active).toBe(2);
  expect(a).toMatchObject({ mode: "onboard", active: 2 });
  await expect(
    applyProfile(hid(m), { kind: "activeProfile", sector: 3 }, LIMITS),
  ).rejects.toThrow("switched off");
  m.ignoreActive = true;
  await expect(
    applyProfile(hid(m), { kind: "activeProfile", sector: 1 }, LIMITS),
  ).rejects.toThrow("did not confirm");
});

/** The mouse whose profile was read from a physical G102 LIGHTSYNC. */
function g102() {
  const m = new Mouse();
  m.productId = 0xc092;
  const list = new Uint8Array(SIZE).fill(0xff);
  list.set([0, 1, 1]);
  m.sectors = new Map([
    [0, list],
    [1, Uint8Array.from(g102Profile())],
  ]);
  return m;
}
const OFF = Array(11).fill(0);
const light = (effect: number[]) => ({ kind: "lighting", effect }) as const;

it("reads the profile of a physical G102 and accepts its checksum", async () => {
  const p = await readProfiles(hid(g102()));
  expect(p!.profiles).toHaveLength(1);
  expect(p!.profiles[0]).toMatchObject({
    sector: 1,
    valid: true,
    writable: true,
    rateMs: 1,
    dpis: [400, 800, 1600, 3200, 0],
  });
});
it("G102: stores Off in both lighting entries of the active profile and touches nothing else", async () => {
  const m = g102();
  const before = Uint8Array.from(m.sectors.get(1)!);
  await applyProfile(hid(m), light(OFF), LIMITS);
  const now = m.sectors.get(1)!;
  expect(m.writes).toEqual([1]);
  expect([...now.slice(208, 230)]).toEqual(Array(22).fill(0));
  for (let i = 0; i < SIZE - 2; i++)
    if (i < 208 || i >= 230) expect(now[i]).toBe(before[i]);
  expect((now[SIZE - 2] << 8) | now[SIZE - 1]).toBe(crc16(now, SIZE - 2));
  // Already stored: the memory is not written a second time.
  await applyProfile(hid(m), light(OFF), LIMITS);
  expect(m.writes).toEqual([1]);
});
it("G102: refuses to store lighting it should not, and restores a profile that was stored wrongly", async () => {
  const refuse = async (m: Mouse, effect: number[], text: string) => {
    await expect(applyProfile(hid(m), light(effect), LIMITS)).rejects.toThrow(
      text,
    );
    expect(m.writes).toEqual([]);
  };
  await refuse(new Mouse(), OFF, "cannot store lighting"); // another model
  await refuse(g102(), [0, 0, 0], "cannot store lighting");
  const host = g102();
  host.active = 0;
  await refuse(host, OFF, "Switch Onboard memory on first");
  const rom = g102();
  rom.sectors.get(0)!.set([1, 1, 1]);
  rom.active = 0x101;
  await refuse(rom, OFF, "read-only");
  const bad = g102();
  bad.sectors.get(1)![254] ^= 0xff;
  await refuse(bad, OFF, "checksum is wrong");
  const m = g102();
  m.corruptOnce = true;
  await expect(applyProfile(hid(m), light(OFF), LIMITS)).rejects.toThrow(
    "earlier profile was restored",
  );
  expect([...m.sectors.get(1)!]).toEqual(g102Profile());
});
