import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * MCHOSE mice of the newer generation (M HUB, mchose.com.cn).
 *
 * Sources, read 2026-12-06: the vendor page's own script, read as text (frame
 * builder, read and write payloads, model table, English labels), and OpenATK
 * (github.com/SunnybeeXD/OpenATK, f39989b, MIT), docs/mchose-protocol.md.
 * Nothing is copied from the vendor's code. NOT checked on a physical mouse.
 * The older generation (inverted feature reports 0x11/0x12), the keyboards and
 * the headsets are not included.
 *
 * Output report 0x4D, 63 bytes: [1, 1 = checksum follows, length, command lo,
 * command hi, 0, 0, payload…, XOR of bytes 1 to the last payload byte]. The
 * input report repeats the command at bytes 3 and 4; its payload is at 7.
 *
 * Buttons, macros, profile switching, adaptive power, sensor mode, glass mode,
 * sensor angle, names, reset and firmware are never changed.
 */
type Lod = "2" | "3" | "5";
export type MchoseModel = {
  name: string;
  pid: number;
  /** 8K models also offer 2000–8000 Hz. */
  fast: boolean;
  /** Which lift-off scale; "5" has its own command (PAW3955 models). */
  lod: Lod;
  maxDpi: number;
  dongles: number[];
};
const FAST = [0x1014, 0x1018];
const MODELS: MchoseModel[] = (
  [
    [0x403b, "K7 V2 Pro", true, "2", 26000, FAST],
    [0x4027, "K7 V2 Pro+", true, "3", 42000, FAST],
    [0x403c, "K7 V2 Ultra", true, "5", 50000, FAST],
    [0x4028, "K7 V2 Ultra+", true, "5", 50000, FAST],
    [0x4030, "A7 V3", true, "2", 26000, FAST],
    [0x4031, "A7 V3 Pro", true, "3", 42000, FAST],
    [0x4032, "A7 V3 Pro+", true, "3", 42000, FAST],
    [0x403d, "A7 V3 Ultra", true, "5", 50000, FAST],
    [0x4033, "A7 V3 Ultra+", true, "5", 50000, FAST],
    [0x403a, "A7 V3-X", true, "5", 50000, FAST],
    [0x403f, "A7 Magnetic", true, "5", 50000, FAST],
    [0x4040, "K5 V2", true, "3", 42000, [0x101c]],
    [0x4037, "K5 Pro", true, "2", 26000, FAST],
    [0x4038, "K5 Ultra", true, "5", 50000, FAST],
    [0x4036, "R7 Ultra", true, "5", 50000, FAST],
    [0x4026, "A5 V3 Ultra+", true, "3", 42000, FAST],
    [0x4034, "A5 V3 Ultra+(3955)", true, "5", 50000, FAST],
    [0x402a, "V7", false, "2", 26000, [0x1016]],
    [0x403e, "V7 Pro", false, "3", 42000, [0x101d]],
    [0x4029, "G3 V3", false, "2", 18000, [0x101d]],
    [0x4041, "G3 S", false, "2", 18000, [0x101d]],
  ] as [number, string, boolean, Lod, number, number[]][]
).map(([pid, name, fast, lod, maxDpi, dongles]) => ({
  pid,
  name: `MCHOSE ${name}`,
  fast,
  lod,
  maxDpi,
  dongles,
}));

const VENDOR = 0x3837;
const REPORT = 0x4d;
type Ids = {
  vendorId: number | null;
  productId: number | null;
  productName?: string | null;
  name?: string;
};
export const isMchose = (d: Ids) =>
  d.vendorId === VENDOR &&
  MODELS.some(
    (m) => m.pid === d.productId || m.dongles.includes(d.productId ?? -1),
  );
/**
 * By cable the product id names the model. A receiver is shared, so there the
 * product name must be exactly a listed model, as the vendor page requires.
 */
