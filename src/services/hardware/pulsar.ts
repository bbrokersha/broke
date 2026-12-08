import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import { atkPacket } from "./atk";
import data from "./pulsarMice.json";
import { isScyrox, scyroxModel } from "./scyrox";
import { isZaopin, zaopinModel } from "./zaopin";
import { isLamzuAtlantis, lamzuModel } from "./lamzu";

/**
 * Pulsar mice of the main "Bibimbap" mouse configurator (bbb.pulsar.gg/cMouse).
 *
 * Sources, read 2026-12-06: the vendor page's own script and its cfg.json
 * (catalogue 1.3.14), sensor.json, devicename.json and language options, read
 * as text; OpenATK (github.com/SunnybeeXD/OpenATK, f39989b, MIT),
 * docs/pulsar-protocol.md. Nothing is copied from the vendor's code. NOT
 * checked on a physical mouse.
 *
 * The framing is ATK's COMPX one (16 bytes on report 8, see atk.ts):
 * [command, status, address hi, address lo, length, data × 10, checksum].
 * Commands: 1 identity, 3 online, 4 battery, 7 write memory, 8 read memory,
 * 18 firmware version. Settings are pairs [value, 85 - value].
 *
 * Scyrox mice share the protocol and are described in scyrox.ts.
 *
 * For Pulsar, only vendor 0x3710 and the ids of the mouse configurator are claimed. The
 * eS Xlite, eS keyboards and the other Pulsar sites speak other protocols.
 * Buttons, macros, colours, lighting, sensor and turbo modes, angle tuning,
 * pairing, reset and firmware are never written.
 */
type Sensor = "x" | "5" | "m";
export type PulsarModel = {
  name: string;
  sensor: Sensor;
  /** Narrower limits than the sensor's own, where a brand has them. */
  step?: number;
  max?: number;
  /** Lift-off code on the wire → millimetres. */
  lod?: Record<number, number>;
  debounceMax?: number;
  /** Sleep is stored elsewhere on this model: leave it alone. */
  noSleep?: boolean;
  /** Sleep goes to 173 only, with no second timer at 183. */
  sleepOnly?: boolean;
  /** On its cable with no handshake or online check (Lamzu). */
  cable?: boolean;
  /** Its own rate codes (Hz → code), instead of PULSAR_RATES and the cap. */
  rates?: Record<number, number>;
  /** Extra codes that read as a rate but are never written. */
  rateAliases?: Record<number, number>;
  /** The rate is shown, not changed. */
  fixedRate?: boolean;
};
const VENDOR = 0x3710;
type Ids = { vendorId: number | null; productId: number | null };
export const isPulsar = (d: Ids) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  data.pids.includes(d.productId);
/** Every mouse this driver claims: Pulsar, Scyrox (scyrox.ts) and Zaopin (zaopin.ts). */
export const isPulsarFamily = (d: Ids) =>
  isPulsar(d) || isScyrox(d) || isZaopin(d) || isLamzuAtlantis(d);
export const pulsarInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.outputReports?.some((r) => r.reportId === 8));

/** The catalogue is indexed by the model id the mouse reports, from 1. */
export const pulsarModel = (mid: number): PulsarModel | null => {
  const row = data.models[mid - 1];
  return row ? { name: row[0], sensor: row[1] as Sensor } : null;
};

/** DPI ranges per sensor: [from, to, step, range bits]. */
const RANGES: Record<Sensor, [number, number, number, number][]> = {
  // Pulsar X1
  x: [
    [10, 10000, 10, 0],
    [10050, 30000, 50, 2],
    [30100, 32000, 100, 3],
  ],
  // PAW3950
  "5": [
    [50, 30000, 50, 0],
    [30100, 32000, 100, 1],
  ],
  // PAW3955
  m: [[50, 42000, 1, 0]],
};
const range = (sensor: Sensor, dpi: number) =>
  RANGES[sensor].find(
    ([from, to, step]) => dpi >= from && dpi <= to && dpi % step === 0,
  );
export const validPulsarDpi = (m: PulsarModel, v: number) =>
  Number.isInteger(v) &&
  !!range(m.sensor, v) &&
  v % (m.step ?? 1) === 0 &&
  v <= (m.max ?? Infinity);
