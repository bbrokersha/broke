import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Endgame Gear wired 8K mice (OP1 8K / XM2 8K and their v2 versions).
 *
 * Source, read 2026-12-06 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 9ad3834, AGPL-3.0),
 * src/endgame-gear/op1.ts and src/drivers/endgame/egg-op1-hid.ts. Only the
 * wire facts are used; the code here is BROKE's own. NOT checked on a
 * physical mouse by BROKE.
 *
 * Feature reports: command 0xA1, settings block 0xA0. Command 0x12 asks for
 * the block, which is then read back (byte 1 = 1 when ready). A change
 * rewrites the whole block, command 0x11 in place of the status byte, with
 * every other byte as read. Offsets below count the report id as byte 0.
 *
 * Not written: buttons, handedness, SPDT/GX modes, stage count, glass mode,
 * v2 sensor options, jitter filter, LEDs, factory reset, firmware. The
 * wireless 4K models use another write flow and are not claimed.
 */
export interface EggHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}
export type EggModel = {
  name: string;
  v2: boolean;
  glass: boolean;
  max: number;
  /** Motion sync also works at 8000 Hz. */
  sync8k: boolean;
};
const model = (
  name: string,
  v2: boolean,
  glass: boolean,
  max: number,
  sync8k: boolean,
): EggModel => ({ name: `Endgame Gear ${name}`, v2, glass, max, sync8k });

const VENDOR = 0x3367;
const MODELS: Record<number, EggModel> = {
  0x1964: model("OP1 8K", false, false, 26000, false),
  0x1966: model("XM2 8K", false, false, 26000, false),
  0x1976: model("OP1 8K Purple Frost", false, true, 30000, true),
  0x1978: model("OP1 8K v2", true, true, 30000, true),
  0x1980: model("XM2 8K v2", true, true, 30000, true),
};

type Ids = { vendorId: number | null; productId: number | null };
export const eggModelFor = (d: Ids) =>
  d.vendorId === VENDOR && d.productId !== null
    ? (MODELS[d.productId] ?? null)
    : null;
export const isEgg = (d: Ids) => !!eggModelFor(d);

const CONFIG = 0xa0;
const COMMAND = 0xa1;
const LOAD = 0x12;
const STORE = 0x11;
const OK = 0x01;
const BUSY = 0x03;

export const eggInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) =>
    c.featureReports?.some((r) => r.reportId === COMMAND),
  );

/** Byte offsets in the settings block. */
const O = {
  divider: 21,
  filters: 22,
  lod: 25,
  angleSnap: 26,
  ripple: 27,
  motionSync: 28,
  stageCount: 30,
  /** Four rows of [split flag, X LE16, Y LE16]. */
  stages: 51,
  /** Five buttons, 7 bytes each; the first byte is the filter time. */
  buttons: 77,
  glass: 127,
};
const SLAMCLICK = 0x01;
export const EGG_RATES = [125, 250, 500, 1000, 2000, 4000, 8000];
export const EGG_DEBOUNCE = Array.from({ length: 26 }, (_, i) => i);
export const EGG_BUTTONS = ["Left", "Right", "Middle", "Forward", "Back"];

export function eggLimits(m: EggModel, glassOn: boolean) {
  return {
    min: m.v2 ? 10 : 50,
    max: m.max,
    lod: glassOn
      ? [1, 2]
      : m.v2
        ? Array.from({ length: 11 }, (_, i) => (i + 7) / 10)
        : [0.7, 1, 2],
  };
}
export function validEggDpi(m: EggModel, v: number) {
  const { min, max } = eggLimits(m, false);
  const step = m.v2 && v <= 10000 ? 10 : 50;
  return Number.isInteger(v) && v >= min && v <= max && v % step === 0;
}

