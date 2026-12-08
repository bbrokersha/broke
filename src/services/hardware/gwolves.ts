import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * G-Wolves mice of the 16-byte "JM" family (mouse.fit web hub).
 *
 * Source, read 2026-12-06: OpenATK (github.com/SunnybeeXD/OpenATK, f39989b,
 * MIT), docs/gwolves-protocol.md and its gwolves/ page, written from the hub's
 * code. NOT checked on a physical mouse, there or by BROKE. The older G-Wolves
 * models on the 64-byte protocol are not included.
 *
 * Output and input report 8, 16 bytes: [command, 0, address hi, address lo,
 * length, payload…, checksum]. Settings live in memory, mostly as pairs
 * [value, 85 - value]. Magnetic switches, calibration, colours, buttons,
 * macros, profile switching, reset and firmware are never written.
 */
export type GWolvesModel = {
  name: string;
  sensor: "3950" | "3955";
};
const MODELS: (GWolvesModel & { mid: number; pid: number })[] = (
  [
    [2, 0x5418, "HTS Plus", "3950"],
    [4, 0x4718, "Lycan", "3950"],
    [5, 0x5618, "HTXU", "3950"],
    [6, 0x4719, "Lycan", "3955"],
    [7, 0x5619, "HTXU", "3955"],
    [8, 0x5419, "HTS Plus", "3955"],
    [9, 0x3619, "Fenrir Pro", "3955"],
    [10, 0x2719, "HTX Mini", "3955"],
    [11, 0x5219, "HTS Plus Pro", "3955"],
    [12, 0x4219, "WARG", "3955"],
    [17, 0x3519, "Fenrir Asym", "3955"],
  ] as const
).map(([mid, pid, name, sensor]) => ({ mid, pid, name, sensor }));
const VENDOR = 0x33e4;
/** Every model shares this receiver; the mouse is asked which one it is. */
const RECEIVER = 0x3854;
type Ids = { vendorId: number | null; productId: number | null };
export const isGWolves = (d: Ids) =>
  d.vendorId === VENDOR &&
  (d.productId === RECEIVER || MODELS.some((m) => m.pid === d.productId));
export const gwolvesName = (d: Ids) => {
  const wired = MODELS.find((m) => m.pid === d.productId);
  return wired ? `G-Wolves ${wired.name}` : "G-Wolves receiver";
};
export const gwolvesInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.outputReports?.some((r) => r.reportId === 8));

export const gwolvesLimits = (m: GWolvesModel) =>
  m.sensor === "3950"
    ? { min: 50, max: 32000, step: 50, lod: [0.7, 1, 2] }
    : { min: 50, max: 40000, step: 1, lod: [0.7, 0.9, 1.2, 1.4, 1.6] };
export const validGWolvesDpi = (m: GWolvesModel, v: number) => {
  const { min, max, step } = gwolvesLimits(m);
  return Number.isInteger(v) && v >= min && v <= max && v % step === 0;
};
export const GW_RATES: Record<number, number> = {
  125: 0x08,
  250: 0x04,
  500: 0x02,
  1000: 0x01,
  2000: 0x10,
  4000: 0x20,
  8000: 0x40,
};
/** Seconds; stored in units of 10. */
export const GW_SLEEP = [60, 120, 300, 600, 900, 1800];

const CMD = { id: 1, battery: 4, set: 7, get: 8, profile: 14, firmware: 18 };
const NOTIFY = 10;
const A = {
  rate: 0,
  stages: 2,
  active: 4,
  lod: 10,
  motion: 171,
  sleep: 173,
  snap: 175,
  ripple: 177,
  competitive: 225,
};
const check85 = (bytes: number[]) =>
  (85 - bytes.reduce((a, b) => a + b, 0)) & 255;