/** Lift-off codes: the model's own table, else the sensor's. */
const lodTable = (m: PulsarModel): Record<number, number> =>
  m.lod ??
  (m.sensor === "m"
    ? Object.fromEntries(
        Array.from({ length: 11 }, (_, i) => [i + 1, (i + 7) / 10]),
      )
    : { 3: 0.7, 1: 1, 2: 2 });
export const pulsarDebounce = (m: PulsarModel) =>
  Array.from({ length: (m.debounceMax ?? 15) + 1 }, (_, i) => i);
export const pulsarLimits = (m: PulsarModel) => {
  const ranges = RANGES[m.sensor];
  return {
    min: Math.max(ranges[0][0], m.step ?? 0),
    max: m.max ?? ranges[ranges.length - 1][1],
    step: m.step ?? ranges[0][2],
    lod: Object.values(lodTable(m)).sort((x, y) => x - y),
  };
};

const pairOf = (v: number) => [v, (85 - v) & 255];
const check85 = (bytes: number[]) =>
  (85 - bytes.reduce((a, b) => a + b, 0)) & 255;

/** One axis as the code and range bits the mouse stores. */
function axisCode(sensor: Sensor, dpi: number) {
  const bits = range(sensor, dpi)![3];
  const half = bits & 1 ? dpi / 2 : dpi;
  const code =
    sensor === "x"
      ? bits & 2
        ? (half - 10050) / 50
        : half / 10 - 1
      : half / (sensor === "5" ? 50 : 1) - 1;
  return { code, bits };
}
function axisDpi(sensor: Sensor, code: number, bits: number) {
  let dpi = (code + 1) * (sensor === "x" ? 10 : sensor === "5" ? 50 : 1);
  if (sensor === "x" && bits & 2) dpi = dpi * 5 + 10000;
  return bits & 1 ? dpi * 2 : dpi;
}
/** A stage row, X and Y together. */
export function pulsarRow(sensor: Sensor, dpi: number) {
  const { code, bits } = axisCode(sensor, dpi);
  if (sensor === "m") {
    const nibble = ((code >> 16) << 2) | bits;
    const row = [
      code & 255,
      (code >> 8) & 255,
      code & 255,
      (code >> 8) & 255,
      nibble | (nibble << 4),
    ];
    return [...row, check85(row)];
  }
  const nibble = ((code >> 8) << 2) | bits;
  const row = [code & 255, code & 255, nibble | (nibble << 4)];
  return [...row, check85(row)];
}
/** null when the checksum does not match. */
function decodeRow(sensor: Sensor, r: number[]) {
  if (r[r.length - 1] !== check85(r.slice(0, -1))) return null;
  const wide = sensor === "m";
  const flags = r[wide ? 4 : 2];
  const axis = (nibble: number, low: number) =>
    axisDpi(sensor, low + ((nibble >> 2) << (wide ? 16 : 8)), nibble & 3);
  return {
    x: axis(flags & 15, wide ? r[0] + (r[1] << 8) : r[0]),
    y: axis(flags >> 4, wide ? r[2] + (r[3] << 8) : r[1]),
  };
}
const rowAddress = (sensor: Sensor, i: number) =>
  sensor === "m" ? 0x1b00 + 6 * i : 12 + 4 * i;

export const PULSAR_RATES: Record<number, number> = {
  125: 0x08,
  250: 0x04,
  500: 0x02,
  1000: 0x01,
  2000: 0x10,
  4000: 0x20,
  8000: 0x40,
};
/** Highest rate for the connection type the mouse reports. */
const CAPS = [1000, 4000, 1000, 8000, 2000, 8000];
/** Seconds; stored in units of 10. */
export const PULSAR_SLEEP = [10, 30, 60, 300, 600, 1800];

const CMD = {
  id: 1,
  online: 3,
  battery: 4,
  set: 7,
  get: 8,
  firmware: 18,
};
const A = {
  rate: 0,
  stages: 2,
  active: 4,
  lod: 10,
  debounce: 169,
  motion: 171,
  sleep: 173,
  snap: 175,
  ripple: 177,
  sensorSleep: 183,
};

export type PulsarState = {
  model: PulsarModel;
  mid: number;
  wired: boolean;
  firmware: string;
  battery: { percent: number; charging: boolean } | null;
  rates: number[];
  hertz: number | null;
  stages: { x: number; y: number }[];
  active: number;
  lod: number | null;
  debounce: number | null;
  sleep: number | null;
  motionSync: boolean | null;
  angleSnap: boolean | null;
  ripple: boolean | null;
};
export type PulsarChange =
  | { kind: "hertz" | "active" | "lod" | "debounce" | "sleep"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "motionSync" | "angleSnap" | "ripple"; value: boolean };

