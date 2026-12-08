import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import rows from "./keychronMice.json";

/**
 * Keychron M-series mice by cable, Launcher's "8k" protocol (usage page
 * 0xffc1).
 *
 * Source, read 2026-12-06 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 9ad3834, AGPL-3.0),
 * src/keychron/index.ts and src/drivers/keychron/. The model table is their
 * product ids, names and limits; the code is BROKE's own. That project
 * reports hardware checks on the M6 only; BROKE has NOT checked any mouse.
 *
 * Reports: 0xB3 → 0xB4 (63 bytes; 0x06 = status), 0xB5 → 0xB6 (20 bytes;
 * 0x02 = identity, 0x40 DPI, 0x41 polling gear, 0x42 sensor, 0x43 debounce).
 *
 * Not written: buttons, lighting, sleep, profiles, angle, lift-off on "level"
 * firmware, gear tables. Receivers are not claimed, and DPI or polling stay
 * with Launcher on firmware that stores them separately per connection.
 */
type Row = [number, string, number, number, number, [number, number][], number];
export type KeychronModel = {
  name: string;
  min: number;
  max: number;
  maxHz: number;
  /** [wire code, millimetres] */
  lod: [number, number][];
  sensorOptions: boolean;
};
const VENDOR = 0x3434;
type Ids = { vendorId: number | null; productId: number | null };
export function keychronModelFor(d: Ids): KeychronModel | null {
  const r =
    d.vendorId === VENDOR
      ? (rows as unknown as Row[]).find((row) => row[0] === d.productId)
      : undefined;
  return r
    ? {
        name: r[1],
        min: r[2],
        max: r[3],
        maxHz: r[4],
        lod: r[5],
        sensorOptions: r[6] === 1,
      }
    : null;
}
export const keychronMouseInterface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xffc1 &&
      c.outputReports?.some((r) => r.reportId === 0xb3),
  );

export const KEYCHRON_DEBOUNCE = Array.from({ length: 21 }, (_, i) => i);
/** The rate a gear holds is an index into this table. */
const RATES = [125, 500, 1000, 2000, 4000, 8000];

export type KeychronState = {
  model: KeychronModel;
  profile: number;
  battery: { percent: number; charging: boolean } | null;
  /** null when DPI is kept separately per connection. */
  dpi: { stages: number[]; active: number; max: number } | null;
  /** The rates the mouse's gears hold; null when kept per connection. */
  polling: { rates: number[]; hertz: number } | null;
  lod: number | null;
  motionSync: boolean | null;
  ripple: boolean | null;
  debounce: number;
};
export type KeychronChange =
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "active" | "hertz" | "lod" | "debounce"; value: number }
  | { kind: "motionSync" | "ripple"; value: boolean };

type Report = { reportId: number; data: DataView };
export interface KeychronHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (e: Report) => void): void;
  removeEventListener(type: "inputreport", listener: (e: Report) => void): void;
}

const le16 = (b: ArrayLike<number>, at: number) => b[at] | (b[at + 1] << 8);

/** One request on report 0xB3 or 0xB5; the answer comes on the next id. */
function ask(
  device: KeychronHid,
  report: 0xb3 | 0xb5,
  bytes: number[],
  timeout: number,
) {
  const packet = new Uint8Array(report === 0xb3 ? 63 : 20);
  packet.set(bytes);
  return new Promise<number[]>((resolve, reject) => {
    const end = () => {
      clearTimeout(timer);
      device.removeEventListener("inputreport", listener);
    };
    const listener = (e: Report) => {
      const d = Array.from(
        new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
      );
      // Either the command echoed, or an acknowledgement naming it.
      const echo = d[0] === bytes[0];
      const ack = d[0] === 0xe4 && d[2] === bytes[0];
      if (e.reportId !== report + 1 || !(echo || ack)) return;
      end();
      if (ack && d[1] !== 0) reject(new Error("The mouse refused the change."));
      else resolve(d);
    };
    const timer = setTimeout(() => {
      end();
      reject(new Error("The mouse did not answer. Wake it and read again."));
    }, timeout);
    device.addEventListener("inputreport", listener);
    device.sendReport(report, packet).catch((error) => {
      end();
      reject(error);
    });
  });
}

/** The status bytes plus what is needed to rewrite them. */
async function readRaw(device: KeychronHid, timeout: number) {
  const identity = await ask(device, 0xb5, [0x02, 0], timeout);
  const status = await ask(device, 0xb3, [0x06], timeout);
  if (status.length < 62 || status[0] !== 0x06)
    throw new Error("The mouse returned an invalid status report.");
  const newer = le16(identity, 1) >= 6;
  const features = newer
    ? [identity[11], identity[12], identity[13], identity[15]]
    : [status[26], status[53], status[60], 0];
  return { status, features, workMode: Math.min(identity[9] & 7, 2) };
}
type Raw = Awaited<ReturnType<typeof readRaw>>;