export function mchoseModelFor(d: Ids): MchoseModel | null {
  if (d.vendorId !== VENDOR) return null;
  const wired = MODELS.find((m) => m.pid === d.productId);
  if (wired) return wired;
  const name = (d.productName ?? d.name ?? "")
    .replace(/^RealTek\s*/, "")
    .replace(/^YJX-CHIP\s*/, "");
  return (
    MODELS.find(
      (m) => m.name === name && m.dongles.includes(d.productId ?? -1),
    ) ?? null
  );
}
export const mchoseInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) =>
    c.outputReports?.some((r) => r.reportId === REPORT),
  );

/** [Hz, wire code]; the vendor leaves code 1 (250 Hz) out. */
const RATES: [number, number][] = [
  [125, 0],
  [500, 2],
  [1000, 3],
  [2000, 4],
  [4000, 5],
  [8000, 6],
];
export const mchoseLimits = (m: MchoseModel) => ({
  min: 200,
  max: m.maxDpi,
  rates: RATES.map(([hz]) => hz).filter((hz) => m.fast || hz <= 1000),
  lod: { "2": [1, 2], "3": [0.7, 1, 2], "5": [0.7, 0.9, 1.2, 1.4, 1.7] }[m.lod],
});
export const validMchoseDpi = (m: MchoseModel, v: number) =>
  Number.isInteger(v) && v >= 200 && v <= m.maxDpi;
/** Minutes; 0 means never sleep. */
export const MCHOSE_SLEEP = [0, 1, 2, 3, 5, 10, 15, 30, 60];
export const MCHOSE_DEBOUNCE = Array.from({ length: 20 }, (_, i) => i + 1);
/** Lift-off codes kept in the sensor byte: 0.7, 1 and 2 mm. */
const LOD_BITS = [0.7, 1, 2];
const FLAGS = { ripple: 4, angleSnap: 8, motionSync: 16 } as const;
const GLASS = 128;

export type MchoseState = {
  model: MchoseModel;
  firmware: string;
  battery: { percent: number; charging: boolean } | null;
  profile: number;
  hertz: number | null;
  stages: { x: number; y: number }[];
  active: number;
  /** Separate X and Y values are on. */
  split: boolean;
  lod: number | null;
  motionSync: boolean;
  angleSnap: boolean;
  ripple: boolean;
  glass: boolean;
  leftDebounce: number | null;
  rightDebounce: number | null;
  sleep: number | null;
};
export type MchoseChange =
  | { kind: "hertz" | "active" | "lod" | "sleep"; value: number }
  | { kind: "leftDebounce" | "rightDebounce"; value: number }
  /** Only the active stage, as the vendor page writes it. */
  | { kind: "dpi"; value: number }
  | { kind: "motionSync" | "angleSnap" | "ripple"; value: boolean };

export function mchoseFrame(command: number, payload: number[] = []) {
  const f = new Uint8Array(63);
  f.set([1, 1, payload.length, command & 255, command >> 8, 0, 0, ...payload]);
  f[7 + payload.length] = f
    .slice(1, 7 + payload.length)
    .reduce((a, b) => a ^ b, 0);
  return f;
}

type Report = { reportId: number; data: DataView };
export interface MchoseHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (e: Report) => void): void;
  removeEventListener(type: "inputreport", listener: (e: Report) => void): void;
}
type Link = {
  read: (command: number, payload?: number[]) => Promise<number[]>;
  write: (command: number, payload: number[]) => Promise<void>;
};

const silent = () =>
  new Error("The mouse did not answer. Move it to wake it, then read again.");

