import { expect, it } from "vitest";
import {
  applyEgg,
  eggModelFor,
  isEgg,
  readEgg,
  type EggChange,
  type EggHid,
} from "@/services/hardware/endgame";

/** An emulated Endgame Gear mouse: feature reports 0xA1 / 0xA0. */
class Egg {
  opened = false;
  vendorId = 0x3367;
  productName = "Endgame Gear";
  collections = [{ featureReports: [{ reportId: 0xa1 }, { reportId: 0xa0 }] }];
  /** The block as the browser returns it, report id first. */
  block = new Uint8Array(1041);
  stores: Uint8Array[] = [];
  commands: number[] = [];
  short = false;
  ignoreWrites = false;
  silent = false;
  private answer: "ack" | "block" = "ack";
  constructor(public productId = 0x1964) {
    const b = this.block;
    b[0] = 0xa0;
    b[1] = 1;
    b[21] = 8; // 1000 Hz
    b[22] = 0x10; // jitter filter on, slamclick off
    b[25] = 1; // 1 mm
    b[28] = 1; // motion sync
    b[30] = 2;
    b.set([0, 0x90, 1, 0x90, 1, 0, 0x20, 3, 0x20, 3], 51);
    b.set([3], 77);
    b.set([0xf0], 84); // right button in GX mode
    b.set([8], 91);
    b[200] = 0x5a; // an unrelated byte
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    expect(this.opened).toBe(true);
    if (id === 0xa1) {
      expect(data).toHaveLength(63);
      this.commands.push(data[0]);
      this.answer = "block";
      return;
    }
    expect(id).toBe(0xa0);
    expect(data).toHaveLength(1040);
    expect(data[0]).toBe(0x11);
    this.stores.push(data.slice());
    if (!this.ignoreWrites) {
      this.block.set(data, 1);
      this.block[1] = 1;
    }
    this.answer = "ack";
  }
  async receiveFeatureReport(id: number) {
    if (this.silent) throw new Error("no answer");
    if (this.answer === "ack") return new DataView(Uint8Array.of(id, 1).buffer);
    const out = this.block.slice(0, this.short ? 200 : 1041);
    out[0] = id;
    return new DataView(out.buffer);
  }
}
const hid = (m: Egg) => m as unknown as EggHid;

/** Bytes that differ between the block before and the one stored. */
function changed(m: Egg, before: Uint8Array) {
  const stored = m.stores[0];
  return [...before.keys()]
    .filter((i) => i > 1 && before[i] !== stored[i - 1])
    .map((i) => [i, stored[i - 1]]);
}

it("claims only the five wired 8K ids", () => {
  expect(eggModelFor({ vendorId: 0x3367, productId: 0x1978 })?.name).toBe(
    "Endgame Gear OP1 8K v2",
  );
  expect(isEgg({ vendorId: 0x3367, productId: 0x1970 })).toBe(false);
  expect(isEgg({ vendorId: 0x1234, productId: 0x1964 })).toBe(false);
});

it("reads the block without writing", async () => {
  const m = new Egg();
  expect(await readEgg(hid(m), 1)).toMatchObject({
    model: { name: "Endgame Gear OP1 8K" },
    glassOn: false,
    hertz: 1000,
    stages: [
      { x: 400, y: 400 },
      { x: 800, y: 800 },
    ],
    lod: 1,
    motionSync: true,
    angleSnap: false,
    slamclick: false,
    debounce: [3, null, 8, 0, 0],
  });
  expect(m.commands).toEqual([0x12]);
  expect(m.stores).toEqual([]);
  expect(m.opened).toBe(false);
});

it("rewrites the block with only the chosen bytes changed", async () => {
  const cases: [EggChange, number[][]][] = [
    [
      { kind: "dpi", stage: 2, value: 3200 },
      [
        [57, 0x80],
        [58, 0x0c],
        [59, 0x80],
        [60, 0x0c],
      ],
    ],
    [{ kind: "hertz", value: 4000 }, [[21, 2]]],
    // This model drops motion sync at 8000 Hz.
    [
      { kind: "hertz", value: 8000 },
      [
        [21, 1],
        [28, 0],
      ],
    ],
    [{ kind: "lod", value: 2 }, [[25, 2]]],
    [{ kind: "angleSnap", value: true }, [[26, 1]]],
    [{ kind: "ripple", value: true }, [[27, 1]]],
    [{ kind: "motionSync", value: false }, [[28, 0]]],
    [{ kind: "slamclick", value: true }, [[22, 0x11]]],
    [{ kind: "debounce", button: 2, value: 12 }, [[91, 12]]],
  ];
  for (const [change, bytes] of cases) {
    const m = new Egg();
    const before = m.block.slice();
    await applyEgg(hid(m), change, 1);
    expect(m.stores).toHaveLength(1);
    expect(changed(m, before)).toEqual(bytes);
  }
});

it("respects v2 steps and glass mode", async () => {
  const m = new Egg(0x1978);
  m.block[25] = 3;
  expect((await readEgg(hid(m), 1)).lod).toBe(1);
  await applyEgg(hid(m), { kind: "dpi", stage: 1, value: 1610 }, 1);
  m.block[127] = 1;
  m.block[25] = 0;
  await expect(
    applyEgg(hid(m), { kind: "hertz", value: 500 }, 1),
  ).rejects.toThrow("Glass mode");
  await expect(
    applyEgg(hid(m), { kind: "lod", value: 0.7 }, 1),
  ).rejects.toThrow("not offered");
  expect(m.stores).toHaveLength(1);
});

it("refuses bad values and never writes a partly read block", async () => {
  const m = new Egg();
  const bad: [EggChange, string][] = [
    [{ kind: "dpi", stage: 1, value: 1610 }, "steps of 50"],
    [{ kind: "dpi", stage: 3, value: 800 }, "not enabled"],
    [{ kind: "debounce", button: 1, value: 5 }, "GX mode"],
    [{ kind: "debounce", button: 0, value: 40 }, "0 to 25"],
  ];
  for (const [change, message] of bad)
    await expect(applyEgg(hid(m), change, 1)).rejects.toThrow(message);
  m.short = true;
  expect((await readEgg(hid(m), 1)).hertz).toBe(1000);
  await expect(
    applyEgg(hid(m), { kind: "ripple", value: true }, 1),
  ).rejects.toThrow("only part");
  expect(m.stores).toEqual([]);
  m.short = false;
  m.ignoreWrites = true;
  await expect(
    applyEgg(hid(m), { kind: "ripple", value: true }, 1),
  ).rejects.toThrow("did not confirm");
  expect(m.stores).toHaveLength(1);
  m.silent = true;
  await expect(readEgg(hid(m), 1)).rejects.toThrow("did not return");
  expect(m.opened).toBe(false);
});
