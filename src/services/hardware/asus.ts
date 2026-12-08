import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import data from "./asusMice.json";

/**
 * ASUS ROG / TUF mice as libratbag drives them (github.com/libratbag/
 * libratbag, 1aec93b, src/asus.c, asus.h, driver-asus.c and
 * data/devices/asus-*.device, read 2026-11-30). The model list is data
 * parsed from the .device files; the protocol is re-written here.
 *
 *  - 64-byte packets: command (uint16, little-endian) then parameters;
 *    the reply is the next 64-byte input report, its first two bytes
 *    0xAAFF when the mouse is asleep, disconnected or not ready.
 *    Commands start with 0x12, 0x50 or 0x51, so the vendor interface has
 *    no report ids: BROKE uses it only when it declares report 0.
 *  - Behind the Omni receiver (0B05:1ACE) the same packet goes in report
 *    3, and the mouse is identified by the serial number it returns.
 *  - Settings are readable, so every change is sent, saved (0x0350) and
 *    read back.
 * Not checked on a physical ASUS mouse by BROKE.
 *
 * Battery (added 2026-12-07): request 0x12 0x07, percent in byte 4 and
 * charging in byte 9 (0% while the mouse sleeps), from the OpenMouse
 * protocol library (github.com/OpenMouse-Project/mouse-protocol, 7b3b657,
 * AGPL-3.0, docs/asus-harpe-ace-mini.md and src/asus, read as text). They
 * measured it on a Harpe Ace Mini; BROKE asks only the Harpe Ace models
 * they mark as having a battery.
 */
export interface AsusHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
export type AsusQuirk =
  | "DOUBLE_DPI"
  | "STRIX_PROFILE"
  | "RAW_BRIGHTNESS"
  | "SEPARATE_XY_DPI"
  | "SEPARATE_LEDS"
  | "BUTTONS_SECONDARY"
  | "OMNI_RECEIVER"
  | "LED_V2"
  | "SETTINGS_V2";
export type AsusModel = {
  name: string;
  productIds: number[];
  profiles: number;
  buttons: number;
  leds: number;
  dpis: number;
  wireless: boolean;
  dpiRange: number[] | null;
  quirks: AsusQuirk[];
  ledModes?: string[];
  omniSignature?: string;
};
export const asusModels = data.models as AsusModel[];

const ASUS = 0x0b05;
const OMNI = 0x1ace;
export const ASUS_RATES = [125, 250, 500, 1000];
export const ASUS_DEBOUNCE = [4, 8, 12, 16, 20, 24, 28, 32];
const CMD = {
  getProfile: 0x0012,
  getLeds: 0x0312,
  getSettings: 0x0412,
  setLed: 0x2851,
  setSetting: 0x3151,
  setProfile: 0x0250,
  save: 0x0350,
  omniIdentify: 0x1212,
  getBattery: 0x0712,
};
/** Harpe Ace (Aim Lab Edition, Mini): OpenMouse reads their battery. */
const BATTERY_PIDS = [0x1a92, 0x1a94, 0x1b63, 0x1b65];
export const asusHasBattery = (m: AsusModel) =>
  m.productIds.some((id) => BATTERY_PIDS.includes(id));
const FIELD = { rate: 0, response: 1, snapping: 2 };
/** asus.h: what the mouse says when it is asleep or not ready. */
const STATUS_ERROR = 0xaaff;

export const asusModelFor = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === ASUS
    ? (asusModels.find((m) => m.productIds.includes(d.productId ?? -1)) ?? null)
    : null;
const isOmni = (d: { productId: number | null }) => d.productId === OMNI;

/** The vendor interface that carries the packets (report 0, or 3 on Omni). */
export const asusInterface = (d: BrowserHidDevice) =>
  !!asusModelFor(d) &&
  d.collections.some(
    (c) =>
      c.usagePage >= 0xff00 &&
      !!c.outputReports?.some((r) => r.reportId === (isOmni(d) ? 3 : 0)),
  );