type Report = { reportId: number; data: DataView };
export interface PulsarHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (e: Report) => void): void;
  removeEventListener(type: "inputreport", listener: (e: Report) => void): void;
}
type Send = (
  command: number,
  address?: number,
  payload?: number[],
) => Promise<number[]>;

async function withPulsar<T>(
  device: PulsarHid,
  run: (send: Send) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isPulsarFamily(device) || !pulsarInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its receiver.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the maker's software and other tools, then try again.",
    );
  const once = (packet: Uint8Array) =>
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
        if (e.reportId !== 8 || d[0] !== packet[0] || d[1] !== 0) return;
        // A read reply must be for the address and length asked; for a write
        // the vendor page compares only the first three bytes.
        const echoed =
          packet[0] === CMD.get ? [2, 3, 4] : packet[0] === CMD.set ? [2] : [];
        if (echoed.some((i) => d[i] !== packet[i])) return;
        finish(d);
      };
      const timer = setTimeout(() => finish(null), timeout);
      device.addEventListener("inputreport", listener);
      device.sendReport(8, packet).catch((error) => {
        finish(null);
        reject(error);
      });
    });
  const send: Send = async (command, address = 0, payload = []) => {
    const packet = atkPacket(command, address, payload);
    // Reads may be asked again; a write goes out exactly once.
    for (let attempt = 0; attempt < (command === CMD.set ? 1 : 3); attempt++) {
      const reply = await once(packet);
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
  (await send(CMD.get, address, new Array(length).fill(0))).slice(
    5,
    5 + length,
  );
/** null when the pair does not add up. */
async function readPair(send: Send, address: number) {
  const [v, c] = await readMemory(send, address, 2);
  return ((v + c) & 255) === 85 ? v : null;
}

async function readState(send: Send, device: PulsarHid): Promise<PulsarState> {
  // The identity request carries four random bytes, as the vendor page does.
  const random = Array.from(crypto.getRandomValues(new Uint8Array(4)));
  const identify = () => send(CMD.id, 0, [...random, 0, 0, 0, 0]);
  if (isLamzuAtlantis(device)) {
    // Lamzu: the cable is not asked; a receiver's mouse may not answer yet.
    const id =
      device.productId === 0xf510 ? await identify().catch(() => null) : null;
    return readSettings(
      send,
      lamzuModel(
        device.productId!,
        device.productName ?? "",
        id ? id[9] : null,
        id ? id[10] : null,
      ),
      id ? id[10] : 0,
      device.productId === 0xf510 ? 0 : 2,
    );
  }
  const id = await identify();
  const [cid, mid, type] = [id[9], id[10], id[11]];
  const model = isScyrox(device)
    ? scyroxModel(device.productId, cid, mid)
    : isZaopin(device)
      ? zaopinModel(cid, mid)
      : cid === data.cid
        ? pulsarModel(mid)
        : null;
  if (!model)
    throw new Error(
      "The mouse reports a model BROKE does not know. Nothing was changed.",
    );
  if ((await send(CMD.online))[5] !== 1)
    throw new Error(
      "The receiver has no mouse connected (asleep, off or not paired). Wake the mouse and read again.",
    );
  return readSettings(send, model, mid, type);
}

async function readSettings(
  send: Send,
  model: PulsarModel,
  mid: number,
  type: number,
): Promise<PulsarState> {
  const firmware = await send(CMD.firmware);
  const battery = await send(CMD.battery);
  const count = await readPair(send, A.stages);
  const active = await readPair(send, A.active);
  if (!count || count > 8 || active === null || active >= count)
    throw unknownValues();
  const stages = [];
  for (let i = 0; i < count; i++) {
    const row = await readMemory(
      send,
      rowAddress(model.sensor, i),
      model.sensor === "m" ? 6 : 4,
    );
    const stage = decodeRow(model.sensor, row);
    if (!stage) throw unknownValues();
    stages.push(stage);
  }
  const code = await readPair(send, A.rate);
  const table = model.rates ?? PULSAR_RATES;
  const hertz =
    Object.entries(table).find(([, c]) => c === code) ??
    Object.entries(model.rateAliases ?? {})
      .filter(([c]) => Number(c) === code)
      .map(([, hz]) => [String(hz), code] as const)[0];
  const lod = await readPair(send, A.lod);
  const debounce = await readPair(send, A.debounce);
  const sleep = model.noSleep ? null : await readPair(send, A.sleep);
  const flag = async (address: number) => {
    const v = await readPair(send, address);
    return v === 0 || v === 1 ? v === 1 : null;
  };
  const cap = CAPS[type] ?? 1000;
  return {
    model,
    mid,
    wired: type === 2 || type === 3,
    firmware: `${firmware[5]}.${firmware[6].toString(16).padStart(2, "0")}`,
    battery:
      battery[5] <= 100
        ? { percent: battery[5], charging: battery[6] === 1 }
        : null,
    rates: Object.keys(table)
      .map(Number)
      .filter((r) => model.rates || r <= cap),
    hertz: hertz ? Number(hertz[0]) : null,
    stages,
    active: active + 1,
    lod: lod === null ? null : (lodTable(model)[lod] ?? null),
    debounce:
      debounce !== null && debounce <= (model.debounceMax ?? 15)
        ? debounce
        : null,
    sleep: sleep ? sleep * 10 : null,
    motionSync: await flag(A.motion),
    angleSnap: await flag(A.snap),
    ripple: await flag(A.ripple),
  };
}

export const readPulsar = (device: PulsarHid, timeout = 600) =>
  withPulsar(device, (send) => readState(send, device), timeout);

function validate(change: PulsarChange, s: PulsarState) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!s.stages[stage - 1])
      refuse(`The mouse has ${s.stages.length} stages.`);
    if (change.kind === "dpi" && !validPulsarDpi(s.model, change.value))
      refuse("That DPI is outside the sensor's range or step.");
    return;
  }
  if (s[change.kind] === null)
    refuse("The mouse does not report this setting.");
  if (change.kind === "hertz" && s.model.fixedRate)
    refuse(
      "Over this receiver the rate is not changed: the receiver may reconnect after it.",
    );
  if (change.kind === "hertz" && !s.rates.includes(change.value))
    refuse("This connection does not offer that polling rate.");
  if (
    change.kind === "lod" &&
    !pulsarLimits(s.model).lod.includes(change.value)
  )
    refuse("That lift-off distance is not offered for this mouse.");
  if (
    change.kind === "debounce" &&
    !pulsarDebounce(s.model).includes(change.value)
  )
    refuse(`Debounce is 0–${s.model.debounceMax ?? 15} ms.`);
  if (change.kind === "sleep" && !PULSAR_SLEEP.includes(change.value))
    refuse("Choose a listed sleep time.");
}

