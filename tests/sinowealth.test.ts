import { expect, it } from "vitest";
import {
  applySino,
  readSino,
  sinoInterface,
  sinoProductFor,
  sinoProducts,
  type SinoHid,
} from "@/services/hardware/sinowealth";

/**
 * A SinoWealth mouse keeping its configuration block in the struct
 * layout of driver-sinowealth.c and answering the feature-report
 * exchanges libratbag makes.
 */
class SinoMouse {
  opened = false;
  sets: { id: number; data: number[] }[] = [];
  block: number[];
  profile = 1; // 1-based on the wire
  debounce = 4; // ms / 2
  lastCmd = 0;
  ignoreWrites = false;
  constructor(
    public vendorId: number,
    public productId: number,
    private fw: string,
    opts: { sensor: number; size?: number; long?: boolean; effect?: number },
    private padTo = 0,
    private noDebounce = false,
  ) {
    const size = opts.size ?? 131;
    this.long = !!opts.long;
    const b = Array(size).fill(0);
    b[0] = this.long ? 6 : 4;
    b[1] = 0x11;
    b[9] = opts.sensor;
    b[10] = 4; // 1000 Hz
    b[11] = 3 | (2 << 4); // three slots on, the second active
    b[12] = ~0b111 & 0xff;
    [3, 7, 15].forEach((v, i) => (b[13 + i] = v)); // raw DPI
    b[53] = opts.effect ?? 0x02; // single colour
    b[56] = 2 | (3 << 4);
    b.splice(57, 3, 10, 30, 20); // stored R, B, G on "RBG" mice
    this.block = b;
  }
  long: boolean;
  productName = "Gaming Mouse";
  get collections() {
    return [
      { usagePage: 1, usage: 2 },
      {
        usagePage: 0xff00,
        usage: 1,
        featureReports: [
          { reportId: 5, items: [{ reportSize: 8, reportCount: 5 }] },
          {
            reportId: this.long ? 6 : 4,
            items: [{ reportSize: 8, reportCount: 519 }],
          },
        ],
      },
    ];
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    const d = [id, ...data];
    this.sets.push({ id, data: d });
    if (id === 5) {
      this.lastCmd = d[1];
      if (!this.ignoreWrites && d[1] === 0x02 && d[2]) this.profile = d[2];
      if (!this.ignoreWrites && d[1] === 0x1a && d[2]) this.debounce = d[2];
      return;
    }
    if (this.ignoreWrites) return;
    const size = d[3] + 8;
    this.block = d.slice(0, size);
    this.block[1] = 0x11;
    this.block[3] = 0;
  }
  async receiveFeatureReport(id: number) {
    let out: number[];
    if (id === 5) {
      out = [5, this.lastCmd, 0, 0, 0, 0];
      if (this.lastCmd === 0x01)
        [...this.fw].forEach((c, i) => (out[2 + i] = c.charCodeAt(0)));
      if (this.lastCmd === 0x02) out[2] = this.profile;
      if (this.lastCmd === 0x1a) {
        if (this.noDebounce) out[1] = 0;
        else out[2] = this.debounce;
      }
    } else {
      out = [...this.block];
      while (out.length < this.padTo) out.push(0);
    }
    // Chrome hands feature reports back with the report id first.
    return new DataView(new Uint8Array(out).buffer);
  }
}
const hid = (m: SinoMouse) => m as unknown as SinoHid;
const glorious = (opts = {}) =>
  new SinoMouse(0x258a, 0x0036, "V103", { sensor: 0x06, ...opts });

