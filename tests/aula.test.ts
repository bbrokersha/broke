import { describe, expect, it } from "vitest";
import {
  AULA_F75_EFFECTS,
  applyAulaF75,
  aulaF75Interface,
  isAulaF75,
  readAulaF75,
  type AulaF75Hid,
} from "@/services/hardware/aulaF75";
import {
  AULA_HE_KEYS,
  applyAulaHe,
  aulaHeInterface,
  isAulaHe,
  readAulaHe,
  type AulaHeHid,
} from "@/services/hardware/aulaHe";
import {
  applyAulaHero84,
  aulaHero84Interface,
  isAulaHero84,
  readAulaHero84,
  summarizeHero84,
  type AulaHero84Hid,
  type AulaHero84State,
} from "@/services/hardware/aulaHero84";
import {
  AULA_HERO84_FACTORY,
  MACRO_KEY,
  MACRO_MODIFIER,
  encodeMacros,
  macroAction,
  readAulaHero84Keymap,
  remapAulaHero84,
  resetAulaHero84Layer,
  saveAulaHero84Macros,
  setAulaHero84Advanced,
  dksCodes,
  type AulaHero84Macro,
} from "@/services/hardware/aulaHero84Keymap";
import { viaInterface } from "@/services/hardware/via";
import { sinoProductFor } from "@/services/hardware/sinowealth";
import { isRedragonM690 } from "@/services/hardware/redragonM690";

/**
 * An F75 as AulaToolkit (db2f419, g5kb.ts / g5kbDriver.ts) describes it:
 * feature report 6, a read echoes cmd | 0x80, the LED page has 5A A5 at 0x7E.
 */
class F75 implements AulaF75Hid {
  vendorId = 0x258a;
  productId = 0x010c;
  productName = "AULA F75";
  opened = false;
  collections = [
    { usagePage: 0x0001, usage: 0x0006 },
    {
      usagePage: 0xff00,
      usage: 0x0001,
      featureReports: [
        { reportId: 6, items: [{ reportSize: 8, reportCount: 519 }] },
      ],
    },
  ];
  identity = [3, 0, 0, 0, 0, 0xcd];
  page = new Uint8Array(128);
  writes: Uint8Array[] = [];
  /** Put the report id in front of answers, as some systems do. */
  withId = true;
  /** Take writes without keeping them. */
  ignore = false;
  private reply = new Uint8Array(519);
  constructor() {
    this.page[10] = 3; // Respire, slot 1
    this.page[0x3a + 2] = 6;
    this.page[0x3b + 2] = (2 << 4) | 7;
    this.page[0x3a] = 9;
    this.page[0x7e] = 0x5a;
    this.page[0x7f] = 0xa5;
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    expect(id).toBe(6);
    expect(data.length).toBe(519);
    const [cmd, sub, , total, index, lo, hi] = data;
    expect([total, index]).toEqual([1, 0]);
    const size = lo | (hi << 8);
    this.reply = new Uint8Array(519);
    this.reply.set(data.subarray(0, 7));
    if (cmd === 0x82 && sub === 1) this.reply.set(this.identity, 7);
    else if (cmd === 0x84) this.reply.set(this.page, 7);
    else if (cmd === 0x04) {
      expect(size).toBe(128);
      this.writes.push(data.slice(7, 7 + size));
      if (!this.ignore) this.page = data.slice(7, 7 + size);
    } else throw new Error(`unexpected ${cmd.toString(16)}`);
  }
  async receiveFeatureReport(id: number) {
    const out = this.withId
      ? Uint8Array.from([id, ...this.reply])
      : this.reply.slice();
    return new DataView(out.buffer);
  }
}

describe("AULA F75", () => {
  it("matches the cable id and the 0xFF00 report-6 interface only", () => {
    const k = new F75();
    expect(isAulaF75(k)).toBe(true);
    expect(aulaF75Interface(k)).toBe(true);
    expect(isAulaF75({ vendorId: 0x3554, productId: 0xfa09 })).toBe(false);
    expect(
      aulaF75Interface({ ...k, collections: [k.collections[0]] } as F75),
    ).toBe(false);
    // Not taken by the SinoWealth mouse drivers.
    expect(sinoProductFor(k)).toBeFalsy();
    expect(isRedragonM690(k)).toBe(false);
  });

  it("reads the active effect with its own slot, with or without the id", async () => {
    for (const withId of [true, false]) {
      const k = new F75();
      k.withId = withId;
      expect(await readAulaF75(k, 0)).toEqual({
        name: "AULA F75",
        effect: 1,
        brightness: 6,
        speed: 2,
      });
      expect(k.opened).toBe(false);
    }
  });

  it("refuses another keyboard on the same id", async () => {
    const k = new F75();
    k.identity = [3, 0, 0, 0, 0, 0x10];
    await expect(
      applyAulaF75(k, { kind: "brightness", value: 2 }, 0),
    ).rejects.toThrow(/not an F75/);
    expect(k.writes).toHaveLength(0);
  });

  it("never writes a page without its signature", async () => {
    const k = new F75();
    k.page[0x7e] = 0;
    await expect(
      applyAulaF75(k, { kind: "speed", value: 1 }, 0),
    ).rejects.toThrow(/unexpected lighting page/);
    expect(k.writes).toHaveLength(0);
  });

  it("changes one byte of the page and keeps the rest", async () => {
    const k = new F75();
    const before = k.page.slice();
    const s = await applyAulaF75(k, { kind: "brightness", value: 4 }, 0);
    expect(s.brightness).toBe(4);
    const diff = [...k.page].flatMap((v, i) => (v !== before[i] ? [i] : []));
    expect(diff).toEqual([0x3a + 2]);

    const t = await applyAulaF75(k, { kind: "speed", value: 4 }, 0);
    expect(t.speed).toBe(4);
    // The colour nibble (7 = cycle) stays.
    expect(k.page[0x3b + 2]).toBe((4 << 4) | 7);

    const off = AULA_F75_EFFECTS.findIndex((e) => e.name === "Off");
    const u = await applyAulaF75(k, { kind: "effect", value: off }, 0);
    expect(k.page[10]).toBe(0);
    expect(u.effect).toBe(off);
  });

  it("checks ranges and reports a write that did not hold", async () => {
    const k = new F75();
    await expect(
      applyAulaF75(k, { kind: "brightness", value: 10 }, 0),
    ).rejects.toThrow(/0 to 9/);
    await expect(
      applyAulaF75(k, { kind: "speed", value: 5 }, 0),
    ).rejects.toThrow(/0 to 4/);
    k.ignore = true;
    await expect(
      applyAulaF75(k, { kind: "brightness", value: 1 }, 0),
    ).rejects.toThrow(/did not confirm/);
  });
});

/**
 * A MINI 60 HE PRO as OpenAula (fc3a920) describes it: 32-byte output
 * report 0, input report 55 cmd, data from byte 8, chunks of 24.
 */