const holds = (change: PulsarChange, s: PulsarState) =>
  change.kind === "dpi"
    ? s.stages[change.stage - 1]?.x === change.value &&
      s.stages[change.stage - 1]?.y === change.value
    : s[change.kind] === change.value;

/** Fresh read, one setting written, full read back. */
export const applyPulsar = (
  device: PulsarHid,
  change: PulsarChange,
  timeout = 600,
): Promise<PulsarState> =>
  withPulsar(
    device,
    async (send) => {
      const before = await readState(send, device);
      validate(change, before);
      const sensor = before.model.sensor;
      const pair = (address: number, v: number) =>
        send(CMD.set, address, pairOf(v));
      if (change.kind === "dpi")
        await send(
          CMD.set,
          rowAddress(sensor, change.stage - 1),
          pulsarRow(sensor, change.value),
        );
      else if (change.kind === "active") await pair(A.active, change.value - 1);
      else if (change.kind === "hertz")
        await pair(A.rate, (before.model.rates ?? PULSAR_RATES)[change.value]);
      else if (change.kind === "lod")
        await pair(
          A.lod,
          Number(
            Object.entries(lodTable(before.model)).find(
              ([, mm]) => mm === change.value,
            )![0],
          ),
        );
      else if (change.kind === "debounce") await pair(A.debounce, change.value);
      else if (change.kind === "sleep") {
        // The vendor page keeps the sensor's own timer in step.
        await pair(A.sleep, change.value / 10);
        if (!before.model.sleepOnly)
          await pair(A.sensorSleep, change.value / 10);
      } else
        await pair(
          { motionSync: A.motion, angleSnap: A.snap, ripple: A.ripple }[
            change.kind
          ],
          Number(change.value),
        );
      const after = await readState(send, device);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