/** Default names of the LED modes by index (driver-asus.c ASUS_LED_MODE). */
const LED_MODE_NAMES = [
  "Static",
  "Breathing",
  "Colour cycle",
  "Rainbow wave",
  "Reactive",
  "Custom",
  "Battery",
];
const RATBAG_MODE_NAMES: Record<string, string> = {
  ON: "Static",
  BREATHING: "Breathing",
  CYCLE: "Colour cycle",
  OFF: "Off",
};
/** Modes the mouse offers: index on the wire and a name. */
export function asusLedModes(m: AsusModel) {
  if (!m.ledModes)
    return LED_MODE_NAMES.map((name, index) => ({ index, name }));
  // A model's LedModes override names its own mode numbers.
  return m.ledModes.map((mode, index) => ({
    index,
    name: `${RATBAG_MODE_NAMES[mode] ?? mode} (mode ${index})`,
  }));
}
/** Brightness on the wire: 0–4, 0–100 % (LED_V2) or a raw byte. */
export const asusBrightnessMax = (m: AsusModel) =>
  m.quirks.includes("RAW_BRIGHTNESS")
    ? 255
    : m.quirks.includes("LED_V2")
      ? 100
      : 4;

class Session {
  private waiting: ((r: number[]) => void) | null = null;
  constructor(
    private device: AsusHid,
    private timeout: number,
  ) {}
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const reply = Array.from(
      new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
    );
    const w = this.waiting;
    this.waiting = null;
    w?.(reply);
  };
  async open() {
    if (!asusInterface(this.device))
      throw new Error("The mouse's control interface is not available.");
    if (!(await released(this.device)))
      throw new Error(
        "The mouse connection is busy. Close Armoury Crate and try again.",
      );
    await this.device.open();
    this.device.addEventListener("inputreport", this.input);
  }
  async close() {
    this.device.removeEventListener("inputreport", this.input);
    await this.device.close().catch(() => {});
  }
  /** asus_query: one request; the next input report is its reply. */
  query(cmd: number, params: number[] = []) {
    const raw = new Uint8Array(64);
    raw.set([cmd & 0xff, cmd >> 8, ...params]);
    const omni = isOmni(this.device);
    return new Promise<number[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        reject(new Error("The mouse did not answer. Wake it and try again."));
      }, this.timeout);
      this.waiting = (reply) => {
        clearTimeout(timer);
        if ((reply[0] | (reply[1] << 8)) === STATUS_ERROR)
          reject(
            new Error(
              "The mouse is asleep, disconnected or not ready. Wake it and try again.",
            ),
          );
        else resolve(reply);
      };
      // Omni: report 3 carries the first 63 bytes of the same packet.
      this.device
        .sendReport(omni ? 3 : 0, omni ? raw.slice(0, 63) : raw)
        .catch((e) => {
          clearTimeout(timer);
          this.waiting = null;
          reject(e instanceof Error ? e : new Error(String(e)));
        });
    });
  }
}

const u16 = (r: number[], i: number) => r[i] | (r[i + 1] << 8);

export type AsusLed = {
  mode: number;
  brightness: number;
  rgb: [number, number, number];
};
export type AsusState = {
  model: AsusModel;
  profile: { current: number; count: number };
  /** DPI per preset (X and Y; equal unless the model keeps them apart). */
  dpi: { x: number; y: number }[];
  /** Active preset, or null when the mouse does not say. */
  activeDpi: number | null;
  rate: number | null;
  debounce: number | null;
  snapping: boolean;
  leds: AsusLed[];
  firmware: string;
  /** null: not asked of this model, asleep, or no answer. */
  battery: { percent: number; charging: boolean } | null;
};

async function identifyOmni(s: Session) {
  const r = await s.query(CMD.omniIdentify, [0x02]);
  const serial = String.fromCharCode(...r.slice(4, 16));
  // libratbag: the longest OmniSignature that prefixes the serial.
  const model = asusModels
    .filter((m) => m.omniSignature && serial.startsWith(m.omniSignature))
    .sort((a, b) => b.omniSignature!.length - a.omniSignature!.length)[0];
  if (!model)
    throw new Error(
      "The mouse behind this Omni receiver is not described in BROKE.",
    );
  return model;
}