class He extends EventTarget implements AulaHeHid {
  vendorId = 0x0c45;
  productName = "AULA MINI 60 HE PRO";
  opened = false;
  collections = [
    { usagePage: 0x0001, usage: 0x0006 },
    { usagePage: 0xff68, usage: 0x0061 },
  ];
  blocks: Record<number, Uint8Array> = {
    16: new Uint8Array(56),
    17: new Uint8Array(64),
    19: Uint8Array.from([
      12, 255, 255, 255, 255, 0, 0, 0, 0, 5, 3, 0, 0, 0, 0xaa, 0x55,
    ]),
    23: new Uint8Array(1008),
  };
  packets: Uint8Array[] = [];
  /** Commands whose writes are not kept. */
  ignore = new Set<number>();
  /** Requests answered with silence before the next one is answered. */
  drop = 0;
  private incoming = new Map<number, Uint8Array>();
  constructor(public productId = 0x80b2) {
    super();
    this.blocks[16].set([0x52, 1], 8); // firmware 1.52
    this.blocks[17][5] = 6; // 4000 Hz
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    expect(data.length).toBe(32);
    expect(data[0]).toBe(0xaa);
    this.packets.push(data.slice());
    if (this.drop > 0) {
      this.drop--;
      return;
    }
    const [, cmd, length, lo, hi, , last] = data;
    const addr = lo | (hi << 8);
    const get = cmd < 32 ? cmd : cmd - 16;
    const block = this.blocks[get];
    expect(addr % 24).toBe(0);
    expect(last).toBe(addr + length >= block.length ? 1 : 0);
    expect(length).toBe(Math.min(24, block.length - addr));
    if (cmd >= 32) {
      const buf = this.incoming.get(cmd) ?? new Uint8Array(block.length);
      buf.set(data.subarray(8, 8 + length), addr);
      this.incoming.set(cmd, buf);
      if (last) {
        if (!this.ignore.has(cmd)) this.blocks[get] = buf;
        this.incoming.delete(cmd);
      }
    }
    const r = new Uint8Array(32);
    r.set([0x55, cmd, length, lo, hi]);
    if (cmd < 32) r.set(block.subarray(addr, addr + length), 8);
    const event = new Event("inputreport") as Event & { data: DataView };
    event.data = new DataView(r.buffer);
    queueMicrotask(() => this.dispatchEvent(event));
  }
}

const centi = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);

describe("AULA MINI 60 HE PRO", () => {
  it("matches the two cable ids on the 0xFF68 interface, not the receiver", () => {
    expect(isAulaHe(new He(0x80a2))).toBe(true);
    expect(isAulaHe(new He(0x80b2))).toBe(true);
    expect(isAulaHe({ vendorId: 0x0c45, productId: 0xfefe })).toBe(false);
    expect(aulaHeInterface(new He())).toBe(true);
    expect(AULA_HE_KEYS).toHaveLength(61);
    expect(new Set(AULA_HE_KEYS).size).toBe(61);
  });

  it("reads info, polling, lighting and the magnetic block in chunks", async () => {
    const k = new He();
    const s = await readAulaHe(k, 50);
    expect(s).toEqual({
      firmware: "1.52",
      hertz: 4000,
      effect: 12,
      color: [255, 255, 255],
      actuation: 0,
      rapidTrigger: false,
      press: 0,
      release: 0,
    });
    // 1008 bytes = 42 chunks of 24.
    expect(k.packets.filter((p) => p[1] === 23)).toHaveLength(42);
    expect(k.opened).toBe(false);
  });

  it("sends a request again when the keyboard stays silent", async () => {
    const k = new He();
    k.drop = 2;
    expect((await readAulaHe(k, 20)).hertz).toBe(4000);
    k.drop = 3;
    await expect(readAulaHe(k, 20)).rejects.toThrow(/did not answer/);
  });

  it("sets actuation on the 61 keys only and reads it back", async () => {
    const k = new He();
    const s = await applyAulaHe(k, { kind: "actuation", value: 120 }, 50);
    expect(s.actuation).toBe(120);
    const rt = k.blocks[23];
    for (let slot = 0; slot < 126; slot++) {
      const key = AULA_HE_KEYS.includes(slot);
      expect(rt[slot * 8]).toBe(key ? 1 : 0);
      expect(centi(rt, slot * 8 + 2)).toBe(key ? 120 : 0);
    }
  });

  it("sets rapid trigger with both sensitivities, then resets to defaults", async () => {
    const k = new He();
    const s = await applyAulaHe(
      k,
      { kind: "rapidTrigger", on: true, press: 15, release: 30 },
      50,
    );
    expect([s.rapidTrigger, s.press, s.release]).toEqual([true, 15, 30]);
    const o = AULA_HE_KEYS[5] * 8;
    expect(k.blocks[23][o + 1] & 2).toBe(2);
    expect(centi(k.blocks[23], o + 4)).toBe(15);
    expect(centi(k.blocks[23], o + 6)).toBe(30);

    const d = await applyAulaHe(k, { kind: "default" }, 50);
    expect(d.actuation).toBe(0);
    expect(k.blocks[23].every((v) => v === 0)).toBe(true);
  });

  it("reports keys that differ", async () => {
    const k = new He();
    k.blocks[23][AULA_HE_KEYS[0] * 8 + 2] = 50;
    const s = await readAulaHe(k, 50);
    expect(s.actuation).toBeNull();
    expect(s.rapidTrigger).toBe(false);
  });

  it("changes polling and lighting and refuses what did not hold", async () => {
    const k = new He();
    expect(
      (await applyAulaHe(k, { kind: "hertz", value: 1000 }, 50)).hertz,
    ).toBe(1000);
    expect(k.blocks[17][5]).toBe(4);
    const s = await applyAulaHe(
      k,
      { kind: "lighting", effect: 1, color: [255, 0, 0] },
      50,
    );
    expect([s.effect, ...s.color]).toEqual([1, 255, 0, 0]);
    // The rest of the lighting block (brightness, speed, signature) stays.
    expect([...k.blocks[19].subarray(9)]).toEqual([5, 3, 0, 0, 0, 0xaa, 0x55]);

    k.ignore.add(39);
    await expect(
      applyAulaHe(k, { kind: "actuation", value: 200 }, 50),
    ).rejects.toThrow(/did not confirm/);
    await expect(
      applyAulaHe(k, { kind: "actuation", value: 7 }, 50),
    ).rejects.toThrow(/0.10 to 4.00/);
    await expect(
      applyAulaHe(k, { kind: "hertz", value: 300 }, 50),
    ).rejects.toThrow(/not offered/);
  });
});

/**
 * A HERO84 HE as AULA's web driver talks to it (OpenAula 87446a8:
 * docs/hub-aulacn-protocol.md, hero68/codec.ts, hero68Encoder.ts): report
 * 9, 63 bytes, checksum in the last byte, replies with the same command and
 * zone, data from byte 6. Key records are kept as their bytes after the id.
 */
const check = (b: Uint8Array) =>
  (0xff - ((9 + b.subarray(0, 62).reduce((a, v) => a + v, 0)) & 0xff)) & 0xff;
