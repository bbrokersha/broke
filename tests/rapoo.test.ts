import { expect, it } from "vitest";
import {
  applyRapoo,
  rapooModelFor,
  rapooName,
  readRapoo,
  validRapooDpi,
  type RapooChange,
  type RapooHid,
} from "@/services/hardware/rapoo";
import catalog from "@/services/hardware/rapooMice.json";

const PROFILE = 2;
const at = (offset: number) => 0x600 + PROFILE * 0x400 + offset;

/** An emulated Rapoo: report 6 reads and writes a memory image. */
class RapooMouse {
  opened = false;
  memory = new Uint8Array(0x2600);
  writes: number[][] = [];
  busy = 0;
  reportIdFirst = false;
  ignoreWrites = false;
  reject = false;
  productName = "mouse";
  vendorId = 0x24ae;
  collections = [{ usagePage: 0xff00, usage: 2 }];
  private reply: number[] = [1, 0, 0, 0];
  constructor(public productId = 0x1b04) {
    this.memory[0x10c] = PROFILE;
    this.memory.set([1, 4, 0, 0, 4, 1], at(640));
    this.memory.set([2, 8, 10, 0xf3, 0, 0], at(704));
    this.memory[at(662)] = 2; // three stages
    this.memory[at(664)] = 1;
    [400, 800, 1600].forEach((d, i) => {
      this.memory.set([d & 255, d >> 8], at(648 + i * 2));
      this.memory.set([d & 255, d >> 8], at(712 + i * 2));
    });
  }
  get target() {
    return this.productId >> 8 === 0x1b ? 0xa5 : 0xff;
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, frame: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(6);
    const [target, operation, length] = frame;
    expect(target).toBe(this.target);
    const address = frame[3] | (frame[4] << 8) | (frame[5] << 16);
    if (operation === 0xa5) {
      expect(frame).toHaveLength(7 + length);
      this.writes.push([address, ...frame.slice(7)]);
      if (!this.ignoreWrites) this.memory.set(frame.slice(7), address);
    }
    this.reply = [
      this.reject ? 3 : 1,
      0,
      0,
      0,
      ...(operation === 0xa4
        ? this.memory.slice(address, address + length)
        : []),
    ];
  }
  async receiveFeatureReport(id: number) {
    expect(id).toBe(8);
    const r = this.busy > 0 && this.busy-- ? [2, 0, 0, 0] : this.reply;
    return new DataView(
      Uint8Array.from(this.reportIdFirst ? [8, ...r] : r).buffer,
    );
  }
}
const hid = (m: RapooMouse) => m as unknown as RapooHid;

it("knows 71 mice by cable and receiver id", () => {
  expect(Object.keys(catalog)).toHaveLength(142);
  const model = rapooModelFor({ vendorId: 0x24ae, productId: 0x1b04 })!;
  expect(rapooName(model)).toBe("Rapoo VT2S MAX V2 receiver");
  expect(model.family).toBe("v2");
  expect(rapooModelFor({ vendorId: 0x24ae, productId: 1 })).toBeNull();
  expect(validRapooDpi(model, 801)).toBe(true);
  const ultra = { ...model, family: "ultra" as const };
  expect(validRapooDpi(ultra, 10050)).toBe(true);
  expect(validRapooDpi(ultra, 10060)).toBe(false);
});

it("reads the active profile without writing, with or without the report id", async () => {
  for (const reportIdFirst of [false, true]) {
    const m = new RapooMouse();
    m.reportIdFirst = reportIdFirst;
    m.busy = 2;
    const s = await readRapoo(hid(m), 0);
    expect(s).toMatchObject({
      profile: PROFILE,
      hertz: 1000,
      active: 2,
      lod: 1,
      motionSync: true,
      angleSnap: false,
      ripple: false,
      glass: false,
      press: 2,
      release: 8,
      sleep: 10,
    });
    expect(s.stages).toEqual([
      { x: 400, y: 400 },
      { x: 800, y: 800 },
      { x: 1600, y: 1600 },
    ]);
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
  }
});

it("writes only the changed setting and reads it back", async () => {
  const m = new RapooMouse();
  const cases: [RapooChange, number[][]][] = [
    [{ kind: "hertz", value: 8000 }, [[at(640), 129]]],
    [{ kind: "active", value: 3 }, [[at(664), 2]]],
    [{ kind: "lod", value: 1.2 }, [[at(644), 6]]],
    [
      { kind: "dpi", stage: 2, value: 3200 },
      [
        [at(650), 128, 12],
        [at(714), 128, 12],
      ],
    ],
    [{ kind: "motionSync", value: false }, [[at(645), 0]]],
    [{ kind: "angleSnap", value: true }, [[at(707), 0xf2]]],
    [{ kind: "ripple", value: true }, [[at(707), 0xf0]]],
    [{ kind: "glass", value: true }, [[at(709), 1]]],
    [{ kind: "press", value: 4 }, [[at(704), 4]]],
    [{ kind: "release", value: 12 }, [[at(705), 12]]],
    [{ kind: "sleep", value: 255 }, [[at(706), 255]]],
  ];
  for (const [change, writes] of cases) {
    m.writes = [];
    await applyRapoo(hid(m), change, 0);
    expect(m.writes).toEqual(writes);
  }
});

it("refuses bad values and reports rejection or an unconfirmed write", async () => {
  const m = new RapooMouse();
  for (const change of [
    { kind: "active", value: 4 },
    { kind: "dpi", stage: 1, value: 70000 },
    { kind: "lod", value: 2 },
    { kind: "hertz", value: 333 },
    { kind: "sleep", value: 3 },
  ] as RapooChange[])
    await expect(applyRapoo(hid(m), change, 0)).rejects.toThrow();
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyRapoo(hid(m), { kind: "sleep", value: 30 }, 0),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(1);
  m.reject = true;
  await expect(readRapoo(hid(m), 0)).rejects.toThrow("rejected");
  expect(m.opened).toBe(false);
});