it("knows 7 products and 11 firmware models", () => {
  expect(sinoProducts).toHaveLength(7);
  expect(sinoProducts.flatMap((p) => p.firmware)).toHaveLength(11);
  expect(sinoProductFor({ vendorId: 0x3794, productId: 0xa000 })?.name).toBe(
    "Glorious Model O Eternal",
  );
  expect(sinoInterface(glorious() as never)).toBe(true);
});
it("Glorious Model O: model by firmware, DPI +1 rule for PMW3360, RBG colour order", async () => {
  const s = await readSino(hid(glorious()));
  expect(s.model.name).toBe("Glorious Model O/O- (updated firmware)");
  expect(s.dpi.slice(0, 4)).toEqual([
    { x: 400, y: 400 },
    { x: 800, y: 800 },
    { x: 1600, y: 1600 },
    null,
  ]);
  expect(s).toMatchObject({
    activeDpi: 1,
    rate: 1000,
    debounce: 8,
    maxDpi: 12000,
    led: { mode: "static", rgb: [10, 20, 30], speed: 2, brightness: 3 },
    blockSize: 131,
  });
});
it("one product id, several firmwares: picks the model, refuses an unknown one", async () => {
  const dm5 = new SinoMouse(0x258a, 0x0027, "3106", { sensor: 0x0f });
  const s = await readSino(hid(dm5));
  expect(s.model.name).toBe("DreamMachines DM5 Blink");
  expect(s.dpi[0]).toEqual({ x: 300, y: 300 }); // PMW3389: raw × 100
  const unknown = new SinoMouse(0x258a, 0x0027, "ZZZZ", { sensor: 0x0f });
  await expect(readSino(hid(unknown))).rejects.toThrow("ZZZZ");
});
it("rate: rewrites the whole block with byte 3 = size − 8, then reads it back", async () => {
  const m = glorious();
  const before = [...m.block];
  const s = await applySino(hid(m), { kind: "rate", hz: 500 });
  expect(s.rate).toBe(500);
  const w = m.sets.find((p) => p.id === 4)!;
  expect(w.data).toHaveLength(520);
  expect(w.data.slice(0, 4)).toEqual([4, 0x11, 0, 131 - 8]);
  expect(w.data[10]).toBe(3);
  // Nothing else changed.
  const diff = before
    .map((v, i) => (i !== 3 && i !== 10 && w.data[i] !== v ? i : -1))
    .filter((i) => i >= 0);
  expect(diff).toEqual([]);
});
it("DPI slots: values, on/off mask, count and active slot as libratbag encodes them", async () => {
  const m = glorious();
  const slots = [800, null, 3200, 12000, null, null, null, null];
  const s = await applySino(hid(m), { kind: "dpi", slots, active: 3 });
  expect(s.dpi.map((d) => d?.x ?? null)).toEqual(slots);
  expect(s.activeDpi).toBe(3);
  expect(m.block.slice(11, 17)).toEqual([
    3 | (3 << 4),
    ~0b1101 & 0xff,
    7,
    7, // slot 2 is off and keeps its old byte (800 → 7)
    31,
    119,
  ]);
  await expect(
    applySino(hid(glorious()), {
      kind: "dpi",
      slots: [12100, null, null, null, null, null, null, null],
      active: 0,
    }),
  ).rejects.toThrow("100 to 12000");
});
it("lights: breathing uses the 7-colour effect with one colour, colours stored RBG", async () => {
  const m = glorious();
  const s = await applySino(hid(m), {
    kind: "led",
    mode: "breathing",
    rgb: [1, 2, 3],
    brightness: 4,
    speed: 3,
  });
  expect(s.led).toEqual({
    mode: "breathing",
    rgb: [1, 2, 3],
    brightness: 4,
    speed: 3,
  });
  expect(m.block.slice(60, 65)).toEqual([3 | (4 << 4), 1, 1, 3, 2]);
  const off = await applySino(hid(m), {
    kind: "led",
    mode: "off",
    rgb: [0, 0, 0],
    brightness: 0,
    speed: 1,
  });
  expect(off.led?.mode).toBe("off");
});
it("a mouse without lights (0xFF effect) is left alone", async () => {
  const m = glorious({ effect: 0xff });
  const s = await readSino(hid(m));
  expect(s.led).toBeNull();
  await expect(
    applySino(hid(m), {
      kind: "led",
      mode: "static",
      rgb: [1, 1, 1],
      brightness: 1,
      speed: 1,
    }),
  ).rejects.toThrow("no lights");
  expect(m.sets.some((p) => p.id === 4)).toBe(false);
});
it("debounce, profile and the long report id", async () => {
  const m = glorious();
  expect((await applySino(hid(m), { kind: "debounce", ms: 12 })).debounce).toBe(
    12,
  );
  const tdagger = new SinoMouse(0x258a, 0x0051, "2642", {
    sensor: 0x08,
    long: true,
    size: 167,
  });
  const s = await applySino(hid(tdagger), { kind: "profile", index: 1 });
  expect(s.profile).toEqual({ current: 1, count: 2 });
  await applySino(hid(tdagger), { kind: "rate", hz: 250 });
  const w = tdagger.sets.find((p) => p.id === 6)!;
  expect(w.data.slice(0, 4)).toEqual([6, 0x21, 0, 159]); // profile 2 block
  const quiet = new SinoMouse(0x258a, 0x0036, "V103", { sensor: 6 }, 0, true);
  expect((await readSino(hid(quiet))).debounce).toBeNull();
});
it("a padded block is read but never rewritten; a write that does not stick is reported", async () => {
  const padded = new SinoMouse(0x258a, 0x0036, "V103", { sensor: 0x06 }, 520);
  const s = await readSino(hid(padded));
  expect(s.blockSize).toBeNull();
  expect(s.rate).toBe(1000);
  await expect(
    applySino(hid(padded), { kind: "rate", hz: 250 }),
  ).rejects.toThrow("will not rewrite");
  expect(padded.sets.some((p) => p.id === 4)).toBe(false);
  const stubborn = glorious();
  stubborn.ignoreWrites = true;
  await expect(
    applySino(hid(stubborn), { kind: "rate", hz: 250 }),
  ).rejects.toThrow("did not confirm");
});