function parse(model: KeychronModel, raw: Raw): KeychronState {
  const { status: s, features, workMode } = raw;
  const level = s[2 + workMode];
  const count = Math.min(s[16] || 5, 5);
  const active = Math.min(level & 15, count - 1);
  const dpiLimit = features[0] & 0x08 ? le16(s, 40) : 0;
  const gears = s.slice(43, 43 + Math.min(s[49] || 6, 6));
  const hertz = RATES[gears[level >> 4]];
  const levelLod = (features[3] & 0x10) !== 0;
  const flags = s[15];
  const sensor = model.sensorOptions;
  return {
    model,
    profile: s[1] + 1,
    battery:
      (s[19] & 0x7f) <= 100
        ? { percent: s[19] & 0x7f, charging: (s[19] & 0x80) !== 0 }
        : null,
    dpi:
      features[2] & 0x01
        ? null
        : {
            stages: Array.from({ length: count }, (_, i) => le16(s, 5 + i * 2)),
            active: active + 1,
            max: dpiLimit ? Math.min(model.max, dpiLimit) : model.max,
          },
    polling:
      features[2] & 0x02 || !hertz
        ? null
        : {
            rates: [...new Set(gears.map((g) => RATES[g]))]
              .filter((r) => r && r <= model.maxHz)
              .sort((a, b) => a - b),
            hertz,
          },
    lod: levelLod
      ? null
      : (model.lod.find(([code]) => code === (flags & 3))?.[1] ?? null),
    motionSync: sensor ? (flags & 0x10) !== 0 : null,
    ripple: sensor ? (flags & 0x04) !== 0 : null,
    debounce: s[17],
  };
}

export const validKeychronDpi = (m: KeychronModel, max: number, v: number) =>
  Number.isInteger(v) && v >= m.min && v <= max && v % 50 === 0;

/** The one packet that makes the change, built from what was just read. */
function packetFor(model: KeychronModel, raw: Raw, c: KeychronChange) {
  const state = parse(model, raw);
  const s = raw.status;
  const refuse = (message: string): never => {
    throw new Error(message);
  };
  const packet = new Array<number>(20).fill(0);
  if (c.kind === "dpi" || c.kind === "active") {
    const dpi = state.dpi ?? refuse("This firmware keeps DPI in Launcher.");
    const stage = c.kind === "dpi" ? c.stage : c.value;
    if (!dpi.stages[stage - 1]) refuse("The mouse has no such DPI stage.");
    if (c.kind === "dpi" && !validKeychronDpi(model, dpi.max, c.value))
      refuse(`DPI is ${model.min} to ${dpi.max} in steps of 50.`);
    packet[0] = 0x40;
    packet.fill(c.kind === "active" ? stage - 1 : dpi.active - 1, 1, 4);
    // All five stored values go back; only the chosen one changes.
    for (let i = 0; i < 5; i++) {
      const v =
        c.kind === "dpi" && i === stage - 1 ? c.value : le16(s, 5 + i * 2);
      packet[4 + i * 2] = v & 255;
      packet[5 + i * 2] = v >> 8;
    }
    packet[14] = dpi.stages.length;
  } else if (c.kind === "hertz") {
    const polling =
      state.polling ?? refuse("This firmware keeps polling in Launcher.");
    const count = Math.min(s[49] || 6, 6);
    const table = s.slice(43, 43 + count);
    const gear = table.indexOf(RATES.indexOf(c.value));
    if (!polling.rates.includes(c.value) || gear < 0)
      refuse("The mouse has no gear with that polling rate.");
    packet.splice(0, 3, 0x41, gear, gear);
    packet.splice(3, count, ...table);
    packet[9] = count;
  } else if (c.kind === "debounce") {
    if (!KEYCHRON_DEBOUNCE.includes(c.value)) refuse("Debounce is 0–20 ms.");
    packet.splice(0, 2, 0x43, c.value);
  } else {
    if (state[c.kind] === null)
      refuse("The mouse does not offer this setting.");
    const flags = s[15];
    const levelLod = (raw.features[3] & 0x10) !== 0;
    let lod = flags & 3;
    let ripple = (flags & 4) !== 0;
    let motion = (flags & 16) !== 0;
    if (c.kind === "lod")
      lod =
        model.lod.find(([, mm]) => mm === c.value)?.[0] ??
        refuse("That lift-off distance is not offered.");
    else if (c.kind === "ripple") ripple = c.value === true;
    else motion = c.value === true;
    packet[0] = 0x42;
    packet[1] = levelLod ? 0 : lod;
    packet[2] = ripple ? 1 : 2;
    packet[4] = motion ? 1 : 2;
    packet[6] = flags & 0x40 ? 2 : 1;
    packet[8] = s[52] & 1 ? 2 : 1;
    packet[11] = levelLod ? s[61] & 15 : 0;
  }
  return packet;
}

function holds(s: KeychronState, c: KeychronChange) {
  switch (c.kind) {
    case "dpi":
      return s.dpi?.stages[c.stage - 1] === c.value;
    case "active":
      return s.dpi?.active === c.value;
    case "hertz":
      return s.polling?.hertz === c.value;
    default:
      return s[c.kind] === c.value;
  }
}

async function withMouse<T>(
  device: KeychronHid,
  run: (model: KeychronModel) => Promise<T>,
) {
  const model = keychronModelFor(device);
  if (!model || !keychronMouseInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Keychron Launcher and try again.",
    );
  await device.open();
  try {
    return await run(model);
  } finally {
    await device.close().catch(() => {});
  }
}

export const readKeychronMouse = (device: KeychronHid, timeout = 1200) =>
  withMouse(device, async (m) => parse(m, await readRaw(device, timeout)));

/** Fresh read, one write (sent once), full read back. */
export const applyKeychronMouse = (
  device: KeychronHid,
  c: KeychronChange,
  timeout = 1200,
) =>
  withMouse(device, async (m) => {
    const packet = packetFor(m, await readRaw(device, timeout), c);
    await ask(device, 0xb5, packet, timeout);
    const after = parse(m, await readRaw(device, timeout));
    if (!holds(after, c))
      throw new Error("The mouse did not confirm the change.");
    return after;
  });
