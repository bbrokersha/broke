import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import catalog from "./rapooMice.json";

/**
 * Rapoo VT mice (nrf54L and LM20RT platforms), settings kept in the mouse's
 * memory.
 *
 * Source, read 2026-12-06: OpenATK (github.com/SunnybeeXD/OpenATK, f39989b,
 * MIT), docs/rapoo-protocol.md and its rapoo/ page, written from the public
 * Rapoo AHUB client. NOT checked on a physical mouse, there or by BROKE.
 *
 * Output report 6: [target, 0xA4 read | 0xA5 write, length, address LE32,
 * values…]. Feature report 8: ACK (1 ok, 2 busy), then data from byte 4.
 * Target 0xFF is the cable, 0xA5 the receiver. Profile p starts at
 * 0x600 + p * 0x400; the current profile is at 0x10C.
 *
 * Buttons, macros, profiles, trigger (RT) settings, firmware and pairing are
 * never written.
 */
export type RapooModel = {
  name: string;
  link: "wired" | "receiver";
  family: "standard" | "ultra" | "v2";
};
const mice = catalog as Record<string, RapooModel>;
type Ids = { vendorId: number | null; productId: number | null };
const hex = (n: number) => n.toString(16).padStart(4, "0");
export const rapooModelFor = (d: Ids): RapooModel | null =>
  d.vendorId === null || d.productId === null
    ? null
    : (mice[`${hex(d.vendorId)}:${hex(d.productId)}`] ?? null);
export const rapooName = (m: RapooModel) =>
  `Rapoo ${m.name}${m.link === "receiver" ? " receiver" : ""}`;
/** The configuration interface: usage page 0xFF00, usage 2. */
export const rapooInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff00 && c.usage === 2);

const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => (from + i) / 10);
export const RAPOO_FAMILIES = {
  standard: {
    min: 50,
    max: 26000,
    lod: range(10, 11),
    valid: (v: number) => v % 50 === 0,
    step: "steps of 50",
  },
  ultra: {
    min: 10,
    max: 45000,
    lod: range(7, 11),
    valid: (v: number) => v % (v <= 10050 ? 10 : 50) === 0,
    step: "steps of 10 up to 10050, then 50",
  },
  v2: {
    min: 1,
    max: 60000,
    lod: range(7, 11),
    valid: () => true,
    step: "steps of 1",
  },
};
export const validRapooDpi = (m: RapooModel, v: number) => {
  const f = RAPOO_FAMILIES[m.family];
  return Number.isInteger(v) && v >= f.min && v <= f.max && f.valid(v);
};
/** Hz to the stored key. */
export const RAPOO_RATES: Record<number, number> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 132,
  4000: 130,
  8000: 129,
};
export const RAPOO_DEBOUNCE = [0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32];
/** Minutes; 255 never. */
export const RAPOO_SLEEP = [2, 5, 10, 15, 30, 60, 120, 255];

export type RapooState = {
  model: RapooModel;
  profile: number;
  /** null: a stored value BROKE does not know. */
  hertz: number | null;
  stages: { x: number; y: number }[];
  /** Active stage, from 1. */
  active: number;
  lod: number | null;
  motionSync: boolean;
  angleSnap: boolean;
  ripple: boolean;
  glass: boolean;
  press: number;
  release: number;
  sleep: number;
};
export type RapooChange =
  | { kind: "hertz" | "active" | "lod"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "press" | "release" | "sleep"; value: number }
  | {
      kind: "motionSync" | "angleSnap" | "ripple" | "glass";
      value: boolean;
    };

export interface RapooHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(id: number): Promise<DataView>;
}
type Memory = {
  read: (address: number, length: number) => Promise<number[]>;
  write: (address: number, values: number[]) => Promise<void>;
};
const CURRENT_PROFILE = 0x10c;
const base = (profile: number) => 0x600 + profile * 0x400;

async function withRapoo<T>(
  device: RapooHid,
  run: (memory: Memory, model: RapooModel) => Promise<T>,
  delay: number,
): Promise<T> {
  const model = rapooModelFor(device);
  if (!model || !rapooInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its receiver (not Bluetooth).",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close other configurators and try again.",
    );
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const target = model.link === "wired" ? 0xff : 0xa5;
  const exchange = async (
    operation: number,
    address: number,
    length: number,
    values: number[],
  ) => {
    await device.sendReport(
      6,
      Uint8Array.from([
        target,
        operation,
        length,
        address & 255,
        (address >> 8) & 255,
        (address >> 16) & 255,
        0,
        ...values,
      ]),
    );
    for (let attempt = 0; attempt < 5; attempt++) {
      await wait(delay);
      const view = await device.receiveFeatureReport(8);
      let r = Array.from(
        new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
      );
      // Browsers may put the report id first; an ACK is never 8.
      if (r[0] === 8) r = r.slice(1);
      if (r[0] === 2) {
        await wait(delay * 10);
        continue;
      }
      if (r[0] !== 1) throw new Error("The mouse rejected the command.");
      return r;
    }
    throw new Error("The mouse is busy. Move it to wake it, then read again.");
  };
  const memory: Memory = {
    read: async (address, length) => {
      const r = await exchange(0xa4, address, length, []);
      if (r.length < 4 + length)
        throw new Error("The mouse sent a short answer.");
      return r.slice(4, 4 + length);
    },
    // Sent once; the caller reads everything back.
    write: async (address, values) => {
      await exchange(0xa5, address, values.length, values);
    },
  };
  await device.open();
  try {
    return await run(memory, model);
  } finally {
    await device.close().catch(() => {});
  }
}

