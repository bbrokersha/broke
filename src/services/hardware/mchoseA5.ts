import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * MCHOSE A5 Pro Max, first generation (VID 0x2023), by cable or through its
 * 1K receiver. Not the A7 V2 generation (mchoseV2.ts) nor the newer one
 * (mchose.ts): a different vendor id, usage page and framing.
 *
 * Source, read 2026-12-08 as text: OpenMouse mouse-protocol (AGPL-3.0,
 * 7b3b657) docs/mchose-a5-gen1.md, src/mchose/a5-gen1.ts and
 * src/drivers/mchose/a5-gen1-hid.ts with its test. The vendor's model table
 * names the ids, three profiles, six DPI stages and 26 000 DPI; the cable
 * (F019) and the 1K receiver (F013) were run on a retail mouse there, with
 * every command sent here. The 4K receiver (F015) was not, so BROKE leaves
 * it out. Code here is BROKE's own; BROKE has not been run on this mouse.
 *
 * Feature report (the first id of the vendor collection, usage page 0xFFFF),
 * 64 bytes: [_, _, route 2, length, page, command, data…]; a read is the
 * write command | 0x80. Reply: [0xA1, _, _, length, page, command, data…],
 * with the report id in front on some systems. The firmware may answer late:
 * a request is read up to eight times and sent once more after the fourth.
 *
 * Quirks kept from the source: polling, lift-off, the three switches and
 * sleep carry no profile byte and answer at byte 6; DPI, the active stage and
 * debounce carry the profile and answer at byte 7. Stage values are big-endian
 * X then Y. Wired polling stops at 125/500/1000 Hz. Buttons, macros, lighting
 * and the 4K receiver are never touched.
 */
export interface MchoseA5Hid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

export type MchoseA5Model = {
  name: string;
  link: "Cable" | "1K receiver";
  rates: number[];
};
const VENDOR = 0x2023;
const MODELS: Record<number, MchoseA5Model> = {
  0xf019: { name: "MCHOSE A5 Pro Max", link: "Cable", rates: [125, 500, 1000] },
  0xf013: {
    name: "MCHOSE A5 Pro Max",
    link: "1K receiver",
    rates: [125, 250, 500, 1000],
  },
};
export const MCHOSE_A5_PROFILES = 3;
export const MCHOSE_A5_STAGES = 6;
export const MCHOSE_A5_DPI = { min: 50, max: 26000, step: 50 };
export const MCHOSE_A5_DEBOUNCE = Array.from({ length: 16 }, (_, i) => i);
/** Seconds, as the source offers them (it also lists 0, meaning unknown). */
export const MCHOSE_A5_SLEEP = [60, 120, 300, 600, 900, 1800];
const RATE_CODES: Record<number, number> = { 125: 8, 250: 4, 500: 2, 1000: 1 };

type Ids = { vendorId: number | null; productId: number | null };
export const mchoseA5Model = (d: Ids): MchoseA5Model | null =>
  d.vendorId === VENDOR && d.productId !== null
    ? (MODELS[d.productId] ?? null)
    : null;
export const isMchoseA5 = (d: Ids) => mchoseA5Model(d) !== null;
const vendorReports = (d: BrowserHidDevice) =>
  d.collections
    .filter((c) => c.usagePage >= 0xff00)
    .flatMap((c) => c.featureReports ?? []);
/** The 0xFFFF collection with a feature report. */
export const mchoseA5Interface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) => c.usagePage === 0xffff && (c.featureReports?.length ?? 0) > 0,
  );

export type MchoseA5State = {
  model: MchoseA5Model;
  firmware: string | null;
  battery: { percent: number; charging: boolean } | null;
  /** 1–3. */
  profile: number;
  hertz: number | null;
  /** The stages in the cycle; X and Y are written together. */
  stages: number[];
  /** Stage in use, from 1. */
  active: number;
  /** 1 low, 2 high; null when not read. */
  lod: number | null;
  motionSync: boolean | null;
  angleSnap: boolean | null;
  ripple: boolean | null;
  debounce: number | null;
  /** Seconds. */
  sleep: number | null;
};
export type MchoseA5Change =
  | { kind: "hertz"; value: number }
  | { kind: "profile"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "active"; value: number }
  | { kind: "count"; value: number }
  | { kind: "lod"; value: number }
  | { kind: "motionSync" | "angleSnap" | "ripple"; value: boolean }
  | { kind: "debounce"; value: number }
  | { kind: "sleep"; value: number };