async function readState(
  s: Session,
  device: AsusHid,
  known?: AsusModel,
): Promise<AsusState> {
  const model =
    known ?? (isOmni(device) ? await identifyOmni(s) : asusModelFor(device)!);
  const q = new Set(model.quirks);
  // Profile data: results[] start at byte 2 of the reply.
  const p = await s.query(CMD.getProfile);
  const current =
    model.profiles > 1 ? p[2 + (q.has("STRIX_PROFILE") ? 7 : 8)] : 0;
  const activeDpi = p[2 + 9] ? p[2 + 9] - 1 : null;
  const firmware = [p[2 + 13], p[2 + 12], p[2 + 11]]
    .map((v) => v.toString(16).padStart(2, "0").toUpperCase())
    .join(".");

  const r = await s.query(CMD.getSettings, [0]);
  const n = model.dpis;
  // SETTINGS_V2 changes the 4-preset layout: single bytes, no doubling.
  const v2 = q.has("SETTINGS_V2") && n === 4;
  const double = q.has("DOUBLE_DPI") && !v2;
  const decode = (raw: number, twice: boolean) =>
    (raw * 50 + 50) * (twice ? 2 : 1);
  let dpi = Array.from({ length: n }, (_, i) => {
    const d = decode(u16(r, 4 + i * 2), double);
    return { x: d, y: d };
  });
  // After the presets: rate, button response, angle snapping.
  const at = 4 + n * 2;
  const rateIndex = v2 ? r[at] & 0x07 : u16(r, at);
  const debounceIndex = v2 ? r[at + 2] : u16(r, at + 2);
  const snapping = v2 ? r[at + 4] !== 0 : u16(r, at + 4) !== 0;
  if (q.has("SEPARATE_XY_DPI")) {
    const xy = await s.query(CMD.getSettings, [2]);
    const twice = q.has("DOUBLE_DPI") && !q.has("SETTINGS_V2");
    dpi = Array.from({ length: n }, (_, i) => ({
      x: decode(u16(xy, 4 + i * 4), twice),
      y: decode(u16(xy, 6 + i * 4), twice),
    }));
  }

  const leds: AsusLed[] = [];
  const perLed = q.has("SEPARATE_LEDS") || q.has("LED_V2");
  const all = model.leds && !perLed ? await s.query(CMD.getLeds, [0]) : null;
  for (let i = 0; i < model.leds; i++) {
    const l = all ?? (await s.query(CMD.getLeds, [i]));
    const o = all ? 4 + i * 5 : 4;
    leds.push({
      mode: l[o],
      brightness: l[o + 1],
      rgb: [l[o + 2], l[o + 3], l[o + 4]],
    });
  }
  // The mouse answers 0% while it sleeps: shown as unknown.
  const b = asusHasBattery(model)
    ? await s.query(CMD.getBattery).catch(() => null)
    : null;
  const battery =
    b && b[0] === 0x12 && b[1] === 0x07 && b[4] > 0 && b[4] <= 100
      ? { percent: b[4], charging: b[9] > 0 }
      : null;
  return {
    model,
    battery,
    profile: { current, count: model.profiles },
    dpi,
    activeDpi,
    rate: ASUS_RATES[rateIndex] ?? null,
    debounce: ASUS_DEBOUNCE[debounceIndex] ?? null,
    snapping,
    leds,
    firmware,
  };
}

async function withMouse<T>(
  device: AsusHid,
  run: (s: Session) => Promise<T>,
  timeout: number,
) {
  const s = new Session(device, timeout);
  await s.open();
  try {
    return await run(s);
  } finally {
    await s.close();
  }
}

export const readAsus = (device: AsusHid, timeout = 1000) =>
  withMouse(device, (s) => readState(s, device), timeout);

export type AsusChange =
  | { kind: "profile"; index: number }
  | { kind: "dpi"; index: number; dpi: number }
  | { kind: "rate"; hz: number }
  | { kind: "debounce"; ms: number }
  | { kind: "snapping"; on: boolean }
  | {
      kind: "led";
      index: number;
      mode: number;
      brightness: number;
      rgb: [number, number, number];
    };