const HERO84_KEYS = [
  ...Array.from({ length: 77 }, (_, i) => i + 1),
  95,
  98,
  99,
  100,
  101,
  102,
  103,
];
const BLOCKS: Record<number, { size: number; read: boolean }> = {
  0x13: { size: 5, read: false },
  0x93: { size: 5, read: true },
  0x19: { size: 8, read: false },
  0x99: { size: 8, read: true },
  0x16: { size: 8, read: false },
  0x96: { size: 8, read: true },
  0x15: { size: 3, read: false },
  0x95: { size: 3, read: true },
  0x06: { size: 5, read: false },
  0x86: { size: 5, read: true },
};
const all = (s: AulaHero84State) => summarizeHero84(s.travel!);
class Hero84 extends EventTarget implements AulaHero84Hid {
  vendorId = 0x372e;
  productName = "HERO 84 HE";
  opened = false;
  collections = [
    { usagePage: 0x0001, usage: 0x0006 },
    { usagePage: 0xff60, usage: 0x0061 },
  ];
  uuid = [0x11, 0, 0, 0, 0, 0x05];
  unit = 10;
  rtUnit = 10;
  profile = 0;
  zones: Record<number, number[]> = {
    17: [0],
    21: [0],
    23: [0],
    24: [1],
    25: [1],
    1: [3, 0x17, 255, 0, 0, 20, 2],
    6: [1, 0, 0, 0, 255, 4, 2],
  };
  keys: Record<number, Map<number, number[]>> = {
    0x13: new Map(HERO84_KEYS.map((k) => [k, [0, 150, 1]])),
    0x19: new Map(HERO84_KEYS.map((k) => [k, [0, 0, 0, 0, 0, 1]])),
    0x16: new Map(HERO84_KEYS.map((k) => [k, [0, 0, 0, 0, 1, 0]])),
    0x15: new Map(HERO84_KEYS.map((k) => [k, [8]])),
    0x06: new Map(HERO84_KEYS.map((k) => [k, [0, 0, 0]])),
  };
  /** Action per key, layers 0–2 (03 / 83). */
  layers = [0, 1, 2].map(
    () => new Map(HERO84_KEYS.map((k) => [k, AULA_HERO84_FACTORY[k]])),
  );
  /** Macro storage as 85 reads it and 05 writes it; erased is FF. */
  flash = new Array<number>(512).fill(0xff);
  /** No answer to 85, as AULA's HERO driver never sends it. */
  macroSilent = false;
  /** Advanced keys per layer (12 / 92): type and the bytes after byte 5. */
  advanced = [0, 1, 2].map(
    () => new Map<number, { type: number; data: number[] }>(),
  );
  advancedSilent = false;
  writes: number[][] = [];
  /** Zones and commands whose writes are not kept. */
  ignore = new Set<number>();
  corrupt = false;
  /** Firmware 0x0222 as [low, high] (82 / 2). */
  firmware: number[] | null = [0x22, 0x02];
  /** Profile names as 9A answers them; 255 is unnamed. */
  names = [[255], [255], [255]];
  constructor(public productId = 0x103e) {
    super();
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(9);
    expect(data.length).toBe(63);
    expect(data[62]).toBe(check(data));
    const [cmd, zone, , total, idx, length] = data;
    if (![0x05, 0x85, 0x06].includes(cmd)) expect(total).toBe(1);
    expect(idx).toBeLessThan(total);
    const body = Array.from(data.subarray(6, 6 + length));
    const r = new Uint8Array(63);
    r.set([cmd, zone, 0, 1, 0]);
    const reply = (bytes: number[]) => {
      r[5] = bytes.length;
      r.set(bytes, 6);
    };
    if (cmd === 0x82 && zone === 1) reply(this.uuid);
    else if (cmd === 0x82 && zone === 8) reply([this.unit]);
    else if (cmd === 0x82 && zone === 6) reply([this.rtUnit]);
    else if (cmd === 0x82 && zone === 2) {
      if (!this.firmware) return;
      reply(this.firmware);
    } else if (cmd === 0x9a) reply(this.names[zone]);
    else if (cmd === 0x1a) {
      this.writes.push([cmd, zone, length, ...body.slice(0, body[0] + 1)]);
      if (!this.ignore.has(cmd)) this.names[zone] = body.slice(0, body[0] + 1);
    } else if (cmd === 0x90) reply([this.profile]);
    else if (cmd === 0x10) {
      this.writes.push([cmd, ...body]);
      if (!this.ignore.has(cmd)) this.profile = body[0];
    } else if (cmd === 0x84) reply(this.zones[zone]);
    else if (cmd === 0x04) {
      this.writes.push([cmd, zone, ...body]);
      if (!this.ignore.has(zone)) this.zones[zone] = body;
    } else if (BLOCKS[cmd]?.read) {
      const map = this.keys[cmd & 0x7f];
      const out: number[] = [];
      for (let i = 0; i < length; i += 2) {
        const key = (body[i] << 8) | body[i + 1];
        out.push(body[i], body[i + 1], ...map.get(key)!);
      }
      reply(out);
    } else if (BLOCKS[cmd]) {
      const { size } = BLOCKS[cmd];
      expect(length % size).toBe(0);
      this.writes.push(
        cmd === 0x06 ? [cmd, total, idx, ...body] : [cmd, ...body],
      );
      for (let i = 0; i < length; i += size)
        if (!this.ignore.has(cmd))
          this.keys[cmd].set(
            (body[i] << 8) | body[i + 1],
            body.slice(i + 2, i + size),
          );
    } else if (cmd === 0x83) {
      expect(length).toBeLessThanOrEqual(18);
      const out: number[] = [];
      for (let i = 0; i < length; i += 2) {
        const a = this.layers[zone].get((body[i] << 8) | body[i + 1])!;
        out.push(body[i], body[i + 1], a >>> 24, (a >> 16) & 255);
        out.push((a >> 8) & 255, a & 255);
      }
      reply(out);
    } else if (cmd === 0x11) {
      this.writes.push([cmd, zone, ...body]);
      if (!this.ignore.has(cmd))
        for (const p of HERO84_KEYS)
          this.layers[zone].set(p, AULA_HERO84_FACTORY[p]);
      reply([]);
    } else if (cmd === 0x03) {
      expect(length % 6).toBe(0);
      expect(length).toBeLessThanOrEqual(54);
      this.writes.push([cmd, zone, ...body]);
      for (let i = 0; i < length; i += 6) {
        const [h, l, a, b, c, d] = body.slice(i, i + 6);
        if (!this.ignore.has(cmd))
          this.layers[zone].set(
            (h << 8) | l,
            ((a << 24) | (b << 16) | (c << 8) | d) >>> 0,
          );
      }
    } else if (cmd === 0x85) {
      if (this.macroSilent) return;
      reply(this.flash.slice(idx * 56, idx * 56 + length));
    } else if (cmd === 0x05) {
      this.writes.push([cmd, total, idx, ...body]);
      if (!this.ignore.has(cmd)) {
        if (idx === 0) this.flash.fill(0xff);
        this.flash.splice(idx * 56, length, ...body);
      }
    } else if (cmd === 0x92) {
      if (this.advancedSilent) return;
      const map = this.advanced[zone];
      if (length === 0)
        reply([...map.keys()].flatMap((p) => [p >> 8, p & 255]));
      else {
        const a = map.get((body[0] << 8) | body[1]);
        r[2] = a?.type ?? 0;
        reply(a?.data ?? []);
      }
    } else if (cmd === 0x12) {
      const type = data[2];
      // MT is declared as 11 bytes; the firmware takes its fixed 12.
      const raw = Array.from(data.subarray(6, 6 + (type === 2 ? 12 : length)));
      this.writes.push([cmd, zone, type, length, ...raw]);
      const map = this.advanced[zone];
      if (!this.ignore.has(cmd)) {
        if (type === 0) map.delete((raw[0] << 8) | raw[1]);
        else if (type === 4)
          for (const at of [1, 3])
            map.set((raw[at] << 8) | raw[at + 1], { type, data: raw });
        else map.set((raw[0] << 8) | raw[1], { type, data: raw });
      }
    } else throw new Error(`unexpected ${cmd}`);
    r[62] = check(r) ^ (this.corrupt ? 1 : 0);
    const event = new Event("inputreport") as Event & {
      reportId: number;
      data: DataView;
    };
    event.reportId = 9;
    event.data = new DataView(r.buffer);
    queueMicrotask(() => this.dispatchEvent(event));
  }
}

