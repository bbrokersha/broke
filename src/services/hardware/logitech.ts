import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import {
  checkLedColors,
  readBrightness,
  readKeyBlock,
  readLighting,
  writeBrightness,
  writeKeyBlock,
  writeLedColors,
  writeLedEffect,
  writeLedHost,
  type FieldKey,
  type LogiBrightness,
  type LogiKeyBlock,
  type LogiLighting,
} from "./logitechLighting";

/**
 * Logitech HID++ 2.0 mice and keyboards (wired, Bluetooth, or through a
 * Unifying / Bolt / Lightspeed / Nano receiver).
 *
 * Sources, read 2026-11-30: Solaar (github.com/pwr-Solaar/Solaar, master:
 * lib/logitech_receiver/base.py, base_usb.py, hidpp20.py,
 * hidpp20_constants.py, settings_templates.py, common.py) and libratbag
 * (src/hidpp20.c/.h). Implemented from them, not copied. The one physical
 * device BROKE has checked is a G102 LIGHTSYNC (docs/HARDWARE_SUPPORT.md).
 *
 * Long report 0x11 (19 bytes after the id):
 *   [device index, feature index, (function << 4) | software id, params…]
 * Device index 0xFF for a device on its own cable / Bluetooth; 1–6 for a
 * device paired to a receiver. Feature indexes come from the root feature
 * (index 0, function 0: getFeature(id) → index). Errors: [idx, 0xFF,
 * feature, address, code] (HID++ 2.0) or report 0x10 [idx, 0x8F, …].
 */
export interface LogiHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
export const LOGITECH = 0x046d;
/** The HID++ interface: a collection that takes long report 0x11. */
export const hidppInterface = (d: BrowserHidDevice) =>
  d.vendorId === LOGITECH &&
  d.collections.some((c) => c.outputReports?.some((r) => r.reportId === 0x11));
/** Receiver product ids (base_usb.py). */
const receivers = new Set([
  0xc548, 0xc52b, 0xc532, 0xc52f, 0xc518, 0xc51a, 0xc51b, 0xc521, 0xc525,
  0xc526, 0xc52e, 0xc531, 0xc534, 0xc535, 0xc537, 0xc539, 0xc53a, 0xc53d,
  0xc53f, 0xc541, 0xc545, 0xc547, 0xc54d, 0xc517,
]);
export const isLogiReceiver = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === LOGITECH && d.productId !== null && receivers.has(d.productId);

export const F = {
  ROOT: 0x0000,
  NAME: 0x0005,
  BATTERY: 0x1000,
  UNIFIED_BATTERY: 0x1004,
  SMART_SHIFT: 0x2110,
  SMART_SHIFT_ENHANCED: 0x2111,
  HIRES_WHEEL: 0x2121,
  DPI: 0x2201,
  EXT_DPI: 0x2202,
  REPORT_RATE: 0x8060,
  EXT_REPORT_RATE: 0x8061,
  ONBOARD: 0x8100,
} as const;
const SW_ID = 0x0b; // high bit set: never mistaken for a notification

export type LogiBattery = { percent: number | null; status: string };
const batteryStatus = [
  "Discharging",
  "Charging",
  "Almost full",
  "Full",
  "Charging slowly",
  "Invalid battery",
  "Thermal error",
];
export const extRates = [125, 250, 500, 1000, 2000, 4000, 8000];
export type LogiState = {
  name: string;
  battery: LogiBattery | null;
  dpi: {
    value: number;
    choices: number[];
    /** 0x2202: X and Y can differ; BROKE keeps them equal. */
    extended: boolean;
    /** Lift-off distance: 0 low, 1 medium, 2 high (0x2202 only). */
    lod: number | null;
  } | null;
  rate: { hz: number; choices: number[]; extended: boolean } | null;
  smartShift: {
    freespin: boolean;
    threshold: number;
    enhanced: boolean;
  } | null;
  wheel: { hires: boolean; invert: boolean; canInvert: boolean } | null;
  onboard: { onboard: boolean } | null;
  lighting: LogiLighting | null;
  brightness: LogiBrightness | null;
  keyBlock: LogiKeyBlock | null;
};
export type LogiChange =
  | { kind: "dpi"; value: number }
  | { kind: "lod"; value: number }
  | { kind: "rate"; hz: number }
  | { kind: "smartShift"; freespin: boolean; threshold: number }
  | { kind: "wheel"; hires: boolean; invert: boolean }
  | { kind: "onboard"; onboard: boolean }
  | { kind: "ledHost"; on: boolean }
  | {
      kind: "ledEffect";
      zone: number;
      id: number;
      values: Partial<Record<FieldKey, number>>;
    }
  | { kind: "ledColors"; colors: number[] }
  | { kind: "brightness"; value: number }
  | { kind: "keyBlock"; mask: number };

