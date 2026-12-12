import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Logitech G PRO X 2 LIGHTSPEED headset (dongle 046D:0AF7) over the
 * "Centurion" transport.
 *
 * Sources, read 2026-12-12: HeadsetControl (lib/devices/
 * logitech_gpro_x2_lightspeed.hpp and protocols/logitech_centurion_protocol.hpp)
 * and Solaar (centurion.py, centurion_constants.py, settings_templates.py
 * `HeadsetSidetone`, `HeadsetAutoSleep`, `HeadsetOnboardEQ`). Implemented from
 * them, not copied. Not checked on a physical headset by BROKE.
 *
 * Transport: vendor collection (usage page 0xFFA0), report 0x51, 63 data
 * bytes. A frame is [length = payload + 1, flags, payload…]. A payload for
 * the dongle is [feature index, (function & 0xF0) | 1, params…]. The headset
 * sits behind the dongle's bridge feature (0x0003): the payload becomes
 * [bridge index, 0x11, size hi, size lo, 0x00, sub index, (fn & 0xF0) | 1,
 * params…], split into fragments of 56 / 60 bytes above 56. The bridge answers
 * with an acknowledgement (software id 1) and then the reply with software id
 * 0: [bridge, 0x10, size hi, lo, 0x00, sub index, fn, params…].
 * Sub-device features are found with Root.getFeature → [index, flags,
 * version]; index 0 means absent.
 */
export interface CenturionHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
export const LOGITECH_VENDOR = 0x046d;
const PRODUCT = 0x0af7;
const REPORT = 0x51;
const FRAME = 63; // data bytes after the report id
const SW = 0x01;
export const isCenturionHeadset = (d: BrowserHidDevice) =>
  d.vendorId === LOGITECH_VENDOR &&
  d.productId === PRODUCT &&
  d.collections.some(
    (c) =>
      c.usagePage === 0xffa0 &&
      c.outputReports?.some((r) => r.reportId === REPORT),
  );

/** By ids only: for a device already normalised (no collections left). */
export const isCenturionProduct = (d: {
  vendorId: number | null;
  productId: number | null;
}) => d.vendorId === LOGITECH_VENDOR && d.productId === PRODUCT;

export const CF = {
  ROOT: 0x0000,
  FEATURE_SET: 0x0001,
  BRIDGE: 0x0003,
  BATTERY: 0x0104,
  AUTO_SLEEP: 0x0108,
  SIDETONE: 0x0604,
  ONBOARD_EQ: 0x0636,
} as const;

export class HeadsetOffline extends Error {
  constructor() {
    super("The headset is off or out of range. Switch it on and try again.");
  }
}
class NotSupported extends Error {}

type Info = { index: number; flags: number; version: number };