export function gwolvesRow(sensor: GWolvesModel["sensor"], dpi: number) {
  if (sensor === "3955") {
    const c = dpi - 1;
    const high = ((c >> 16) << 2) | ((c >> 16) << 6);
    const row = [c & 255, (c >> 8) & 255, c & 255, (c >> 8) & 255, high & 255];
    return [...row, check85(row)];
  }
  const c = dpi / 50 - 1;
  const high = ((c >> 8) << 2) | ((c >> 8) << 6);
  const row = [c & 255, c & 255, high & 255];
  return [...row, check85(row)];
}
/** null when the checksum does not match. */
function decodeRow(sensor: GWolvesModel["sensor"], r: number[]) {
  const wide = sensor === "3955";
  if (r[r.length - 1] !== check85(r.slice(0, -1))) return null;
  const high = r[wide ? 4 : 2];
  let x = wide
    ? r[0] + (r[1] << 8) + (((high & 12) >> 2) << 16) + 1
    : (r[0] + (((high & 12) >> 2) << 8) + 1) * 50;
  let y = wide
    ? r[2] + (r[3] << 8) + (((high & 192) >> 6) << 16) + 1
    : (r[1] + (((high & 192) >> 6) << 8) + 1) * 50;
  // The low two bits double the values.
  for (const bit of [1, 2])
    if (high & bit) {
      x *= 2;
      y *= 2;
    }
  return { x, y };
}
const rowAddress = (sensor: GWolvesModel["sensor"], i: number) =>
  sensor === "3955" ? 0x1b00 + 6 * i : 12 + 4 * i;

export type GWolvesState = {
  model: GWolvesModel;
  firmware: string;
  profile: number | null;
  battery: { percent: number; charging: boolean } | null;
  rates: number[];
  hertz: number | null;
  stages: { x: number; y: number }[];
  active: number;
  lod: number | null;
  motionSync: boolean | null;
  angleSnap: boolean | null;
  ripple: boolean | null;
  competitive: boolean | null;
  sleep: number | null;
};
export type GWolvesChange =
  | { kind: "hertz" | "active" | "lod" | "sleep"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | {
      kind: "motionSync" | "angleSnap" | "ripple" | "competitive";
      value: boolean;
    };

export interface GWolvesHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (e: Report) => void): void;
  removeEventListener(type: "inputreport", listener: (e: Report) => void): void;
}
type Report = { reportId: number; data: DataView };
type Send = (
  command: number,
  address?: number,
  length?: number,
  payload?: number[],
) => Promise<number[]>;

async function withGWolves<T>(
  device: GWolvesHid,
  run: (send: Send) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isGWolves(device) || !gwolvesInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its receiver.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close other configurators and try again.",
    );
  const once = (command: number, packet: Uint8Array) =>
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
        if (e.reportId !== 8 || d[0] === NOTIFY || d[0] !== command) return;
        finish(d);
      };
      const timer = setTimeout(() => finish(null), timeout);
      device.addEventListener("inputreport", listener);
      device.sendReport(8, packet).catch((error) => {
        finish(null);
        reject(error);
      });
    });
  const send: Send = async (command, address = 0, length = 0, payload = []) => {
    const packet = new Uint8Array(16);
    packet.set([command, 0, address >> 8, address & 255, length, ...payload]);
    // The report id is part of the checksum.
    packet[15] = check85([8, ...packet.slice(0, 15)]);
    // Reads may be asked again; a write goes out exactly once.
    for (let attempt = 0; attempt < (command === CMD.set ? 1 : 3); attempt++) {
      const reply = await once(command, packet);
      if (reply) return reply;
    }
    throw new Error(
      "The mouse did not answer. Move it to wake it, then read again.",
    );
  };
  await device.open();
  try {
    return await run(send);
  } finally {
    await device.close().catch(() => {});
  }
}

const unknownValues = () =>
  new Error(
    "The mouse reported values BROKE does not recognise. Nothing was changed.",
  );
const readMemory = async (send: Send, address: number, length: number) =>
  (await send(CMD.get, address, length)).slice(5, 5 + length);
/** null when the pair does not add up. */
async function readPair(send: Send, address: number) {
  const [v, c] = await readMemory(send, address, 2);
  return ((v + c) & 255) === 85 ? v : null;
}