export type MchoseA5Timing = { settle: number; poll: number };
const TIMING: MchoseA5Timing = { settle: 34, poll: 30 };
const TOGGLE = { angleSnap: 0x04, motionSync: 0x09, ripple: 0x0a } as const;

class NoAnswer extends Error {}
type Send = (
  length: number,
  page: number,
  command: number,
  data?: number[],
) => Promise<number[]>;

async function withMchoseA5<T>(
  device: MchoseA5Hid,
  run: (send: Send, model: MchoseA5Model) => Promise<T>,
  t: MchoseA5Timing,
): Promise<T> {
  const model = mchoseA5Model(device);
  if (!model || !mchoseA5Interface(device))
    throw new Error(
      "The MCHOSE settings interface is unavailable. Connect the mouse again by cable or its receiver.",
    );
  if (!(await released(device)))
    throw new Error("The mouse connection is busy. Try again in a moment.");
  const id = vendorReports(device)[0]?.reportId ?? 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const send: Send = async (length, page, command, data = []) => {
    const packet = new Uint8Array(64);
    packet.set([0, 0, 2, length, page, command, ...data.slice(0, 57)]);
    await device.sendFeatureReport(id, packet);
    await wait(t.settle);
    for (let attempt = 0; attempt < 8; attempt++) {
      const view = await device.receiveFeatureReport(id);
      let r = Array.from(
        new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
      );
      r = r.length === 65 && r[0] === id ? r.slice(1) : r.slice(0, 64);
      if (r[0] === 0xa1 && r[4] === page && r[5] === command) return r;
      if (attempt === 3) await device.sendFeatureReport(id, packet);
      await wait(t.poll);
    }
    throw new NoAnswer(
      "The mouse did not answer. Move it to wake it, then read again.",
    );
  };
  await device.open();
  try {
    return await run(send, model);
  } finally {
    await device.close().catch(() => {});
  }
}

const bad = () =>
  new Error(
    "The mouse reported values BROKE does not recognise. Nothing was changed.",
  );
const validDpi = (v: number) =>
  Number.isInteger(v) &&
  v >= MCHOSE_A5_DPI.min &&
  v <= MCHOSE_A5_DPI.max &&
  v % MCHOSE_A5_DPI.step === 0;

async function readDpi(send: Send, profile: number) {
  const table = await send(10, 1, 0x81, [profile, MCHOSE_A5_STAGES]);
  const count = table[7] || MCHOSE_A5_STAGES;
  if (count > MCHOSE_A5_STAGES) throw bad();
  const stages = Array.from({ length: count }, (_, i) => {
    const at = 8 + i * 4;
    return (table[at] << 8) | table[at + 1];
  });
  if (stages.some((v) => !v || v > MCHOSE_A5_DPI.max)) throw bad();
  const active = (await send(2, 1, 0x82, [profile]))[7] || 1;
  return { stages, active: Math.min(active, count) };
}

async function readState(
  send: Send,
  model: MchoseA5Model,
): Promise<MchoseA5State> {
  /** Settings a firmware may not answer: left out, not an error. */
  const optional = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof NoAnswer) return null;
      throw e;
    }
  };
  // The source reads a profile of 0 as profile 1.
  const profile = (await send(1, 0, 0x85))[6] || 1;
  if (profile > MCHOSE_A5_PROFILES) throw bad();
  const code = (await send(1, 1, 0x80))[6];
  const rate = Object.entries(RATE_CODES).find(([, c]) => c === code);
  const { stages, active } = await readDpi(send, profile);
  const flag = (command: number) =>
    optional(async () => {
      const v = (await send(1, 1, command))[6];
      if (v > 1) throw bad();
      return v === 1;
    });
  return {
    model,
    profile,
    firmware: await optional(async () =>
      (await send(16, 0, 0x81))
        .slice(6, 10)
        .map((n) => String(n).padStart(2, "0"))
        .join("."),
    ),
    battery: await optional(async () => {
      const r = await send(2, 0, 0x83);
      return r[7] <= 100 ? { percent: r[7], charging: r[6] !== 0 } : null;
    }),
    hertz: rate ? Number(rate[0]) : null,
    stages,
    active,
    lod: await optional(async () => {
      const v = (await send(1, 1, 0x88))[6];
      return v === 1 || v === 2 ? v : null;
    }),
    motionSync: await flag(0x80 | TOGGLE.motionSync),
    angleSnap: await flag(0x80 | TOGGLE.angleSnap),
    ripple: await flag(0x80 | TOGGLE.ripple),
    debounce: await optional(async () => {
      const v = (await send(2, 0, 0x88, [profile]))[7];
      return v <= 15 ? v : null;
    }),
    sleep: await optional(async () => {
      const r = await send(2, 0, 0x87);
      return (r[6] << 8) | r[7];
    }),
  };
}