export type EggState = {
  model: EggModel;
  /** Glass mode on: the firmware then owns the polling rate. */
  glassOn: boolean;
  hertz: number | null;
  /** The enabled DPI stages; the mouse does not report which is in use. */
  stages: { x: number; y: number }[];
  lod: number | null;
  motionSync: boolean;
  angleSnap: boolean;
  ripple: boolean;
  slamclick: boolean;
  /** Click filter per button in ms; null while the button is in GX mode. */
  debounce: (number | null)[];
};

export type EggChange =
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "debounce"; button: number; value: number }
  | { kind: "hertz" | "lod"; value: number }
  | {
      kind: "motionSync" | "angleSnap" | "ripple" | "slamclick";
      value: boolean;
    };

const le16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);

export function parseEgg(m: EggModel, b: Uint8Array): EggState {
  const glassOn = m.glass && b[O.glass] !== 0;
  const rate = 8000 / b[O.divider];
  return {
    model: m,
    glassOn,
    hertz: EGG_RATES.includes(rate) ? rate : null,
    stages: Array.from({ length: b[O.stageCount] }, (_, i) => ({
      x: le16(b, O.stages + i * 5 + 1),
      y: le16(b, O.stages + i * 5 + 3),
    })),
    lod: eggLimits(m, glassOn).lod[b[O.lod]] ?? null,
    motionSync: b[O.motionSync] !== 0,
    angleSnap: b[O.angleSnap] !== 0,
    ripple: b[O.ripple] !== 0,
    slamclick: (b[O.filters] & SLAMCLICK) !== 0,
    debounce: EGG_BUTTONS.map((_, i) => {
      const v = b[O.buttons + i * 7];
      return v <= 25 ? v : null;
    }),
  };
}

/** A copy of the block with one setting changed. */
export function eggBlock(m: EggModel, before: Uint8Array, c: EggChange) {
  const s = parseEgg(m, before);
  const b = before.slice();
  const limits = eggLimits(m, s.glassOn);
  switch (c.kind) {
    case "dpi": {
      if (!s.stages[c.stage - 1])
        throw new Error("That DPI stage is not enabled on the mouse.");
      if (!validEggDpi(m, c.value))
        throw new Error(
          m.v2
            ? `DPI is 10 to ${m.max}: steps of 10 up to 10000, then 50.`
            : `DPI is 50 to ${m.max} in steps of 50.`,
        );
      const at = O.stages + (c.stage - 1) * 5;
      const [low, high] = [c.value & 255, c.value >> 8];
      b.set([0, low, high, low, high], at);
      break;
    }
    case "hertz":
      if (s.glassOn)
        throw new Error(
          "Glass mode is on, so the mouse manages the polling rate.",
        );
      if (!EGG_RATES.includes(c.value))
        throw new Error("Polling rate is 125 to 8000 Hz.");
      b[O.divider] = 8000 / c.value;
      if (c.value === 8000 && !m.sync8k) b[O.motionSync] = 0;
      break;
    case "lod": {
      const i = limits.lod.indexOf(c.value);
      if (i < 0) throw new Error("That lift-off distance is not offered.");
      b[O.lod] = i;
      break;
    }
    case "motionSync":
      if (c.value && !m.sync8k && s.hertz === 8000)
        throw new Error("This model cannot use Motion Sync at 8000 Hz.");
      b[O.motionSync] = c.value ? 1 : 0;
      break;
    case "angleSnap":
      b[O.angleSnap] = c.value ? 1 : 0;
      break;
    case "ripple":
      b[O.ripple] = c.value ? 1 : 0;
      break;
    case "slamclick":
      b[O.filters] = c.value
        ? b[O.filters] | SLAMCLICK
        : b[O.filters] & ~SLAMCLICK;
      break;
    case "debounce":
      if (typeof s.debounce[c.button] !== "number")
        throw new Error("That button is in GX mode; its filter stays as is.");
      if (!EGG_DEBOUNCE.includes(c.value))
        throw new Error("The click filter is 0 to 25 ms.");
      b[O.buttons + c.button * 7] = c.value;
      break;
  }
  return b;
}