export class CenturionSession {
  private frames: Uint8Array[] = [];
  private waiter: ((f: Uint8Array | null) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private bridge: number | null = null;
  private features = new Map<number, Info>();
  constructor(
    private device: CenturionHid,
    private timeout = 2000,
  ) {}
  private input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    if (e.reportId !== REPORT) return;
    const d = new Uint8Array(
      e.data.buffer,
      e.data.byteOffset,
      e.data.byteLength,
    );
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w(d.slice());
    } else this.frames.push(d.slice());
  };
  private next() {
    const f = this.frames.shift();
    if (f) return Promise.resolve(f);
    return new Promise<Uint8Array | null>((resolve) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        resolve(null);
      }, this.timeout);
      this.waiter = (frame) => {
        clearTimeout(timer);
        resolve(frame);
      };
    });
  }
  private async payload() {
    const f = await this.next();
    if (!f)
      throw new Error(
        "The headset dongle did not answer. Unplug and reconnect it.",
      );
    const length = f[0];
    if (length <= 1 || length > FRAME - 1)
      throw new Error("The headset dongle sent a malformed frame.");
    return f.slice(2, 1 + length);
  }
  private send(payload: number[], flags = 0) {
    if (payload.length > FRAME - 2)
      throw new Error("Centurion payload too long for one frame.");
    const data = new Uint8Array(FRAME);
    data[0] = payload.length + 1;
    data[1] = flags;
    data.set(payload, 2);
    return this.device.sendReport(REPORT, data);
  }
  private serial<T>(run: () => Promise<T>) {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
  private isConnectionEvent(reply: Uint8Array) {
    return (
      this.bridge !== null &&
      reply.length >= 4 &&
      reply[0] === this.bridge &&
      reply[1] === 0x00
    );
  }
  /** A request to the dongle itself. */
  private async direct(index: number, fn: number, params: number[] = []) {
    await this.send([index, (fn & 0xf0) | SW, ...params]);
    for (let i = 0; i < 8; i++) {
      const reply = await this.payload();
      if (reply.length < 2) continue;
      if (this.isConnectionEvent(reply)) {
        if (reply[3] === 0) throw new HeadsetOffline();
        continue;
      }
      if (reply[0] === index) return reply.slice(2);
    }
    throw new Error("The headset dongle gave no matching reply.");
  }
  /** A request to the headset through the bridge. */
  private async bridged(sub: number, fn: number, params: number[] = []) {
    if (this.bridge === null) throw new Error("Bridge not initialised.");
    const message = [0x00, sub, (fn & 0xf0) | SW, ...params];
    if (message.length > 0x0fff)
      throw new Error("Centurion bridge message is too long.");
    const prefix = [
      this.bridge,
      0x10 | SW,
      (message.length >> 8) & 0x0f,
      message.length & 0xff,
    ];
    if (message.length <= 56) await this.send([...prefix, ...message]);
    else {
      let offset = 0;
      for (let frag = 0; offset < message.length; frag++) {
        const size = Math.min(frag === 0 ? 56 : 60, message.length - offset);
        const more = offset + size < message.length;
        const chunk = message.slice(offset, offset + size);
        await this.send(
          frag === 0 ? [...prefix, ...chunk] : chunk,
          (frag << 1) | (more ? 1 : 0),
        );
        offset += size;
      }
    }
    let acked = false;
    for (let i = 0; i < 8; i++) {
      const reply = await this.payload();
      if (
        reply.length >= 4 &&
        reply[0] === 0xff &&
        reply[1] === this.bridge &&
        reply[2] === (0x10 | SW)
      )
        throw new HeadsetOffline();
      if (reply.length < 2 || reply[0] !== this.bridge) continue;
      if (this.isConnectionEvent(reply)) {
        if (reply[3] === 0) throw new HeadsetOffline();
        continue;
      }
      if (reply[1] >> 4 !== 1) continue;
      if ((reply[1] & 0x0f) === SW) {
        acked = true;
        continue;
      }
      if ((reply[1] & 0x0f) !== 0) continue;
      if (reply.length < 6 || reply[4] !== 0x00) continue;
      const rejected = reply[5] === 0xff && reply[6] === sub;
      if (reply[5] !== sub && !rejected) continue;
      if (rejected) throw new Error("The headset rejected the request.");
      if (reply.length < 7) throw new Error("Malformed headset reply.");
      return reply.slice(7);
    }
    throw new Error(
      acked
        ? "The headset did not send its reply."
        : "The headset dongle did not acknowledge the request.",
    );
  }
  private async feature(id: number) {
    const known = this.features.get(id);
    if (known) return known;
    if (this.bridge === null) {
      const r = await this.direct(0, 0, [CF.BRIDGE >> 8, CF.BRIDGE & 0xff]);
      if (!r.length || r[0] === 0)
        throw new Error("This dongle has no headset bridge.");
      this.bridge = r[0];
    }
    const r = await this.bridged(0, 0, [id >> 8, id & 0xff]);
    if (!r.length || (r[0] === 0 && id !== CF.ROOT)) throw new NotSupported();
    const info = { index: r[0], flags: r[1] ?? 0, version: r[2] ?? 0 };
    this.features.set(id, info);
    return info;
  }
  /** One call on a headset feature; resolves with the parameters. */
  call(id: number, fn: number, params: number[] = []) {
    return this.serial(async () => {
      const f = await this.feature(id);
      return this.bridged(f.index, fn, params);
    });
  }
  version(id: number) {
    return this.serial(async () => (await this.feature(id)).version);
  }
  async open() {
    if (!isCenturionHeadset(this.device))
      throw new Error(
        "The Logitech headset interface is missing. Reconnect the dongle.",
      );
    if (!(await released(this.device)))
      throw new Error(
        "The headset connection is busy. Close Logitech G HUB and try again.",
      );
    await this.device.open();
    this.device.addEventListener("inputreport", this.input);
    this.frames = [];
  }
  async close() {
    this.device.removeEventListener("inputreport", this.input);
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w(null);
    }
    await this.device.close().catch(() => {});
  }
}

export async function withCenturion<T>(
  device: CenturionHid,
  run: (s: CenturionSession) => Promise<T>,
) {
  const s = new CenturionSession(device);
  try {
    await s.open();
    return await run(s);
  } finally {
    await s.close();
  }
}

