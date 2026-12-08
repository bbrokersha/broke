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
  type AulaHero84Hid,
} from "@/services/hardware/aulaHero84";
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
 * A HERO84 HE as shizunavn/OpenAula (87446a8, hero68/codec.ts) describes
 * it: report 9, 63 bytes, checksum in the last byte, replies with the same
 * command and zone, data from byte 6.
 */
const check = (b: Uint8Array) =>
  (0xff - ((9 + b.subarray(0, 62).reduce((a, v) => a + v, 0)) & 0xff)) & 0xff;
class Hero84 extends EventTarget implements AulaHero84Hid {
  vendorId = 0x372e;
  productName = "HERO 84 HE";
  opened = false;
  collections = [
    { usagePage: 0x0001, usage: 0x0006 },
    { usagePage: 0xff60, usage: 0x0061 },
  ];
  uuid = [0x11, 0, 0, 0, 0, 0x05];
  zones: Record<number, number> = { 0x17: 5, 17: 0, 21: 0, 24: 1, 25: 1 };
  writes: number[][] = [];
  /** Zones whose writes are not kept. */
  ignore = new Set<number>();
  /** Answer with a broken checksum. */
  corrupt = false;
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
    const [cmd, zone, , total, , length] = data;
    expect(total).toBe(1);
    const r = new Uint8Array(63);
    r.set([cmd, zone, 0, 1, 0]);
    if (cmd === 0x82 && zone === 1) r.set(this.uuid, 6);
    else if (cmd === 0x84) {
      r[5] = 1;
      r[6] = this.zones[zone];
    } else if (cmd === 0x04) {
      expect(length).toBe(1);
      this.writes.push([zone, data[6]]);
      if (!this.ignore.has(zone)) this.zones[zone] = data[6];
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

  it("reads polling and the four switches without writing", async () => {
    const k = new Hero84();
    expect(await readAulaHero84(k, 50)).toEqual({
      hertz: 4000,
      mac: false,
      winLock: false,
      debounce: true,
      autoCalibration: true,
    });
    expect(k.writes).toEqual([]);
    expect(k.opened).toBe(false);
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
    const t = await applyAulaHero84(k, { kind: "mac", value: true }, 50);
    expect(t.mac).toBe(true);
    await applyAulaHero84(k, { kind: "debounce", value: false }, 50);
    await applyAulaHero84(k, { kind: "autoCalibration", value: false }, 50);
    expect(k.writes).toEqual([
      [21, 1],
      [17, 1],
      [24, 0],
      [25, 0],
    ]);
  });

  it("reports a write that did not hold and ignores broken answers", async () => {
    const k = new Hero84();
    k.ignore.add(21);
    await expect(
      applyAulaHero84(k, { kind: "winLock", value: true }, 50),
    ).rejects.toThrow(/did not confirm/);
    k.corrupt = true;
    await expect(readAulaHero84(k, 30)).rejects.toThrow(/did not answer/);
  });
});