describe("AULA HERO84 HE", () => {
  it("matches its ids on the VIA-shaped interface", () => {
    const k = new Hero84();
    expect(isAulaHero84(k)).toBe(true);
    expect(aulaHero84Interface(k)).toBe(true);
    // Same usage as VIA: the app must route it to its own panel.
    expect(viaInterface(k)).toBe(true);
    expect(isAulaHero84({ vendorId: 0x372e, productId: 0x2000 })).toBe(false);
  });

  it("reads every setting of all 84 keys without writing", async () => {
    const k = new Hero84();
    const s = await readAulaHero84(k, 50);
    expect(s.travel).toMatchObject({ unit: 10, rtUnit: 10 });
    expect(Object.keys(s.travel!.keys)).toHaveLength(84);
    expect(all(s)).toEqual({
      actuation: 1500,
      rtMode: 0,
      press: 0,
      release: 0,
      deadOn: false,
      deadTop: 0,
      deadBottom: 0,
      switchId: 8,
    });
    expect(s).toMatchObject({
      profile: 0,
      hertz: 1000,
      mac: false,
      winLock: false,
      combo: true,
      autoCalibration: true,
      keys: {
        effect: 3,
        multicolor: true,
        color: [255, 0, 0],
        brightness: 20,
        speed: 2,
      },
      side: {
        effect: 1,
        multicolor: false,
        color: [0, 0, 255],
        brightness: 4,
        speed: 2,
      },
    });
    expect(k.writes).toEqual([]);
    expect(k.opened).toBe(false);
  });

  it("shows keys that differ as unknown", async () => {
    const k = new Hero84();
    k.keys[0x13].set(103, [0, 200, 1]);
    k.keys[0x19].set(1, [2, 0, 20, 0, 30, 1]);
    const s = await readAulaHero84(k, 50);
    expect(all(s).actuation).toBeNull();
    expect(all(s).rtMode).toBeNull();
    expect(all(s).press).toBeNull();
  });

  it("hides travel and refuses travel writes on an unknown unit", async () => {
    const k = new Hero84();
    k.unit = 1;
    expect((await readAulaHero84(k, 50)).travel).toBeNull();
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 1200 }, 50),
    ).rejects.toThrow(/travel unit/);
    expect(k.writes).toEqual([]);
  });

  it("sets actuation on all keys, 11 per report, and reads it back", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(k, { kind: "actuation", value: 1200 }, 50);
    expect(all(s).actuation).toBe(1200);
    const sent = k.writes.filter((w) => w[0] === 0x13);
    expect(sent).toHaveLength(8);
    expect(sent[0].slice(0, 11)).toEqual([
      0x13, 0, 1, 0, 120, 1, 0, 2, 0, 120, 1,
    ]);
    expect([...k.keys[0x13].values()].every((r) => r[1] === 120)).toBe(true);
  });

  it("takes 5 µm steps when the keyboard counts in 5 µm", async () => {
    const k = new Hero84();
    k.unit = 5;
    const s = await applyAulaHero84(k, { kind: "actuation", value: 1205 }, 50);
    expect(all(s).actuation).toBe(1205);
    expect(k.keys[0x13].get(1)).toEqual([0, 241, 1]);
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 1203 }, 50),
    ).rejects.toThrow(/steps/);
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 50 }, 50),
    ).rejects.toThrow(/0.10 to 3.40/);
  });

  it("sets rapid trigger modes and writes zero sensitivity when off", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(
      k,
      { kind: "rapidTrigger", mode: 2, press: 150, release: 200 },
      50,
    );
    expect(all(s)).toMatchObject({ rtMode: 2, press: 150, release: 200 });
    expect(k.keys[0x19].get(103)).toEqual([2, 0, 20, 0, 15, 1]);
    expect(k.writes.filter((w) => w[0] === 0x19)).toHaveLength(14);
    const t = await applyAulaHero84(
      k,
      { kind: "rapidTrigger", mode: 0, press: 150, release: 200 },
      50,
    );
    expect(all(t)).toMatchObject({ rtMode: 0, press: 0, release: 0 });
    await expect(
      applyAulaHero84(
        k,
        { kind: "rapidTrigger", mode: 1, press: 0, release: 200 },
        50,
      ),
    ).rejects.toThrow(/Sensitivity/);
  });

  it("sets dead zones and enables them", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(
      k,
      { kind: "deadZone", enabled: true, top: 100, bottom: 200 },
      50,
    );
    expect(all(s)).toMatchObject({
      deadOn: true,
      deadTop: 100,
      deadBottom: 200,
    });
    expect(k.keys[0x16].get(50)).toEqual([0, 10, 0, 20, 1, 1]);
    await expect(
      applyAulaHero84(
        k,
        { kind: "deadZone", enabled: true, top: 600, bottom: 0 },
        50,
      ),
    ).rejects.toThrow(/0.50/);
    // The firmware keeps the top at 0.05 mm or more while dead zones are on.
    await expect(
      applyAulaHero84(
        k,
        { kind: "deadZone", enabled: true, top: 0, bottom: 0 },
        50,
      ),
    ).rejects.toThrow(/0.05/);
    const off = await applyAulaHero84(
      k,
      { kind: "deadZone", enabled: false, top: 0, bottom: 0 },
      50,
    );
    expect(all(off).deadOn).toBe(false);
    expect(k.keys[0x16].get(50)).toEqual([0, 0, 0, 0, 1, 0]);
  });

  it("sets only the keys picked and leaves the rest", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(
      k,
      { kind: "actuation", value: 400, keys: [30, 43, 44, 45] },
      50,
    );
    expect(k.writes).toEqual([
      [
        0x13, 0, 30, 0, 40, 1, 0, 43, 0, 40, 1, 0, 44, 0, 40, 1, 0, 45, 0, 40,
        1,
      ],
    ]);
    expect(summarizeHero84(s.travel!, [30, 43, 44, 45]).actuation).toBe(400);
    expect(all(s).actuation).toBeNull();
    expect(s.travel!.keys[1].actuation).toBe(1500);
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 400, keys: [78] }, 50),
    ).rejects.toThrow(/Pick/);
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 400, keys: [] }, 50),
    ).rejects.toThrow(/Pick/);
  });

  it("changes the switch first, then rewrites the key's settings", async () => {
    const k = new Hero84();
    k.keys[0x19].set(56, [1, 0, 20, 0, 20, 1]);
    const s = await applyAulaHero84(
      k,
      { kind: "switch", value: 15, keys: [56, 57] },
      50,
    );
    expect(k.writes.map((w) => w[0])).toEqual([0x15, 0x13, 0x19, 0x16]);
    expect(k.writes[0]).toEqual([0x15, 0, 56, 15, 0, 57, 15]);
    // The other settings go back as they were.
    expect(k.keys[0x19].get(56)).toEqual([1, 0, 20, 0, 20, 1]);
    expect(summarizeHero84(s.travel!, [56, 57]).switchId).toBe(15);
    expect(s.travel!.keys[58].switchId).toBe(8);
    await expect(
      applyAulaHero84(k, { kind: "switch", value: 99 }, 50),
    ).rejects.toThrow(/not offered/);
  });

  it("sets polling with the level numbers of AULA's HERO driver", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(k, { kind: "polling", value: 8000 }, 50);
    expect(s.hertz).toBe(8000);
    await applyAulaHero84(k, { kind: "polling", value: 125 }, 50);
    expect(k.writes).toEqual([
      [4, 23, 4],
      [4, 23, 3],
    ]);
    await expect(
      applyAulaHero84(k, { kind: "polling", value: 300 }, 50),
    ).rejects.toThrow(/not offered/);
    k.zones[23] = [9];
    expect((await readAulaHero84(k, 50)).hertz).toBeNull();
  });

  it("switches profile and reads it back", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(k, { kind: "profile", value: 2 }, 50);
    expect(s.profile).toBe(2);
    expect(k.writes).toEqual([[0x10, 2]]);
    await expect(
      applyAulaHero84(k, { kind: "profile", value: 3 }, 50),
    ).rejects.toThrow(/1 to 3/);
  });

  it("writes lighting, keeping the key effect direction", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(
      k,
      {
        kind: "keys",
        value: {
          effect: 2,
          multicolor: false,
          color: [0, 255, 0],
          brightness: 10,
          speed: 4,
        },
      },
      50,
    );
    expect(k.zones[1]).toEqual([2, 0x10, 0, 255, 0, 10, 4]);
    expect(s.keys.multicolor).toBe(false);
    await applyAulaHero84(
      k,
      {
        kind: "side",
        value: {
          effect: 4,
          multicolor: false,
          color: [9, 8, 7],
          brightness: 3,
          speed: 1,
        },
      },
      50,
    );
    expect(k.zones[6]).toEqual([4, 0, 9, 8, 7, 3, 1]);
    await expect(
      applyAulaHero84(
        k,
        {
          kind: "side",
          value: {
            effect: 1,
            multicolor: false,
            color: [0, 0, 0],
            brightness: 5,
            speed: 0,
          },
        },
        50,
      ),
    ).rejects.toThrow(/Brightness/);
  });

  it("colours single keys only under Per-key Color and reads them back", async () => {
    const k = new Hero84();
    const s = await readAulaHero84(k, 50);
    expect(s.colors).toBeNull();
    expect(k.writes).toEqual([]);
    await expect(
      applyAulaHero84(k, { kind: "colors", value: { 1: [255, 0, 0] } }, 50),
    ).rejects.toThrow(/Per-key Color first/);
    k.zones[1] = [19, 0, 255, 0, 0, 20, 2];
    const lit = await readAulaHero84(k, 50);
    expect(lit.colors![1]).toEqual([0, 0, 0]);
    expect(Object.keys(lit.colors!)).toHaveLength(84);
    const one = await applyAulaHero84(
      k,
      { kind: "colors", value: { 1: [255, 16, 0], 30: [0, 0, 255] } },
      50,
    );
    expect(k.writes).toEqual([
      [0x06, 1, 0, 0, 1, 255, 16, 0, 0, 30, 0, 0, 255],
    ]);
    expect(one.colors![1]).toEqual([255, 16, 0]);
    expect(one.colors![30]).toEqual([0, 0, 255]);
    k.writes = [];
    const every = Object.fromEntries(
      HERO84_KEYS.map((p) => [p, [1, 2, 3] as [number, number, number]]),
    );
    await applyAulaHero84(k, { kind: "colors", value: every }, 50);
    expect(k.writes.map((w) => [w[1], w[2], (w.length - 3) / 5])).toEqual([
      [8, 0, 11],
      [8, 1, 11],
      [8, 2, 11],
      [8, 3, 11],
      [8, 4, 11],
      [8, 5, 11],
      [8, 6, 11],
      [8, 7, 7],
    ]);
    k.writes = [];
    await expect(
      applyAulaHero84(k, { kind: "colors", value: { 1: [256, 0, 0] } }, 50),
    ).rejects.toThrow(/0 to 255/);
    await expect(
      applyAulaHero84(k, { kind: "colors", value: { 999: [1, 0, 0] } }, 50),
    ).rejects.toThrow(/keys of this keyboard/);
    expect(k.writes).toEqual([]);
    k.ignore.add(0x06);
    await expect(
      applyAulaHero84(k, { kind: "colors", value: { 1: [9, 9, 9] } }, 50),
    ).rejects.toThrow(/did not confirm/);
  });

  it("reads the firmware and names a profile, then reads the name back", async () => {
    const k = new Hero84();
    const s = await readAulaHero84(k, 50);
    expect(s.firmware).toBe(0x0222);
    expect(s.names).toEqual([null, null, null]);
    const m = await applyAulaHero84(
      k,
      { kind: "profileName", profile: 1, value: "  Gaming é " },
      50,
    );
    const bytes = Array.from(new TextEncoder().encode("Gaming é"));
    expect(k.writes).toEqual([[0x1a, 1, 56, bytes.length, ...bytes]]);
    expect(m.names).toEqual([null, "Gaming é", null]);
    k.writes = [];
    await expect(
      applyAulaHero84(k, { kind: "profileName", profile: 0, value: " " }, 50),
    ).rejects.toThrow(/1 to 55 bytes/);
    await expect(
      applyAulaHero84(
        k,
        { kind: "profileName", profile: 0, value: "x".repeat(56) },
        50,
      ),
    ).rejects.toThrow(/1 to 55 bytes/);
    await expect(
      applyAulaHero84(k, { kind: "profileName", profile: 3, value: "A" }, 50),
    ).rejects.toThrow(/Profile is 1 to 3/);
    expect(k.writes).toEqual([]);
    k.ignore.add(0x1a);
    await expect(
      applyAulaHero84(k, { kind: "profileName", profile: 0, value: "A" }, 50),
    ).rejects.toThrow(/did not confirm/);
  });

  it("shows the rest when firmware and names are not answered", async () => {
    const k = new Hero84();
    k.firmware = null;
    k.names = [[200], [255], [255]];
    const s = await readAulaHero84(k, 50);
    expect(s.firmware).toBeNull();
    expect(s.names).toBeNull();
    expect(s.profile).toBe(0);
    await expect(
      applyAulaHero84(k, { kind: "profileName", profile: 0, value: "A" }, 50),
    ).rejects.toThrow(/Nothing was changed/);
    expect(k.writes).toEqual([]);
  });

  it("refuses a board with another UUID", async () => {
    const k = new Hero84();
    k.uuid = [0x11, 0, 0, 0, 0, 0x01];
    await expect(
      applyAulaHero84(k, { kind: "winLock", value: true }, 50),
    ).rejects.toThrow(/not a HERO84/);
    expect(k.writes).toEqual([]);
  });

  it("writes one switch and reads it back", async () => {
    const k = new Hero84();
    const s = await applyAulaHero84(k, { kind: "winLock", value: true }, 50);
    expect(s.winLock).toBe(true);
    await applyAulaHero84(k, { kind: "mac", value: true }, 50);
    await applyAulaHero84(k, { kind: "combo", value: false }, 50);
    await applyAulaHero84(k, { kind: "autoCalibration", value: false }, 50);
    expect(k.writes).toEqual([
      [4, 21, 1],
      [4, 17, 1],
      [4, 24, 0],
      [4, 25, 0],
    ]);
  });

  it("reports writes that did not hold and ignores broken answers", async () => {
    const k = new Hero84();
    k.ignore.add(21);
    await expect(
      applyAulaHero84(k, { kind: "winLock", value: true }, 50),
    ).rejects.toThrow(/did not confirm/);
    k.ignore.add(0x13);
    await expect(
      applyAulaHero84(k, { kind: "actuation", value: 1000 }, 50),
    ).rejects.toThrow(/did not confirm/);
    k.corrupt = true;
    await expect(readAulaHero84(k, 30)).rejects.toThrow(/did not answer/);
  });
});