export const readMchoseA5 = (device: MchoseA5Hid, t = TIMING) =>
  withMchoseA5(device, readState, t);

function check(change: MchoseA5Change, s: MchoseA5State) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  switch (change.kind) {
    case "hertz":
      if (!s.model.rates.includes(change.value))
        refuse("This connection does not offer that polling rate.");
      return;
    case "profile":
      if (
        !Number.isInteger(change.value) ||
        change.value < 1 ||
        change.value > MCHOSE_A5_PROFILES
      )
        refuse(`The mouse has ${MCHOSE_A5_PROFILES} profiles.`);
      return;
    case "dpi":
    case "active":
      if (!s.stages[(change.kind === "dpi" ? change.stage : change.value) - 1])
        refuse(`The mouse has ${s.stages.length} DPI stages in its cycle.`);
      if (change.kind === "dpi" && !validDpi(change.value))
        refuse(
          `DPI is ${MCHOSE_A5_DPI.min} to ${MCHOSE_A5_DPI.max} in steps of ${MCHOSE_A5_DPI.step}.`,
        );
      return;
    case "count":
      if (
        !Number.isInteger(change.value) ||
        change.value < 1 ||
        change.value > MCHOSE_A5_STAGES
      )
        refuse(`Choose 1 to ${MCHOSE_A5_STAGES} stages.`);
      return;
    case "lod":
      if (s.lod === null) refuse("The mouse does not report this setting.");
      if (change.value !== 1 && change.value !== 2)
        refuse("Choose low or high lift-off.");
      return;
    case "debounce":
      if (s.debounce === null)
        refuse("The mouse does not report this setting.");
      if (!MCHOSE_A5_DEBOUNCE.includes(change.value))
        refuse("Debounce is 0 to 15 ms.");
      return;
    case "sleep":
      if (s.sleep === null) refuse("The mouse does not report this setting.");
      if (!MCHOSE_A5_SLEEP.includes(change.value))
        refuse("Choose a listed sleep time.");
      return;
    default:
      if (s[change.kind] === null)
        refuse("The mouse does not report this setting.");
  }
}

const holds = (change: MchoseA5Change, s: MchoseA5State) => {
  switch (change.kind) {
    case "dpi":
      return s.stages[change.stage - 1] === change.value;
    case "count":
      return s.stages.length === change.value;
    default:
      return s[change.kind] === change.value;
  }
};

/** Fresh read, one change, full read back. */
export const applyMchoseA5 = (
  device: MchoseA5Hid,
  change: MchoseA5Change,
  t = TIMING,
): Promise<MchoseA5State> =>
  withMchoseA5(
    device,
    async (send, model) => {
      const before = await readState(send, model);
      check(change, before);
      const p = before.profile;
      const writeTable = async (stages: number[], active: number) => {
        const data = [
          p,
          stages.length,
          ...stages.flatMap((v) => [v >> 8, v & 255, v >> 8, v & 255]),
        ];
        await send(data.length, 1, 0x01, data);
        // As the source does: the stage in use is sent again after the table.
        await send(2, 1, 0x02, [p, Math.min(active, stages.length)]);
      };
      switch (change.kind) {
        case "hertz":
          await send(1, 1, 0x00, [RATE_CODES[change.value]]);
          break;
        case "profile":
          await send(1, 0, 0x05, [change.value]);
          break;
        case "dpi":
          await writeTable(
            before.stages.map((v, i) =>
              i === change.stage - 1 ? change.value : v,
            ),
            before.active,
          );
          break;
        case "active":
          await send(2, 1, 0x02, [p, change.value]);
          break;
        case "count": {
          // New stages copy the last one, as the source does.
          const stages = before.stages.slice(0, change.value);
          while (stages.length < change.value)
            stages.push(stages[stages.length - 1]);
          await writeTable(stages, before.active);
          break;
        }
        case "lod":
          await send(1, 1, 0x08, [change.value]);
          break;
        case "debounce":
          await send(2, 0, 0x08, [p, change.value]);
          break;
        case "sleep":
          await send(2, 0, 0x07, [change.value >> 8, change.value & 255]);
          break;
        default:
          await send(1, 1, TOGGLE[change.kind], [change.value ? 1 : 0]);
      }
      const after = await readState(send, model);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    t,
  );