/** The G HUB presets of the five-band playback equaliser (dB). */
export const EQ_PRESETS: { name: string; gains: number[] }[] = [
  { name: "Flat", gains: [0, 0, 0, 0, 0] },
  { name: "Bass Boost", gains: [4, 2, 0, 0, 0] },
  { name: "Team Chat", gains: [-1, 2, 1, 3, 3] },
  { name: "Shooter", gains: [-1, -1, 4, 3, 2] },
  { name: "MOBA", gains: [0, 1, 1, 2, 4] },
];
export type EqBand = { frequency: number; gain: number; q: number };
export type HeadsetState = {
  battery: { percent: number; status: string } | null;
  sidetone: { percent: number; step: number; steps: number } | null;
  autoSleep: { minutes: number } | null;
  eq: { bands: EqBand[]; min: number; max: number } | null;
};
export type HeadsetChange =
  | { kind: "sidetone"; percent: number }
  | { kind: "autoSleep"; minutes: number }
  | { kind: "eq"; gains: number[] };

const optional = async <T>(read: () => Promise<T>) => {
  try {
    return await read();
  } catch (e) {
    if (e instanceof NotSupported) return null;
    throw e;
  }
};
async function readBattery(s: CenturionSession) {
  const r = await s.call(CF.BATTERY, 0);
  if (r[0] > 100)
    throw new Error("The headset reported a battery above 100 %.");
  const state = r[2] ?? 0;
  return {
    percent: r[0],
    status:
      state === 1 || state === 2
        ? "Charging"
        : state === 3
          ? "Full"
          : "Discharging",
  };
}
async function readSidetone(s: CenturionSession) {
  const v = await s.version(CF.SIDETONE);
  const r = await s.call(CF.SIDETONE, 0);
  const step = v > 1 ? r[3] : r[2];
  // Version 2 reports how many gain steps there are; version 1 has 0…100.
  let steps = 101;
  if (v > 1) {
    const info = await s.call(CF.SIDETONE, 0x20).catch(() => null);
    if (info && info[2] > 1) steps = info[2];
  }
  if (step >= steps)
    throw new Error("The headset reported a sidetone level it does not offer.");
  return { percent: Math.round((step * 100) / (steps - 1)), step, steps };
}
async function sleepLayout(s: CenturionSession) {
  const v = await s.version(CF.AUTO_SLEEP);
  const size = v >= 4 ? 3 : v >= 3 ? 2 : 1;
  return { size, slot: size === 2 ? 1 : 0 };
}
async function readAutoSleep(s: CenturionSession) {
  const { slot } = await sleepLayout(s);
  const r = await s.call(CF.AUTO_SLEEP, 0);
  if (r.length <= slot) throw new Error("Unexpected auto-sleep reply.");
  return { minutes: r[slot] };
}
async function readEq(s: CenturionSession) {
  const info = await s.call(CF.ONBOARD_EQ, 0);
  if (info.length < 5) throw new Error("Unexpected equaliser reply.");
  const r = await s.call(CF.ONBOARD_EQ, 0x10, [0]);
  if (r.length < 2) throw new Error("Unexpected equaliser reply.");
  const bands: EqBand[] = [];
  for (let i = 0, at = 2; i < r[1] && at + 3 < r.length; i++, at += 4)
    bands.push({
      frequency: (r[at] << 8) | r[at + 1],
      gain: (r[at + 2] << 24) >> 24,
      q: r[at + 3],
    });
  if (!bands.length)
    throw new Error("The headset reported no equaliser bands.");
  return { bands, min: -12, max: 12 };
}
async function snapshot(s: CenturionSession): Promise<HeadsetState> {
  return {
    battery: await optional(() => readBattery(s)),
    sidetone: await optional(() => readSidetone(s)),
    autoSleep: await optional(() => readAutoSleep(s)),
    eq: await optional(() => readEq(s)),
  };
}
export const readCenturion = (device: CenturionHid) =>
  withCenturion(device, snapshot);