const press = (value: number, kind = MACRO_KEY, delay = 20) => [
  { kind, value, down: true, delay },
  { kind, value, down: false, delay },
];
const COPY: AulaHero84Macro = {
  name: "Copy",
  steps: [
    press(224, MACRO_MODIFIER)[0],
    ...press(6),
    press(224, MACRO_MODIFIER)[1],
  ],
};

describe("AULA HERO84 HE keys and macros", () => {
  it("reads three layers, nine keys a request, and an empty macro store", async () => {
    const k = new Hero84();
    k.layers[1].set(2, 0x020000e2);
    const m = await readAulaHero84Keymap(k, 50);
    expect(m.layers).toHaveLength(3);
    expect(m.layers[0][1]).toBe(0x29);
    expect(m.layers[0][72]).toBe(0x0d000000);
    expect(m.layers[1][2]).toBe(0x020000e2);
    expect(Object.keys(m.layers[2])).toHaveLength(84);
    expect(m.macros).toEqual([]);
    expect(m.macroNote).toBeNull();
    expect(k.writes).toEqual([]);
  });

  it("remaps a key on one layer and reads it back", async () => {
    const k = new Hero84();
    const m = await remapAulaHero84(
      k,
      { layer: 1, keys: { 2: 0x020000e2, 3: 0x00010600 } },
      50,
    );
    expect(k.writes).toEqual([
      [0x03, 1, 0, 2, 0x02, 0, 0, 0xe2, 0, 3, 0, 0x01, 0x06, 0],
    ]);
    expect(m.layers[1][2]).toBe(0x020000e2);
    expect(m.layers[0][2]).toBe(0x3a);
    await remapAulaHero84(
      k,
      { layer: 1, keys: { 2: AULA_HERO84_FACTORY[2] } },
      50,
    );
    expect(k.layers[1].get(2)).toBe(0x3a);
  });

  it("resets a layer and checks the Standard layer against AULA's list", async () => {
    const k = new Hero84();
    await remapAulaHero84(k, { layer: 0, keys: { 2: 0x04, 3: 0x05 } }, 50);
    await remapAulaHero84(k, { layer: 2, keys: { 2: 0x04 } }, 50);
    k.writes = [];
    const m = await resetAulaHero84Layer(k, 0, 50);
    expect(k.writes).toEqual([[0x11, 0, 1]]);
    expect(m.layers[0][2]).toBe(0x3a);
    expect(m.layers[0][3]).toBe(0x3b);
    expect(m.layers[2][2]).toBe(0x04);
    const f = await resetAulaHero84Layer(k, 2, 50);
    expect(f.layers[2][2]).toBe(0x3a);
    await expect(resetAulaHero84Layer(k, 3, 50)).rejects.toThrow(/layer/);
    await remapAulaHero84(k, { layer: 0, keys: { 2: 0x04 } }, 50);
    k.ignore.add(0x11);
    await expect(resetAulaHero84Layer(k, 0, 50)).rejects.toThrow(
      /did not confirm/,
    );
  });

  it("writes many keys nine per report", async () => {
    const k = new Hero84();
    const picked = HERO84_KEYS.slice(0, 20);
    const keys = Object.fromEntries(picked.map((p) => [p, 0x04]));
    await remapAulaHero84(k, { layer: 0, keys }, 50);
    expect(k.writes.map((w) => (w.length - 2) / 6)).toEqual([9, 9, 2]);
    expect(picked.every((p) => k.layers[0].get(p) === 0x04)).toBe(true);
  });

  it("refuses actions, layers and keys it does not offer", async () => {
    const k = new Hero84();
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 2: 0x12345678 } }, 50),
    ).rejects.toThrow(/not offered/);
    await expect(
      remapAulaHero84(k, { layer: 3, keys: { 2: 0x04 } }, 50),
    ).rejects.toThrow(/layer/);
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 78: 0x04 } }, 50),
    ).rejects.toThrow(/keys of this keyboard/);
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 2: macroAction(0, 1, 1) } }, 50),
    ).rejects.toThrow(/not offered/);
    expect(k.writes).toEqual([]);
    k.ignore.add(0x03);
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 2: 0x04 } }, 50),
    ).rejects.toThrow(/did not confirm/);
  });

  it("writes the macro library as AULA's driver lays it out and reads it back", async () => {
    const k = new Hero84();
    const tab: AulaHero84Macro = {
      name: "Tab3",
      steps: press(0x2b, MACRO_KEY, 60000),
    };
    const m = await saveAulaHero84Macros(k, [COPY, tab], 50);
    expect(m.macros).toEqual([COPY, tab]);
    const blob = encodeMacros([COPY, tab]);
    // Rows [offset, length] little-endian, then name length, name, events.
    expect(blob.slice(0, 8)).toEqual([8, 0, 21, 0, 29, 0, 13, 0]);
    expect(blob.slice(8, 13)).toEqual([4, 67, 111, 112, 121]);
    expect(blob.slice(13, 17)).toEqual([0x10, 0, 20, 224]);
    expect(blob.slice(17, 21)).toEqual([0x00, 0, 20, 6]);
    expect(blob.slice(21, 25)).toEqual([0x80, 0, 20, 6]);
    expect(blob.slice(25, 29)).toEqual([0x90, 0, 20, 224]);
    expect(blob.slice(34, 38)).toEqual([0x00, 0xea, 0x60, 0x2b]);
    expect(k.writes.filter((w) => w[0] === 0x05)).toEqual([
      [0x05, 1, 0, ...blob],
    ]);
    expect(k.flash.slice(0, blob.length)).toEqual(blob);
  });

  it("splits a long library into 56-byte packets", async () => {
    const k = new Hero84();
    const long: AulaHero84Macro = {
      name: "Long",
      steps: Array.from({ length: 30 }, (_, i) => ({
        kind: MACRO_KEY,
        value: 4 + (i % 20),
        down: i % 2 === 0,
        delay: i,
      })),
    };
    const m = await saveAulaHero84Macros(k, [long], 50);
    expect(m.macros).toEqual([long]);
    const parts = k.writes.filter((w) => w[0] === 0x05);
    expect(parts.map((w) => [w[1], w[2], w.length - 3])).toEqual([
      [3, 0, 56],
      [3, 1, 56],
      [3, 2, 17],
    ]);
  });

  it("plays a macro from a key and keeps the library long enough", async () => {
    const k = new Hero84();
    await saveAulaHero84Macros(k, [COPY, { name: "B", steps: press(5) }], 50);
    const act = macroAction(1, 1, 3);
    expect(act).toBe(0x03010301);
    const m = await remapAulaHero84(k, { layer: 0, keys: { 30: act } }, 50);
    expect(m.layers[0][30]).toBe(act);
    expect(k.writes.at(-1)).toEqual([0x03, 0, 0, 30, 3, 1, 3, 1]);
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 31: macroAction(2, 1, 1) } }, 50),
    ).rejects.toThrow(/not offered/);
    await expect(
      remapAulaHero84(k, { layer: 0, keys: { 31: macroAction(0, 4, 2) } }, 50),
    ).rejects.toThrow(/not offered/);
    await expect(saveAulaHero84Macros(k, [COPY], 50)).rejects.toThrow(
      /plays macro 2/,
    );
  });

  it("checks macros before writing", async () => {
    const k = new Hero84();
    await expect(saveAulaHero84Macros(k, [], 50)).rejects.toThrow(/Keep 1/);
    await expect(
      saveAulaHero84Macros(k, [{ name: "Ключ", steps: press(4) }], 50),
    ).rejects.toThrow(/Latin/);
    await expect(saveAulaHero84Macros(k, [COPY, COPY], 50)).rejects.toThrow(
      /differ/,
    );
    await expect(
      saveAulaHero84Macros(
        k,
        [{ name: "Slow", steps: press(4, MACRO_KEY, 60001) }],
        50,
      ),
    ).rejects.toThrow(/step BROKE does not offer/);
    await expect(
      saveAulaHero84Macros(k, [{ name: "Odd", steps: press(0x99) }], 50),
    ).rejects.toThrow(/step BROKE does not offer/);
    const big = Array.from({ length: 4 }, (_, i) => ({
      name: `M${i}`,
      steps: Array.from({ length: 18 }, () => press(4)[0]),
    }));
    await expect(saveAulaHero84Macros(k, big, 50)).rejects.toThrow(
      /of 280 bytes/,
    );
    expect(k.writes).toEqual([]);
    k.ignore.add(0x05);
    await expect(saveAulaHero84Macros(k, [COPY], 50)).rejects.toThrow(
      /did not confirm/,
    );
  });

  it("offers no macros when the keyboard does not answer the macro read", async () => {
    const k = new Hero84();
    k.macroSilent = true;
    const m = await readAulaHero84Keymap(k, 30);
    expect(m.macros).toBeNull();
    expect(m.macroNote).toMatch(/did not answer the macro read/);
    await expect(saveAulaHero84Macros(k, [COPY], 30)).rejects.toThrow(
      /Nothing was changed/,
    );
    expect(k.writes).toEqual([]);
    const r = await remapAulaHero84(k, { layer: 0, keys: { 2: 0x04 } }, 30);
    expect(r.layers[0][2]).toBe(0x04);
  });

  it("leaves a macro store it cannot read to AULA's driver", async () => {
    const k = new Hero84();
    k.flash.splice(0, 12, 4, 0, 4, 0, 2, 65, 66, 0x40, 0, 0, 4, 0);
    const m = await readAulaHero84Keymap(k, 50);
    expect(m.macros).toBeNull();
    expect(m.macroNote).toMatch(/cannot read/);
  });
});