async function withMchose<T>(
  device: MchoseHid,
  run: (link: Link, model: MchoseModel) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isMchose(device) || !mchoseInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable.",
    );
  const model = mchoseModelFor(device);
  if (!model)
    throw new Error(
      "BROKE cannot tell which mouse is behind this receiver. Connect the mouse by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close M HUB and other tools, then try again.",
    );
  /** The payload of the reply with the same command, or null. */
  const once = (command: number, payload: number[]) =>
    new Promise<number[] | null>((resolve, reject) => {
      const finish = (value: number[] | null) => {
        clearTimeout(timer);
        device.removeEventListener("inputreport", listener);
        resolve(value);
      };
      const listener = (e: Report) => {
        const d = Array.from(
          new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
        );
        if ((d[3] | (d[4] << 8)) === command) finish(d.slice(7));
      };
      const timer = setTimeout(() => finish(null), timeout);
      device.addEventListener("inputreport", listener);
      device
        .sendReport(REPORT, mchoseFrame(command, payload))
        .catch((error) => {
          finish(null);
          reject(error);
        });
    });
  const link: Link = {
    // The vendor page asks again while the first byte is 0xFF (not ready).
    read: async (command, payload = []) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const reply = await once(command, payload);
        if (reply && reply[0] !== 0xff) return reply;
        if (!reply && attempt >= 2) break;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw silent();
    },
    // A write goes out exactly once.
    write: async (command, payload) => {
      if (!(await once(command, payload))) throw silent();
    },
  };
  await device.open();
  try {
    return await run(link, model);
  } finally {
    await device.close().catch(() => {});
  }
}

const unknownValues = () =>
  new Error(
    "The mouse reported values BROKE does not recognise. Nothing was changed.",
  );
const CMD = {
  info: 0x0900,
  firmware: 0x0901,
  settings: 0x0002,
  setSettings: 0x0102,
  dpi: 0x0003,
  setStage: 0x0104,
  lod: 0x0009,
  setLod: 0x0109,
};
const word = (d: number[], i: number) => d[i] | (d[i + 1] << 8);

async function readState(link: Link, model: MchoseModel) {
  const info = await link.read(CMD.info);
  const firmware = await link.read(CMD.firmware, [0]);
  // [profile, rate | DPI index, 2.4G rate | DPI index, sleep, never sleep,
  //  sensor byte, angle, left debounce, right debounce]
  const raw = (await link.read(CMD.settings)).slice(0, 9);
  const profile = raw[0];
  if (raw.length < 9 || profile > 2) throw unknownValues();
  // [profile, axis, stage count, active, split, 6 × value]
  const table = await link.read(CMD.dpi, [profile, 0]);
  const count = table[2];
  const active = table[3];
  const split = table[4] === 1;
  if (table[0] !== profile || !count || count > 6 || active >= count)
    throw unknownValues();
  const second = split ? await link.read(CMD.dpi, [profile, 1]) : table;
  const stages = Array.from({ length: count }, (_, i) => ({
    x: word(table, 5 + 2 * i),
    y: word(second, 5 + 2 * i),
  }));
  const sensor = raw[5];
  const glass = !!(sensor & GLASS);
  const limits = mchoseLimits(model);
  let lod: number | undefined;
  if (model.lod === "5")
    lod = limits.lod[(await link.read(CMD.lod, [profile]))[0]];
  else {
    const value = LOD_BITS[(sensor >> 5) & 3];
    lod = limits.lod.includes(value) ? value : undefined;
  }
  const debounce = (v: number) => (v >= 1 && v <= 20 ? v : null);
  const rate = RATES.find(
    ([hz, code]) => code === raw[1] >> 4 && limits.rates.includes(hz),
  );
  const state: MchoseState = {
    model,
    firmware:
      firmware
        .slice(0, 2)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .replace(/^0+/, "") || "0",
    battery:
      info[12] >= 1 && info[12] <= 100
        ? { percent: info[12], charging: info[11] === 1 }
        : null,
    profile: profile + 1,
    hertz: rate ? rate[0] : null,
    stages,
    active: active + 1,
    split,
    // Glass mode drives lift-off itself, so it is left alone.
    lod: glass ? null : (lod ?? null),
    motionSync: !!(sensor & FLAGS.motionSync),
    angleSnap: !!(sensor & FLAGS.angleSnap),
    ripple: !!(sensor & FLAGS.ripple),
    glass,
    leftDebounce: debounce(raw[7]),
    rightDebounce: debounce(raw[8]),
    sleep: raw[4] & 1 ? 0 : raw[3] >= 1 && raw[3] <= 100 ? raw[3] : null,
  };
  return { state, raw };
}