async function readState(
  memory: Memory,
  model: RapooModel,
): Promise<RapooState> {
  const bad = () =>
    new Error(
      "The mouse reported values BROKE does not recognise. Nothing was changed.",
    );
  const [profile] = await memory.read(CURRENT_PROFILE, 1);
  if (profile > 7) throw bad();
  const at = (offset: number) => base(profile) + offset;
  const perf = await memory.read(at(640), 8);
  const misc = await memory.read(at(704), 6);
  const x = await memory.read(at(648), 14);
  const y = await memory.read(at(712), 14);
  const [count] = await memory.read(at(662), 1);
  const [active] = await memory.read(at(664), 1);
  if (count > 6 || active > count) throw bad();
  const stages = Array.from({ length: count + 1 }, (_, i) => ({
    x: x[i * 2] | (x[i * 2 + 1] << 8),
    y: y[i * 2] | (y[i * 2 + 1] << 8),
  }));
  if (stages.some((s) => !s.x || !s.y)) throw bad();
  const hertz = Object.entries(RAPOO_RATES).find(([, key]) => key === perf[0]);
  const [press, release, sleep, correction, , glass] = misc;
  return {
    model,
    profile,
    hertz: hertz ? Number(hertz[0]) : null,
    stages,
    active: active + 1,
    lod: RAPOO_FAMILIES[model.family].lod[perf[4] - 1] ?? null,
    motionSync: perf[5] !== 0,
    // Correction bits are active-low.
    angleSnap: (correction & 1) === 0,
    ripple: (correction & 2) === 0,
    glass: glass !== 0,
    press,
    release,
    sleep,
  };
}

export const readRapoo = (device: RapooHid, delay = 10) =>
  withRapoo(device, readState, delay);

function check(change: RapooChange, s: RapooState) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  if (change.kind === "hertz" && !RAPOO_RATES[change.value])
    refuse("Choose a listed polling rate.");
  if (change.kind === "active" && !s.stages[change.value - 1])
    refuse(`The mouse has ${s.stages.length} DPI stages.`);
  if (change.kind === "dpi") {
    if (!s.stages[change.stage - 1])
      refuse(`The mouse has ${s.stages.length} DPI stages.`);
    if (!validRapooDpi(s.model, change.value))
      refuse("That DPI is outside the sensor's range or step.");
  }
  if (
    change.kind === "lod" &&
    !RAPOO_FAMILIES[s.model.family].lod.includes(change.value)
  )
    refuse("That lift-off distance is not offered for this mouse.");
  if (
    (change.kind === "press" || change.kind === "release") &&
    !RAPOO_DEBOUNCE.includes(change.value)
  )
    refuse("Choose a listed debounce time.");
  if (change.kind === "sleep" && !RAPOO_SLEEP.includes(change.value))
    refuse("Choose a listed sleep time.");
}

const holds = (change: RapooChange, s: RapooState) =>
  change.kind === "dpi"
    ? s.stages[change.stage - 1]?.x === change.value &&
      s.stages[change.stage - 1]?.y === change.value
    : s[change.kind] === change.value;

async function write(memory: Memory, change: RapooChange, s: RapooState) {
  const at = (offset: number) => base(s.profile) + offset;
  switch (change.kind) {
    case "hertz":
      return memory.write(at(640), [RAPOO_RATES[change.value]]);
    case "active":
      return memory.write(at(664), [change.value - 1]);
    case "lod":
      return memory.write(at(644), [
        RAPOO_FAMILIES[s.model.family].lod.indexOf(change.value) + 1,
      ]);
    case "dpi": {
      // Separate X and Y tables, two bytes per stage.
      const bytes = [change.value & 255, change.value >> 8];
      const offset = (change.stage - 1) * 2;
      await memory.write(at(648 + offset), bytes);
      return memory.write(at(712 + offset), bytes);
    }
    case "motionSync":
      return memory.write(at(645), [Number(change.value)]);
    case "glass":
      return memory.write(at(709), [Number(change.value)]);
    case "press":
      return memory.write(at(704), [change.value]);
    case "release":
      return memory.write(at(705), [change.value]);
    case "sleep":
      return memory.write(at(706), [change.value]);
    default: {
      // Keep the other correction bit and every reserved bit.
      const bit = change.kind === "angleSnap" ? 1 : 2;
      const [old] = await memory.read(at(707), 1);
      return memory.write(at(707), [change.value ? old & ~bit : old | bit]);
    }
  }
}

/** Fresh read, one setting written, full read back. */
export const applyRapoo = (
  device: RapooHid,
  change: RapooChange,
  delay = 10,
): Promise<RapooState> =>
  withRapoo(
    device,
    async (memory, model) => {
      const before = await readState(memory, model);
      check(change, before);
      await write(memory, change, before);
      const after = await readState(memory, model);
      if (after.profile !== before.profile || !holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    delay,
  );