/** Expand a DPI list reply: values, with 0xE000|step meaning "every step up to the next value". */
export function parseDpiList(bytes: number[]) {
  const list: number[] = [];
  for (let i = 0; i + 1 < bytes.length;) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    if (v === 0) break;
    if (v >> 13 === 0b111) {
      const step = v & 0x1fff;
      const last = (bytes[i + 2] << 8) | bytes[i + 3];
      if (!list.length || !step || last <= list[list.length - 1])
        throw new Error("The mouse sent an invalid DPI list.");
      for (let d = list[list.length - 1] + step; d <= last; d += step)
        list.push(d);
      i += 4;
    } else {
      list.push(v);
      i += 2;
    }
  }
  return list;
}

export class LogiSession {
  index = 0xff;
  private features = new Map<number, number>();
  private pending: {
    match: (d: Uint8Array, id: number) => "ok" | "error" | null;
    resolve: (d: Uint8Array) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private device: LogiHid,
    private timeout = 1500,
  ) {}
  get productId() {
    return this.device.productId;
  }
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const p = this.pending;
    if (!p || (e.reportId !== 0x10 && e.reportId !== 0x11)) return;
    const d = new Uint8Array(
      e.data.buffer,
      e.data.byteOffset,
      e.data.byteLength,
    );
    const r = p.match(d, e.reportId);
    if (!r) return;
    clearTimeout(p.timer);
    this.pending = null;
    if (r === "ok") p.resolve(d.slice());
    else
      p.reject(
        new Error(
          `The device refused the request (HID++ error ${d[4] ?? d[3]}).`,
        ),
      );
  };
  /** One HID++ call on a feature index; resolves with the parameters. */
  call(index: number, fn: number, params: number[] = []) {
    const run = () =>
      new Promise<Uint8Array>((resolve, reject) => {
        const address = (fn << 4) | SW_ID;
        const packet = new Uint8Array(19);
        packet.set([this.index, index, address, ...params]);
        this.pending = {
          match: (d, id) => {
            if (d[0] !== this.index && d[0] !== (this.index ^ 0xff))
              return null;
            if (d[1] === index && d[2] === address) return "ok";
            if (d[1] === 0xff && d[2] === index && d[3] === address)
              return "error";
            if (
              id === 0x10 &&
              d[1] === 0x8f &&
              d[2] === index &&
              d[3] === address
            )
              return "error";
            return null;
          },
          resolve: (d) => resolve(d.slice(3)),
          reject,
          timer: setTimeout(() => {
            this.pending = null;
            reject(
              new Error(
                "The device did not answer. Wake it (move it or press a key) and try again.",
              ),
            );
          }, this.timeout),
        };
        this.device.sendReport(0x11, packet).catch((e) => {
          if (this.pending) clearTimeout(this.pending.timer);
          this.pending = null;
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
  /** Feature index for a feature id (0 = not supported). */
  async feature(id: number) {
    if (id === F.ROOT) return 0;
    if (!this.features.has(id)) {
      const r = await this.call(0, 0, [id >> 8, id & 0xff]);
      this.features.set(id, r[0]);
    }
    return this.features.get(id)!;
  }
  async open() {
    if (!hidppInterface(this.device))
      throw new Error(
        "The Logitech HID++ interface is missing. Connect it again.",
      );
    if (!(await released(this.device)))
      throw new Error(
        "The device connection is busy. Close Logitech G HUB / Options+ and try again.",
      );
    await this.device.open();
    this.device.addEventListener("inputreport", this.input);
    // A receiver: find the paired device that answers (slots 1–6).
    const slots = isLogiReceiver(this.device) ? [1, 2, 3, 4, 5, 6] : [0xff];
    for (const slot of slots) {
      this.index = slot;
      try {
        const v = await this.call(0, 1, [0, 0, 0x5a]); // getProtocolVersion
        if (v[0] >= 2) return;
      } catch {
        // empty slot or HID++ 1.0 only
      }
    }
    throw new Error(
      "No HID++ 2.0 device answered. Switch the mouse or keyboard on (it may be asleep).",
    );
  }
  async close() {
    this.device.removeEventListener("inputreport", this.input);
    const p = this.pending;
    this.pending = null;
    if (p) {
      clearTimeout(p.timer);
      p.reject(new Error("Device connection closed."));
    }
    await this.device.close().catch(() => {});
  }
}

export async function withLogi<T>(
  device: LogiHid,
  run: (s: LogiSession) => Promise<T>,
) {
  const s = new LogiSession(device);
  try {
    await s.open();
    return await run(s);
  } finally {
    await s.close();
  }
}

async function readName(s: LogiSession) {
  const f = await s.feature(F.NAME);
  if (!f) return null;
  const length = (await s.call(f, 0))[0];
  let name = "";
  while (name.length < length) {
    const chunk = await s.call(f, 1, [name.length]);
    const text = String.fromCharCode(...chunk.slice(0, length - name.length));
    if (!text) break;
    name += text;
  }
  return name.replace(/\0+$/, "") || null;
}
async function readBattery(s: LogiSession): Promise<LogiBattery | null> {
  const unified = await s.feature(F.UNIFIED_BATTERY);
  if (unified) {
    const r = await s.call(unified, 1);
    return {
      percent: r[0] || null,
      status: batteryStatus[r[2]] ?? "Unknown",
    };
  }
  const old = await s.feature(F.BATTERY);
  if (old) {
    const r = await s.call(old, 0);
    return { percent: r[0] || null, status: batteryStatus[r[2]] ?? "Unknown" };
  }
  return null;
}
/**
 * Extended adjustable DPI (0x2202, Solaar `ExtendedAdjustableDpi`): one
 * sensor, a list per axis, and a lift-off distance. The reply to function 5 is
 * [sensor, X, X default, Y, Y default, LOD]; function 6 writes the same
 * layout. A current value of 0 means "use the default".
 */
async function readExtDpi(s: LogiSession, f: number) {
  const caps = (await s.call(f, 1, [0]))[2];
  const hasY = !!(caps & 0x01);
  const hasLod = !!(caps & 0x02);
  const list = async (axis: number) => {
    const bytes: number[] = [];
    for (let i = 0; i < 256; i++) {
      const r = await s.call(f, 2, [0, axis, i]);
      bytes.push(...r.slice(3));
      if (bytes.length >= 2 && !bytes.at(-1) && !bytes.at(-2)) break;
    }
    return parseDpiList(bytes);
  };
  const choices = await list(0);
  const r = await s.call(f, 5);
  const pick = (a: number, b: number) =>
    (r[a] << 8) | r[a + 1] || (r[b] << 8) | r[b + 1];
  const x = pick(1, 3);
  if (!choices.includes(x))
    throw new Error("The mouse reported a DPI it does not list.");
  if (hasY) {
    const y = pick(5, 7);
    if (!(await list(1)).includes(y))
      throw new Error("The mouse reported a Y DPI it does not list.");
  }
  const lod = hasLod ? r[9] : null;
  if (lod !== null && lod > 2)
    throw new Error("The mouse reported an unknown lift-off distance.");
  return { value: x, choices, extended: true, lod };
}
async function readDpi(s: LogiSession) {
  const ext = await s.feature(F.EXT_DPI);
  if (ext) return readExtDpi(s, ext);
  const f = await s.feature(F.DPI);
  if (!f) return null;
  const bytes: number[] = [];
  for (let i = 0; i < 16; i++) {
    const r = await s.call(f, 1, [0, 0, i]);
    bytes.push(...r.slice(1));
    if (
      bytes.some((_, j) => j % 2 === 0 && bytes[j] === 0 && bytes[j + 1] === 0)
    )
      break;
  }
  const choices = parseDpiList(bytes);
  const r = await s.call(f, 2, [0]);
  let value = (r[1] << 8) | r[2];
  if (!value) value = (r[3] << 8) | r[4]; // 0 = use the default
  return { value, choices, extended: false, lod: null };
}
async function readRate(s: LogiSession) {
  const ext = await s.feature(F.EXT_REPORT_RATE);
  if (ext) {
    const flags = (await s.call(ext, 1))
      .slice(0, 2)
      .reduce((a, b) => (a << 8) | b, 0);
    const choices = extRates.filter((_, i) => flags & (1 << i));
    const hz = extRates[(await s.call(ext, 2))[0]];
    return { hz, choices, extended: true };
  }
  const f = await s.feature(F.REPORT_RATE);
  if (!f) return null;
  const mask = (await s.call(f, 0))[0];
  const choices: number[] = [];
  for (let i = 0; i < 8; i++)
    if (mask & (1 << i)) choices.push(Math.round(1000 / (i + 1)));
  const ms = (await s.call(f, 1))[0];
  return { hz: Math.round(1000 / ms), choices, extended: false };
}
async function readSmartShift(s: LogiSession) {
  const enhanced = await s.feature(F.SMART_SHIFT_ENHANCED);
  const f = enhanced || (await s.feature(F.SMART_SHIFT));
  if (!f) return null;
  const r = await s.call(f, enhanced ? 1 : 0);
  return { freespin: r[0] === 1, threshold: r[1], enhanced: !!enhanced };
}
async function readWheel(s: LogiSession) {
  const f = await s.feature(F.HIRES_WHEEL);
  if (!f) return null;
  const caps = await s.call(f, 0);
  const mode = (await s.call(f, 1))[0];
  return {
    hires: !!(mode & 0x02),
    invert: !!(mode & 0x04),
    canInvert: !!(caps[1] & 0x08),
  };
}
async function readOnboard(s: LogiSession) {
  const f = await s.feature(F.ONBOARD);
  if (!f) return null;
  return { onboard: (await s.call(f, 2))[0] === 0x01 };
}
async function snapshot(s: LogiSession): Promise<LogiState> {
  return {
    name: (await readName(s)) ?? "Logitech device",
    battery: await readBattery(s),
    dpi: await readDpi(s),
    rate: await readRate(s),
    smartShift: await readSmartShift(s),
    wheel: await readWheel(s),
    onboard: await readOnboard(s),
    lighting: await readLighting(s).catch(() => null),
    brightness: await readBrightness(s).catch(() => null),
    keyBlock: await readKeyBlock(s).catch(() => null),
  };
}
export const readLogi = (device: LogiHid) => withLogi(device, snapshot);

/** Change one setting, then read everything again and check it took. */
export function applyLogi(device: LogiHid, change: LogiChange) {
  return withLogi(device, async (s) => {
    const before = await snapshot(s);
    if (change.kind === "dpi" || change.kind === "lod") {
      if (!before.dpi) throw new Error("No DPI control on this device.");
      if (change.kind === "lod" && before.dpi.lod === null)
        throw new Error("This mouse has no lift-off distance setting.");
      if (change.kind === "lod" && ![0, 1, 2].includes(change.value))
        throw new Error("Lift-off distance is low, medium or high.");
      if (change.kind === "dpi" && !before.dpi.choices.includes(change.value))
        throw new Error("This DPI value is not offered by the device.");
      const dpi = change.kind === "dpi" ? change.value : before.dpi.value;
      if (before.dpi.extended) {
        const f = await s.feature(F.EXT_DPI);
        const lod =
          change.kind === "lod" ? change.value : (before.dpi.lod ?? 0);
        const caps = (await s.call(f, 1, [0]))[2];
        // A mouse with a Y axis gets the same value on both, as G HUB does.
        const y = caps & 0x01 ? dpi : 0;
        await s.call(f, 6, [
          0,
          dpi >> 8,
          dpi & 0xff,
          y >> 8,
          y & 0xff,
          caps & 0x02 ? lod : 0,
        ]);
      } else {
        const f = await s.feature(F.DPI);
        await s.call(f, 3, [0, dpi >> 8, dpi & 0xff]);
      }
    } else if (change.kind === "rate") {
      if (!before.rate?.choices.includes(change.hz))
        throw new Error("This report rate is not offered by the device.");
      if (before.rate.extended)
        await s.call(await s.feature(F.EXT_REPORT_RATE), 3, [
          extRates.indexOf(change.hz),
        ]);
      else
        await s.call(await s.feature(F.REPORT_RATE), 2, [
          Math.round(1000 / change.hz),
        ]);
    } else if (change.kind === "smartShift") {
      if (!before.smartShift) throw new Error("No SmartShift on this device.");
      if (change.threshold < 1 || change.threshold > 255)
        throw new Error("Threshold is 1 to 255.");
      const f = await s.feature(
        before.smartShift.enhanced ? F.SMART_SHIFT_ENHANCED : F.SMART_SHIFT,
      );
      await s.call(f, before.smartShift.enhanced ? 2 : 1, [
        change.freespin ? 1 : 2,
        change.threshold,
      ]);
    } else if (change.kind === "wheel") {
      if (!before.wheel) throw new Error("No high-resolution wheel.");
      const f = await s.feature(F.HIRES_WHEEL);
      const mode = (await s.call(f, 1))[0];
      const next =
        (mode & ~0x06) | (change.hires ? 0x02 : 0) | (change.invert ? 0x04 : 0);
      await s.call(f, 2, [next]);
    } else if (change.kind === "onboard") {
      if (!before.onboard) throw new Error("No onboard profiles.");
      await s.call(await s.feature(F.ONBOARD), 1, [change.onboard ? 1 : 2]);
    } else if (change.kind === "ledHost") {
      if (!before.lighting)
        throw new Error("No lighting control on this device.");
      await writeLedHost(s, before.lighting, change.on);
    } else if (change.kind === "ledEffect") {
      if (!before.lighting)
        throw new Error("No lighting control on this device.");
      if (!before.lighting.readable && !before.lighting.sendOnly)
        throw new Error(
          "This device does not report its lighting, so BROKE could not confirm a change.",
        );
      // Effects only take hold under host control.
      if (!before.lighting.host) await writeLedHost(s, before.lighting, true);
      await writeLedEffect(
        s,
        before.lighting,
        change.zone,
        change.id,
        change.values,
      );
    } else if (change.kind === "ledColors") {
      if (!before.lighting)
        throw new Error("No lighting control on this device.");
      checkLedColors(before.lighting, change.colors);
      if (!before.lighting.host) await writeLedHost(s, before.lighting, true);
      await writeLedColors(s, before.lighting, change.colors);
    } else if (change.kind === "brightness") {
      if (!before.brightness) throw new Error("No brightness control.");
      await writeBrightness(s, before.brightness, change.value);
    } else {
      if (!before.keyBlock) throw new Error("No key blocking on this device.");
      await writeKeyBlock(s, before.keyBlock, change.mask);
    }
    const after = await snapshot(s);
    const ok =
      change.kind === "dpi"
        ? after.dpi?.value === change.value
        : change.kind === "lod"
          ? after.dpi?.lod === change.value
          : change.kind === "rate"
            ? after.rate?.hz === change.hz
            : change.kind === "smartShift"
              ? after.smartShift?.freespin === change.freespin &&
                (change.freespin ||
                  after.smartShift?.threshold === change.threshold)
              : change.kind === "wheel"
                ? after.wheel?.hires === change.hires &&
                  after.wheel?.invert === change.invert
                : change.kind === "onboard"
                  ? after.onboard?.onboard === change.onboard
                  : change.kind === "ledHost"
                    ? after.lighting?.host === change.on
                    : change.kind === "ledEffect" || change.kind === "ledColors"
                      ? ledConfirmed(after, change)
                      : change.kind === "brightness"
                        ? after.brightness?.value === change.value
                        : after.keyBlock?.mask === change.mask;
    if (!ok)
      throw new Error(
        change.kind === "dpi" || change.kind === "lod" || change.kind === "rate"
          ? "The device did not confirm the change. If onboard memory is on, switch it to host mode first."
          : "The device did not confirm the change. Read it again before retrying.",
      );
    return after;
  });
}

/**
 * The zone now reports the requested effect with every value that was sent.
 * A send-only device reports just who controls its lighting.
 */
function ledConfirmed(
  after: LogiState,
  change: Extract<LogiChange, { kind: "ledEffect" | "ledColors" }>,
) {
  if (after.lighting?.sendOnly) return after.lighting.host;
  if (change.kind === "ledColors") return false;
  const now = after.lighting?.zones.find(
    (z) => z.index === change.zone,
  )?.current;
  if (!now || now.id !== change.id || !after.lighting?.host) return false;
  return Object.entries(change.values).every(
    ([k, v]) => now.values[k as FieldKey] === v,
  );
}