export const readMchose = (device: MchoseHid, timeout = 1000) =>
  withMchose(
    device,
    async (link, model) => (await readState(link, model)).state,
    timeout,
  );

function validate(change: MchoseChange, s: MchoseState) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  const limits = mchoseLimits(s.model);
  if (change.kind === "active") {
    if (!s.stages[change.value - 1])
      refuse(`The mouse has ${s.stages.length} stages.`);
    return;
  }
  if (change.kind === "dpi") {
    if (!validMchoseDpi(s.model, change.value))
      refuse(`DPI is 200–${s.model.maxDpi}.`);
    return;
  }
  if (s[change.kind] === null)
    refuse("The mouse does not report this setting.");
  if (change.kind === "hertz" && !limits.rates.includes(change.value))
    refuse("This mouse does not offer that polling rate.");
  if (change.kind === "lod" && !limits.lod.includes(change.value))
    refuse("That lift-off distance is not offered for this mouse.");
  if (change.kind === "sleep" && !MCHOSE_SLEEP.includes(change.value))
    refuse("Choose a listed sleep time.");
  if (
    (change.kind === "leftDebounce" || change.kind === "rightDebounce") &&
    !MCHOSE_DEBOUNCE.includes(change.value)
  )
    refuse("Debounce is 1–20 ms.");
}

const holds = (change: MchoseChange, s: MchoseState) =>
  change.kind === "dpi"
    ? s.stages[s.active - 1].x === change.value &&
      s.stages[s.active - 1].y === change.value
    : s[change.kind] === change.value;

/** Fresh read, one setting written, full read back. */
export const applyMchose = (
  device: MchoseHid,
  change: MchoseChange,
  timeout = 1000,
): Promise<MchoseState> =>
  withMchose(
    device,
    async (link, model) => {
      const { state: before, raw } = await readState(link, model);
      validate(change, before);
      const profile = before.profile - 1;
      if (change.kind === "dpi" || change.kind === "active") {
        // One stage write sets its value and selects it.
        const index =
          (change.kind === "active" ? change.value : before.active) - 1;
        const stage = before.stages[index];
        const x = change.kind === "dpi" ? change.value : stage.x;
        const y = change.kind === "dpi" ? change.value : stage.y;
        for (const [axis, value] of before.split
          ? [
              [0, x],
              [1, y],
            ]
          : [[0, x]])
          await link.write(CMD.setStage, [
            profile,
            index,
            axis,
            value & 255,
            value >> 8,
          ]);
      } else if (change.kind === "lod" && model.lod === "5") {
        await link.write(CMD.setLod, [
          profile,
          mchoseLimits(model).lod.indexOf(change.value),
        ]);
      } else {
        const next = [...raw];
        // Both rate bytes carry the active DPI index in the low half.
        for (const i of [1, 2])
          next[i] = (next[i] & 0xf0) | (before.active - 1);
        next[4] &= 1;
        if (change.kind === "hertz") {
          const code = RATES.find(([hz]) => hz === change.value)![1];
          for (const i of [1, 2]) next[i] = (code << 4) | (next[i] & 15);
        } else if (change.kind === "sleep") {
          next[4] = change.value ? 0 : 1;
          if (change.value) next[3] = change.value;
        } else if (change.kind === "leftDebounce") next[7] = change.value;
        else if (change.kind === "rightDebounce") next[8] = change.value;
        else if (change.kind === "lod")
          next[5] = (next[5] & 0x9f) | (LOD_BITS.indexOf(change.value) << 5);
        else
          next[5] = change.value
            ? next[5] | FLAGS[change.kind]
            : next[5] & ~FLAGS[change.kind];
        await link.write(CMD.setSettings, [...next, ...new Array(10).fill(0)]);
      }
      const { state: after } = await readState(link, model);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