/** Payload length the device declares for a feature report (id excluded). */
function declared(d: BrowserHidDevice, id: number, fallback: number) {
  for (const c of d.collections)
    for (const r of c.featureReports ?? []) {
      const items =
        (r as { items?: { reportSize?: number; reportCount?: number }[] })
          .items ?? [];
      const bits = items.reduce(
        (sum, i) => sum + (i.reportSize ?? 0) * (i.reportCount ?? 0),
        0,
      );
      if (r.reportId === id && bits > 0) return Math.ceil(bits / 8);
    }
  return fallback;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Session {
  private size: number;
  private commandSize: number;
  constructor(
    private d: EggHid,
    private m: EggModel,
    private pause: number,
  ) {
    this.size = declared(d, CONFIG, 1040);
    this.commandSize = declared(d, COMMAND, 63);
  }
  /** A feature report as bytes with its report id first. */
  private async get(id: number) {
    const v = await this.d.receiveFeatureReport(id);
    const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    // Some interfaces return the report id (or a zero) first, some do not.
    if (b[0] === id) return b.slice();
    if (
      (b[0] === 0 || b[0] === CONFIG || b[0] === COMMAND) &&
      [OK, BUSY, 0x07, 0x08].includes(b[1])
    ) {
      const out = b.slice();
      out[0] = id;
      return out;
    }
    return Uint8Array.of(id, ...b);
  }
  private usable(b: Uint8Array) {
    return (
      b.length > O.glass &&
      b[1] === OK &&
      b[O.stageCount] >= 1 &&
      b[O.stageCount] <= 4 &&
      b[O.divider] >= 1 &&
      validEggDpi(this.m, le16(b, O.stages + 1))
    );
  }
  async load() {
    const command = new Uint8Array(this.commandSize);
    command[0] = LOAD;
    await this.d.sendFeatureReport(COMMAND, command);
    for (let attempt = 0; attempt < 6; attempt++) {
      await wait(this.pause * (attempt + 1));
      for (const id of [COMMAND, CONFIG]) {
        const b = await this.get(id).catch(() => null);
        if (b && this.usable(b)) return b;
      }
    }
    throw new Error(
      "The mouse did not return its settings. Close Endgame Gear's tool and try again.",
    );
  }
  /** Written once; the mouse then has to acknowledge. */
  async store(block: Uint8Array) {
    // A short read would leave the rest of the block unknown.
    if (block.length < this.size + 1)
      throw new Error(
        "The mouse returned only part of its settings block, so BROKE will not rewrite it.",
      );
    const payload = block.slice(1, this.size + 1);
    payload[0] = STORE;
    await this.d.sendFeatureReport(CONFIG, payload);
    for (let attempt = 0; attempt < 8; attempt++) {
      await wait(this.pause * (attempt + 1));
      if ((await this.get(COMMAND))[1] === OK) return;
    }
    throw new Error("The mouse did not acknowledge the settings write.");
  }
}

async function withMouse<T>(
  device: EggHid,
  pause: number,
  run: (s: Session, m: EggModel) => Promise<T>,
) {
  const m = eggModelFor(device);
  if (!m || !eggInterface(device))
    throw new Error("The mouse's configuration interface is not available.");
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the maker's software and try again.",
    );
  await device.open();
  try {
    return await run(new Session(device, m, pause), m);
  } finally {
    await device.close().catch(() => {});
  }
}

export const readEgg = (device: EggHid, pause = 80) =>
  withMouse(device, pause, async (s, m) => parseEgg(m, await s.load()));

/** Fresh read, one write of the whole block, full read back. */
export const applyEgg = (device: EggHid, c: EggChange, pause = 80) =>
  withMouse(device, pause, async (s, m) => {
    const before = await s.load();
    const next = eggBlock(m, before, c);
    await s.store(next);
    const after = await s.load();
    // Byte 1 is the status; every byte BROKE changed must read back.
    if (next.some((v, i) => i > 1 && v !== before[i] && after[i] !== v))
      throw new Error("The mouse did not confirm the change.");
    return parseEgg(m, after);
  });