describe("AULA HERO84 HE advanced keys", () => {
  const CTRL = 0x00010000;
  const ESC = 0x29;
  const at = (layer = 0) => ({ layer });
  // A DKS slot whose phase codes AULA's editor never writes (6 without 12).
  const ODD_DKS = [0, 5, ...new Array(40).fill(0)];
  ODD_DKS[14] = 6;

  it("reads the keys of each layer that have one", async () => {
    const k = new Hero84();
    k.advanced[0].set(42, {
      type: 2,
      data: [0, 42, 0, 1, 0, 0, 0, 0, 0, 0x29, 0, 200],
    });
    k.advanced[1].set(5, { type: 3, data: ODD_DKS });
    const m = await readAulaHero84Keymap(k, 50);
    expect(m.advanced![0]).toEqual({
      42: { type: "MT", held: CTRL, tapped: ESC, hold: 200 },
    });
    expect(m.advanced![1]).toEqual({ 5: { type: "Other", code: 3 } });
    expect(m.advanced![2]).toEqual({});
    expect(k.writes).toEqual([]);
  });

  it("sets hold / tap as AULA's driver lays it out and reads it back", async () => {
    const k = new Hero84();
    const m = await setAulaHero84Advanced(
      k,
      {
        ...at(),
        pos: 42,
        set: { type: "MT", held: CTRL, tapped: ESC, hold: 200 },
      },
      50,
    );
    // cmd, layer, type, declared length, then the 12 bytes.
    expect(k.writes).toEqual([
      [0x12, 0, 2, 11, 0, 42, 0, 1, 0, 0, 0, 0, 0, 0x29, 0, 200],
    ]);
    expect(m.advanced![0][42]).toEqual({
      type: "MT",
      held: CTRL,
      tapped: ESC,
      hold: 200,
    });
  });

  it("sets toggle and on-release keys", async () => {
    const k = new Hero84();
    await setAulaHero84Advanced(
      k,
      { ...at(1), pos: 2, set: { type: "TGL", action: 0x04, hold: 350 } },
      50,
    );
    const m = await setAulaHero84Advanced(
      k,
      { ...at(1), pos: 3, set: { type: "END", action: 0x020000e2 } },
      50,
    );
    expect(k.writes).toEqual([
      [0x12, 1, 1, 8, 0, 2, 0, 0, 0, 4, 1, 94],
      [0x12, 1, 6, 6, 0, 3, 2, 0, 0, 0xe2],
    ]);
    expect(m.advanced![1]).toEqual({
      2: { type: "TGL", action: 4, hold: 350 },
      3: { type: "END", action: 0x020000e2 },
    });
  });

  it("pairs two keys for SOCD and removes both", async () => {
    const k = new Hero84();
    const set = {
      type: "SOCD" as const,
      keys: [43, 45] as [number, number],
      mode: 1,
    };
    const m = await setAulaHero84Advanced(k, { ...at(), pos: 43, set }, 50);
    expect(k.writes).toEqual([[0x12, 0, 4, 6, 2, 0, 43, 0, 45, 1]]);
    expect(m.advanced![0][43]).toEqual(set);
    expect(m.advanced![0][45]).toEqual(set);
    const off = await setAulaHero84Advanced(
      k,
      { ...at(), pos: 45, set: null },
      50,
    );
    expect(k.writes.slice(1)).toEqual([
      [0x12, 0, 0, 2, 0, 43],
      [0x12, 0, 0, 2, 0, 45],
    ]);
    expect(off.advanced![0]).toEqual({});
  });

  it("sets DKS in rapid trigger steps as AULA's editor converts its bars", async () => {
    const k = new Hero84();
    const set = {
      type: "DKS" as const,
      points: [1000, 3000, 3000, 1000] as [number, number, number, number],
      slots: [
        {
          action: 0x04,
          marks: [1, 0, 0, 0] as [number, number, number, number],
        },
        {
          action: ESC,
          marks: [12, 0, 0, 0] as [number, number, number, number],
        },
        { action: 0, marks: [0, 0, 0, 0] as [number, number, number, number] },
        { action: 0, marks: [0, 0, 0, 0] as [number, number, number, number] },
      ],
    };
    const m = await setAulaHero84Advanced(k, { ...at(), pos: 30, set }, 50);
    expect(dksCodes([12, 0, 0, 0])).toEqual([6, 4, 12, 0]);
    expect(dksCodes([0, 8, 0, 1])).toEqual([0, 6, 12, 10]);
    expect(k.writes).toEqual([
      [
        0x12,
        0,
        3,
        42,
        0,
        30,
        0,
        100,
        1,
        44,
        1,
        44,
        0,
        100,
        0,
        0,
        0,
        4,
        10,
        0,
        0,
        0,
        0,
        0,
        0,
        0x29,
        6,
        4,
        12,
        0,
        ...new Array(16).fill(0),
      ],
    ]);
    expect(m.advanced![0][30]).toEqual(set);
  });

  it("sets MPT depths in the step the keyboard reports", async () => {
    const k = new Hero84();
    const set = {
      type: "MPT" as const,
      steps: [
        { action: 0x04, depth: 500 },
        { action: ESC, depth: 1500 },
      ],
    };
    const m = await setAulaHero84Advanced(k, { ...at(2), pos: 31, set }, 50);
    expect(k.writes).toEqual([
      [0x12, 2, 5, 15, 0, 31, 2, 0, 0, 0, 4, 0, 50, 0, 0, 0, 0x29, 0, 150],
    ]);
    expect(m.advanced![2][31]).toEqual(set);
    const fine = new Hero84();
    fine.rtUnit = 5;
    const one = { type: "MPT" as const, steps: [{ action: ESC, depth: 1505 }] };
    const f = await setAulaHero84Advanced(
      fine,
      { ...at(), pos: 31, set: one },
      50,
    );
    expect(fine.writes).toEqual([
      [0x12, 0, 5, 9, 0, 31, 1, 0, 0, 0, 0x29, 1, 45],
    ]);
    expect(f.advanced![0][31]).toEqual(one);
  });

  it("checks DKS and MPT before writing", async () => {
    const k = new Hero84();
    const z = [0, 0, 0, 0] as [number, number, number, number];
    const dks = (marks: [number, number, number, number], action = 0x04) => ({
      type: "DKS" as const,
      points: [1000, 3000, 3000, 1000] as typeof z,
      slots: [
        { action, marks },
        ...[1, 2, 3].map(() => ({ action: 0, marks: z })),
      ],
    });
    const mpt = (depth: number) => ({
      type: "MPT" as const,
      steps: [{ action: 0x04, depth }],
    });
    const fails = (set: Parameters<typeof setAulaHero84Advanced>[1]["set"]) =>
      expect(setAulaHero84Advanced(k, { ...at(), pos: 30, set }, 50)).rejects;
    await fails(dks([8, 4, 0, 0])).toThrow(/may not overlap/);
    await fails(dks(z)).toThrow(/at least one/);
    await fails(dks([1, 0, 0, 0], 0)).toThrow(/at least one/);
    await fails(mpt(1505)).toThrow(/0.01 mm steps/);
    await fails(mpt(50)).toThrow(/0.10 to 4.00 mm/);
    await fails(mpt(4010)).toThrow(/0.10 to 4.00 mm/);
    await fails({ type: "MPT", steps: [] }).toThrow(/one to three/);
    await fails({ type: "MPT", steps: [{ action: 0, depth: 500 }] }).toThrow(
      /one to three/,
    );
    k.rtUnit = 7;
    await fails(mpt(700)).toThrow(/travel step/);
    expect(k.writes).toEqual([]);
  });

  it("shows DKS and MPT as set in AULA's driver when the step is unknown", async () => {
    const k = new Hero84();
    k.rtUnit = 7;
    k.advanced[0].set(31, { type: 5, data: [0, 31, 1, 0, 0, 0, 4, 0, 50] });
    const m = await readAulaHero84Keymap(k, 50);
    expect(m.advanced![0]).toEqual({ 31: { type: "Other", code: 5 } });
  });

  it("removes a DKS key AULA's editor would not draw", async () => {
    const k = new Hero84();
    k.advanced[0].set(5, { type: 3, data: ODD_DKS });
    const m = await setAulaHero84Advanced(
      k,
      { ...at(), pos: 5, set: null },
      50,
    );
    expect(k.writes).toEqual([[0x12, 0, 0, 2, 0, 5]]);
    expect(m.advanced![0]).toEqual({});
  });

  it("refuses what it does not offer and writes that did not hold", async () => {
    const k = new Hero84();
    const mt = { type: "MT" as const, held: CTRL, tapped: ESC, hold: 200 };
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 42, set: { ...mt, held: 0x12345678 } },
        50,
      ),
    ).rejects.toThrow(/not offered/);
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 42, set: { ...mt, hold: 1001 } },
        50,
      ),
    ).rejects.toThrow(/Hold time/);
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 43, set: { type: "SOCD", keys: [43, 43], mode: 1 } },
        50,
      ),
    ).rejects.toThrow(/one other key/);
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 43, set: { type: "SOCD", keys: [43, 45], mode: 2 } },
        50,
      ),
    ).rejects.toThrow(/SOCD mode/);
    await expect(
      setAulaHero84Advanced(k, { ...at(), pos: 42, set: null }, 50),
    ).rejects.toThrow(/no advanced function/);
    await expect(
      setAulaHero84Advanced(k, { ...at(3), pos: 42, set: mt }, 50),
    ).rejects.toThrow(/layer/);
    expect(k.writes).toEqual([]);
    await setAulaHero84Advanced(k, { ...at(), pos: 42, set: mt }, 50);
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 42, set: { ...mt, hold: 300 } },
        50,
      ),
    ).rejects.toThrow(/Remove it first/);
    k.ignore.add(0x12);
    await expect(
      setAulaHero84Advanced(k, { ...at(), pos: 2, set: mt }, 50),
    ).rejects.toThrow(/did not confirm/);
  });

  it("offers no advanced keys when the keyboard does not answer", async () => {
    const k = new Hero84();
    k.advancedSilent = true;
    const m = await readAulaHero84Keymap(k, 30);
    expect(m.advanced).toBeNull();
    expect(m.layers[0][1]).toBe(0x29);
    await expect(
      setAulaHero84Advanced(
        k,
        { ...at(), pos: 42, set: { type: "END", action: ESC } },
        30,
      ),
    ).rejects.toThrow(/Nothing was changed/);
    expect(k.writes).toEqual([]);
  });
});