/** The request for one change (command and parameters), checked first. */
export function asusRequest(
  model: AsusModel,
  c: AsusChange,
): { cmd: number; params: number[] } {
  const n = model.dpis;
  switch (c.kind) {
    case "profile":
      if (
        !Number.isInteger(c.index) ||
        c.index < 0 ||
        c.index >= model.profiles
      )
        throw new Error(`Profiles are 1 to ${model.profiles}.`);
      return { cmd: CMD.setProfile, params: [c.index] };
    case "dpi": {
      if (!model.dpiRange) throw new Error("No DPI range for this mouse.");
      const [min, max, step] = model.dpiRange;
      if (!Number.isInteger(c.index) || c.index < 0 || c.index >= n)
        throw new Error("No such DPI preset.");
      if (
        !Number.isInteger(c.dpi) ||
        c.dpi < min ||
        c.dpi > max ||
        (c.dpi - min) % step
      )
        throw new Error(`DPI is ${min} to ${max} in steps of ${step}.`);
      // asus_set_dpi: halve on DOUBLE_DPI models, then (dpi − 50) / 50.
      const dpi = model.quirks.includes("DOUBLE_DPI")
        ? Math.floor(c.dpi / 2)
        : c.dpi;
      const raw = Math.floor((dpi - 50) / 50);
      return {
        cmd: CMD.setSetting,
        params: [c.index, 0, raw & 0xff, raw >> 8],
      };
    }
    case "rate": {
      const i = ASUS_RATES.indexOf(c.hz);
      if (i < 0) throw new Error("Report rate is 125, 250, 500 or 1000 Hz.");
      return { cmd: CMD.setSetting, params: [n + FIELD.rate, 0, i] };
    }
    case "debounce": {
      const i = ASUS_DEBOUNCE.indexOf(c.ms);
      if (i < 0)
        throw new Error("Button response is 4 to 32 ms in steps of 4.");
      return { cmd: CMD.setSetting, params: [n + FIELD.response, 0, i] };
    }
    case "snapping":
      return {
        cmd: CMD.setSetting,
        params: [n + FIELD.snapping, 0, c.on ? 1 : 0],
      };
    case "led": {
      if (!Number.isInteger(c.index) || c.index < 0 || c.index >= model.leds)
        throw new Error("No such light.");
      if (!asusLedModes(model).some((m) => m.index === c.mode))
        throw new Error("This light has no such mode.");
      const top = asusBrightnessMax(model);
      if (
        !Number.isInteger(c.brightness) ||
        c.brightness < 0 ||
        c.brightness > top
      )
        throw new Error(`Brightness is 0 to ${top}.`);
      if (!c.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
        throw new Error("Colour channels are 0 to 255.");
      return {
        cmd: CMD.setLed,
        params: [c.index, 0, c.mode, c.brightness, ...c.rgb],
      };
    }
  }
}

/** Does a fresh reading show the change? */
function shows(state: AsusState, c: AsusChange) {
  switch (c.kind) {
    case "profile":
      return state.profile.current === c.index;
    case "dpi":
      return state.dpi[c.index]?.x === c.dpi;
    case "rate":
      return state.rate === c.hz;
    case "debounce":
      return state.debounce === c.ms;
    case "snapping":
      return state.snapping === c.on;
    case "led": {
      const l = state.leds[c.index];
      return (
        !!l &&
        l.mode === c.mode &&
        l.brightness === c.brightness &&
        l.rgb.every((v, i) => v === c.rgb[i])
      );
    }
  }
}

/**
 * Send one change and save it to the current profile (libratbag saves
 * after a profile's changes; a profile switch is not saved), then read
 * everything again and require the change to show.
 */
export function applyAsus(device: AsusHid, c: AsusChange, timeout = 1000) {
  return withMouse(
    device,
    async (s) => {
      const before = await readState(s, device);
      const { cmd, params } = asusRequest(before.model, c);
      await s.query(cmd, params);
      if (c.kind !== "profile") await s.query(CMD.save);
      const after = await readState(s, device, before.model);
      if (!shows(after, c))
        throw new Error("The mouse did not confirm the change.");
      return after;
    },
    timeout,
  );
}