async function readState(
  device: GWolvesHid,
  send: Send,
): Promise<GWolvesState> {
  const firmware = await send(CMD.firmware);
  let model = MODELS.find((m) => m.pid === device.productId);
  let cap = 8000;
  if (!model) {
    const random = Array.from(crypto.getRandomValues(new Uint8Array(4)));
    const r = await send(CMD.id, 0, 8, random);
    // The hub treats a model id of 0 as 2.
    model = MODELS.find((m) => m.mid === (r[10] || 2));
    if (r[11] === 1) cap = 4000;
  }
  if (!model)
    throw new Error(
      "This receiver reports a mouse BROKE does not know. Nothing was changed.",
    );
  const profile = (await send(CMD.profile))[5] + 1;
  const battery = await send(CMD.battery);
  const count = await readPair(send, A.stages);
  const active = await readPair(send, A.active);
  if (!count || count > 7 || active === null || active >= count)
    throw unknownValues();
  const stages = [];
  for (let i = 0; i < count; i++) {
    const row = await readMemory(
      send,
      rowAddress(model.sensor, i),
      model.sensor === "3955" ? 6 : 4,
    );
    const stage = decodeRow(model.sensor, row);
    if (!stage) throw unknownValues();
    stages.push(stage);
  }
  const code = await readPair(send, A.rate);
  const hertz = Object.entries(GW_RATES).find(([, c]) => c === code);
  const lod = await readPair(send, A.lod);
  const limits = gwolvesLimits(model);
  const flag = async (address: number) => {
    const v = await readPair(send, address);
    return v === 0 || v === 1 ? v === 1 : null;
  };
  const sleep = await readPair(send, A.sleep);
  return {
    model,
    firmware: `${firmware[5].toString(16)}.${firmware[6].toString(16).padStart(2, "0")}`,
    profile,
    battery:
      battery[5] <= 100
        ? { percent: battery[5], charging: battery[6] === 1 }
        : null,
    rates: Object.keys(GW_RATES)
      .map(Number)
      .filter((r) => r <= cap),
    hertz: hertz ? Number(hertz[0]) : null,
    stages,
    active: active + 1,
    lod:
      lod === null
        ? null
        : model.sensor === "3950"
          ? ({ 3: 0.7, 1: 1, 2: 2 }[lod] ?? null)
          : (limits.lod[lod - 1] ?? null),
    motionSync: await flag(A.motion),
    angleSnap: await flag(A.snap),
    ripple: await flag(A.ripple),
    competitive: await flag(A.competitive),
    sleep: sleep ? sleep * 10 : null,
  };
}

export const readGWolves = (device: GWolvesHid, timeout = 600) =>
  withGWolves(device, (send) => readState(device, send), timeout);

function validate(change: GWolvesChange, s: GWolvesState) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!s.stages[stage - 1])
      refuse(`The mouse has ${s.stages.length} stages.`);
    if (change.kind === "dpi" && !validGWolvesDpi(s.model, change.value))
      refuse("That DPI is outside the sensor's range or step.");
    return;
  }
  if (s[change.kind] === null)
    refuse("The mouse does not report this setting.");
  if (change.kind === "hertz" && !s.rates.includes(change.value))
    refuse("This connection does not offer that polling rate.");
  if (
    change.kind === "lod" &&
    !gwolvesLimits(s.model).lod.includes(change.value)
  )
    refuse("That lift-off distance is not offered for this mouse.");
  if (change.kind === "sleep" && !GW_SLEEP.includes(change.value))
    refuse("Choose a listed sleep time.");
}

const holds = (change: GWolvesChange, s: GWolvesState) =>
  change.kind === "dpi"
    ? s.stages[change.stage - 1]?.x === change.value &&
      s.stages[change.stage - 1]?.y === change.value
    : s[change.kind] === change.value;

/** Fresh read, one setting written, full read back. */
export const applyGWolves = (
  device: GWolvesHid,
  change: GWolvesChange,
  timeout = 600,
): Promise<GWolvesState> =>
  withGWolves(
    device,
    async (send) => {
      const before = await readState(device, send);
      validate(change, before);
      const write = (address: number, bytes: number[]) =>
        send(CMD.set, address, bytes.length, bytes);
      const pair = (address: number, v: number) =>
        write(address, [v, (85 - v) & 255]);
      const sensor = before.model.sensor;
      if (change.kind === "dpi")
        await write(
          rowAddress(sensor, change.stage - 1),
          gwolvesRow(sensor, change.value),
        );
      else if (change.kind === "active") await pair(A.active, change.value - 1);
      else if (change.kind === "hertz")
        await pair(A.rate, GW_RATES[change.value]);
      else if (change.kind === "lod")
        await pair(
          A.lod,
          sensor === "3950"
            ? { 0.7: 3, 1: 1, 2: 2 }[change.value as 1]
            : gwolvesLimits(before.model).lod.indexOf(change.value) + 1,
        );
      else if (change.kind === "sleep") await pair(A.sleep, change.value / 10);
      else {
        const address = {
          motionSync: A.motion,
          angleSnap: A.snap,
          ripple: A.ripple,
          competitive: A.competitive,
        }[change.kind];
        await pair(address, Number(change.value));
      }
      const after = await readState(device, send);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