// --- equaliser payload (HeadsetControl buildOnboardEqPayload) ---------------
const llround = (x: number) => (x < 0 ? -Math.round(-x) : Math.round(x));
const int32 = (x: number) => Math.max(-2147483648, Math.min(2147483647, x));
/** Clear the low byte of a two's-complement value. */
const dropLow = (x: number) => Math.floor(x / 256) * 256;
function quantize(c: number[]) {
  const scales = [2 ** 31, 2 ** 30, 2 ** 31, 2 ** 30, 2 ** 31];
  const words: number[] = [];
  c.forEach((v, i) => {
    const q = dropLow(int32(llround(v * scales[i])));
    words.push((q >> 16) & 0xffff, q & 0xffff);
  });
  return words;
}
function biquad(frequency: number, gain: number, q: number, rate: number) {
  const amp = 10 ** (gain / 40);
  const w0 = (2 * Math.PI * frequency) / rate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / amp;
  return [
    (1 + alpha * amp) / a0,
    (-2 * cos) / a0,
    (1 - alpha * amp) / a0,
    (-2 * cos) / a0,
    (1 - alpha / amp) / a0,
  ];
}
function eqSection(bands: EqBand[], rate: number, type: number) {
  const raw = bands.map((b) =>
    biquad(b.frequency, b.gain, Math.max(0.1, b.q), rate),
  );
  const maxB0 = Math.max(1, ...raw.map((c) => Math.abs(c[0])));
  const rescale = maxB0 * 1.19;
  const words: number[] = [bands.length];
  for (const c of raw)
    words.push(
      ...quantize([c[0] / rescale, c[1] / rescale, c[2] / rescale, c[3], c[4]]),
    );
  const rq = dropLow(int32(llround(rescale * 67108864)));
  words.push((rq >> 16) & 0xffff, rq & 0xffff);
  const count = bands.length * 10 + 3;
  const out = [type, 0x00, count & 0xff, (count >> 8) & 0xff];
  for (const w of words) out.push(w & 0xff, (w >> 8) & 0xff);
  return out;
}
export function eqPayload(slot: number, bands: EqBand[]) {
  const out = [slot, bands.length];
  for (const b of bands)
    out.push((b.frequency >> 8) & 0xff, b.frequency & 0xff, b.gain & 0xff, b.q);
  out.push(0x05, 0x5a, 0xe3, 0x00, 0x03, 0x0e, 0x00, 0x02, 0x00, 0x00, 0x00);
  out.push(...eqSection(bands, 48000, 0x01), ...eqSection(bands, 16000, 0x02));
  return out;
}

const stepFor = (percent: number, steps: number) =>
  Math.max(0, Math.min(steps - 1, Math.round(((steps - 1) * percent) / 100)));

/** Change one setting, then read everything again and check it took. */
export function applyCenturion(device: CenturionHid, change: HeadsetChange) {
  return withCenturion(device, async (s) => {
    const before = await snapshot(s);
    if (change.kind === "sidetone") {
      if (!before.sidetone) throw new Error("No sidetone on this headset.");
      if (
        !Number.isInteger(change.percent) ||
        change.percent < 0 ||
        change.percent > 100
      )
        throw new Error("Sidetone is 0 to 100.");
      const step = stepFor(change.percent, before.sidetone.steps);
      const v = await s.version(CF.SIDETONE);
      await s.call(
        CF.SIDETONE,
        0x10,
        v > 1 ? [0x01, 0xff, step] : [0x01, step],
      );
    } else if (change.kind === "autoSleep") {
      if (!before.autoSleep)
        throw new Error("No auto-sleep timer on this headset.");
      if (
        !Number.isInteger(change.minutes) ||
        change.minutes < 0 ||
        change.minutes > 255
      )
        throw new Error("Auto sleep is 0 to 255 minutes.");
      const { size, slot } = await sleepLayout(s);
      // The other timers ride along in the same write and must be kept.
      const now = Array.from(await s.call(CF.AUTO_SLEEP, 0)).slice(0, size);
      while (now.length < size) now.push(0);
      now[slot] = change.minutes;
      await s.call(CF.AUTO_SLEEP, 0x10, now);
    } else {
      if (!before.eq) throw new Error("No equaliser on this headset.");
      if (change.gains.length !== before.eq.bands.length)
        throw new Error("One gain per equaliser band is needed.");
      for (const g of change.gains)
        if (!Number.isInteger(g) || g < before.eq.min || g > before.eq.max)
          throw new Error(
            `Equaliser gain is ${before.eq.min} to ${before.eq.max} dB.`,
          );
      await s.call(
        CF.ONBOARD_EQ,
        0x20,
        eqPayload(
          0,
          before.eq.bands.map((b, i) => ({ ...b, gain: change.gains[i] })),
        ),
      );
    }
    const after = await snapshot(s);
    const ok =
      change.kind === "sidetone"
        ? after.sidetone?.step ===
          stepFor(change.percent, before.sidetone?.steps ?? 101)
        : change.kind === "autoSleep"
          ? after.autoSleep?.minutes === change.minutes
          : !!after.eq?.bands.every((b, i) => b.gain === change.gains[i]);
    if (!ok)
      throw new Error(
        "The headset did not confirm the change. Read it again before retrying.",
      );
    return after;
  });
}
