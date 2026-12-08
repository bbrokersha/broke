import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * AULA HERO84 HE (magnetic, ByteTech platform, VID 0x372E) by cable.
 *
 * Sources, read 2026-12-08 as text:
 * - shizunavn/OpenAula (Apache-2.0, 87446a8): docs/hub-aulacn-protocol.md
 *   (AULA's current web driver hub.aulacn.com, its ByteTech v3 SDK, which
 *   drives HERO 68 HE and HERO 84 HE), docs/hero84-verification.md,
 *   hero84.board.ts (the 84 key positions from AULA's own key table),
 *   src/protocol/hero68/codec.ts, commands.ts, hero68Encoder.ts,
 *   precision.ts, src/keyboard/rgbCatalog.ts and registry/shared/presets.ts.
 * - reiwasama/hero84-rgb-studio (MIT, 501f0c7) src/app.js: run on a real
 *   HERO84 HE (372E:103E): UUID read, key lighting read (84/01) and
 *   restore (04/01), side bar read and write with read-back (84/06, 04/06).
 * Code here is BROKE's own; BROKE has not been run on a HERO84.
 *
 * Report 9 on the 0xFF60 / 0x61 collection (the usage VIA uses), 63 bytes
 * without the id: cmd zone 0 total index length data… checksum, checksum =
 * 0xFF minus the low byte of 9 plus bytes 0–61. Answers come as input
 * report 9 with the same command and zone, data from byte 6; an answer
 * with a wrong checksum is ignored. Every write is answered.
 *
 * Quirks kept from the sources:
 * - The model is told by its six-byte UUID (82 / 01), not the product id.
 * - Key settings belong to the active profile (10 / 90, three slots).
 * - Travel is counted in the keyboard's own unit, which it reports in µm
 *   (82 / 08 for actuation and dead zones, 82 / 06 for rapid trigger). On a
 *   HERO 68 HE it says 10 (0.01 mm), on a HERO 68 XS 5 (0.005 mm). BROKE
 *   takes only those two; anything else hides the travel settings.
 * - Records per report, as AULA's driver sends them: actuation 11 keys of
 *   5 bytes (13 / 93), rapid trigger 6 keys of 8 bytes (19 / 99), dead zones
 *   6 keys of 8 bytes (16 / 96). Key ids are big-endian; "global" is 1.
 * - With rapid trigger off the driver writes both sensitivities as 0.
 * - Switch type per key: 15 / 95, 18 keys of 3 bytes [id u16, switch].
 *   Names and ids are AULA's catalog as matched to USB captures of the
 *   official driver on a HERO 68 HE (OpenAula SWITCH_SELECTOR_CAPTURE_NOTES).
 *   The official driver writes switch, actuation, rapid trigger, dead zone
 *   in that order, so BROKE rewrites the key's other settings after a
 *   switch change.
 * - Dead zones: with "enabled" 0 the firmware uses the switch's own margins;
 *   enabled, it keeps the top at 0.05 mm or more (HERO 68 firmware, OpenAula
 *   DEADZONE_RE_NOTES), so BROKE does not offer less.
 * - Zone 24 is ComboKeyOptimization in the code of AULA's driver and
 *   "debounce" on its Device page.
 * Not taken: calibration (94) and live travel (98). Sources disagree on
 * whether 98 only reads, and 94 rewrites the stored sensor range.
 * - Polling (zone 23) as AULA's HERO web driver hero.aulastar.com, the one
 *   AULA offers for the HERO84 HE, reads and writes it: fetch_polling_level
 *   / sync_polling_level in app-CPb3bToC.js (sha256 095af1923cf4406a…) and
 *   the level table its Device page (KBFeatureV3) uses in chunk-wr_rX4CD.js
 *   (sha256 be43a7afb4bde051…): 0 1000 Hz, 1 500, 2 250, 3 125, 4 8000,
 *   5 4000, 6 2000. Read 2026-12-08 as text. AULA's newer hub driver
 *   numbers the levels differently; BROKE follows the HERO driver.
 */
export interface AulaHero84Hid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}

const VENDOR = 0x372e;
const PRODUCTS = [0x103e, 0x1000, 0x106c];
const REPORT = 9;
const UUIDS = ["11 00 00 00 00 05", "12 00 00 00 00 15"];
const ZONE = { mac: 17, winLock: 21, combo: 24, autoCalibration: 25 };
const POLLING = 23;
/** Level byte per rate, from AULA's HERO web driver. */
const RATE_LEVEL: Record<number, number> = {
  1000: 0,
  500: 1,
  250: 2,
  125: 3,
  8000: 4,
  4000: 5,
  2000: 6,
};
export const AULA_HERO84_RATES = [125, 250, 500, 1000, 2000, 4000, 8000];
export type AulaHero84Toggle = keyof typeof ZONE;

/** Positions of the 84 keys in AULA's key table. */
export const AULA_HERO84_KEYS = [
  ...Array.from({ length: 77 }, (_, i) => i + 1),
  95,
  98,
  99,
  100,
  101,
  102,
  103,
];
/** µm. */
export const AULA_HERO84_TRAVEL = {
  actuation: { min: 100, max: 3400 },
  rapidTrigger: { max: 3400 },
  deadZone: { min: 0, max: 500 },
};
export const AULA_HERO84_PROFILES = 3;
/** Magnetic switch presets by firmware id, from AULA's catalog. */
export const AULA_HERO84_SWITCHES = [
  { id: 8, name: "Black King" },
  { id: 4, name: "Wing Chun" },
  { id: 13, name: "Meteor Magnetic" },
  { id: 1, name: "Jade Pro" },
  { id: 3, name: "Uranus Gaming" },
  { id: 5, name: "Magneto King" },
  { id: 14, name: "Jade King" },
  { id: 15, name: "Dragon King" },
  { id: 16, name: "Jade" },
  { id: 22, name: "Pink King Scroll" },
  { id: 24, name: "Jade Emperor Scroll" },
  { id: 27, name: "Ice King Axle" },
];
/** Lowest top dead zone the firmware keeps while dead zones are on, µm. */
export const AULA_HERO84_DEAD_TOP_MIN = 50;
export const AULA_HERO84_RT_MODES = ["Off", "On", "Continuous"];
/** Key lighting effects by id, from AULA's catalog. */
export const AULA_HERO84_EFFECTS = [
  "Off",
  "Static",
  "Breathing",
  "Rainbow",
  "Reactive",
  "Starry",
  "Ripple",
  "Key Ripples",
  "Raindrops",
  "Snowflakes",
  "Continuous Flow",
  "Windmill",
  "Follow Shadow",
  "Light Wave",
  "Scan",
  "Rotating Circle",
  "Waterfall",
  "Bloom",
  "Spinning Storm",
  "Per-key Color",
];
/** Effects that ignore the colour or the speed, per AULA's catalog. */
export const AULA_HERO84_NO_COLOR = { keys: [0, 3, 15, 16, 19], side: [0, 2] };
export const AULA_HERO84_NO_SPEED = { keys: [0, 1, 19], side: [0, 3] };
export const AULA_HERO84_SIDE_MODES = [
  "Off",
  "Flowing Stream",
  "Color Cycle",
  "Static",
  "Breathing",
  "Bounce",
];
export const AULA_HERO84_BRIGHTNESS = { keys: 20, side: 4 };
export const AULA_HERO84_SPEED = 4;
const UNITS = [5, 10];

type Ids = { vendorId: number | null; productId: number | null };
export const isAulaHero84 = (d: Ids) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  PRODUCTS.includes(d.productId);
export const aulaHero84Interface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff60 && c.usage === 0x61);

export type AulaHero84Light = {
  effect: number;
  /** Key lighting: colour from the palette cycle (index 7). */
  multicolor: boolean;
  color: [number, number, number];
  brightness: number;
  speed: number;
};
/** One key's travel settings, in µm. */
export type AulaHero84Key = {
  actuation: number;
  rtMode: number;
  press: number;
  release: number;
  deadOn: boolean;
  deadTop: number;
  deadBottom: number;
  switchId: number;
};
export type AulaHero84Travel = {
  /** µm per unit for actuation / dead zones and for rapid trigger. */
  unit: number;
  rtUnit: number;
  keys: Record<number, AulaHero84Key>;
};
/** Shared value of the given keys; null where they differ. */
export type AulaHero84Summary = {
  [K in keyof AulaHero84Key]: AulaHero84Key[K] | null;
};
export function summarizeHero84(
  t: AulaHero84Travel,
  positions: number[] = AULA_HERO84_KEYS,
): AulaHero84Summary {
  const list = positions.map((p) => t.keys[p]);
  const pick = <K extends keyof AulaHero84Key>(k: K) =>
    list.every((x) => x[k] === list[0][k]) ? list[0][k] : null;
  return {
    actuation: pick("actuation"),
    rtMode: pick("rtMode"),
    press: pick("press"),
    release: pick("release"),
    deadOn: pick("deadOn"),
    deadTop: pick("deadTop"),
    deadBottom: pick("deadBottom"),
    switchId: pick("switchId"),
  };
}
export type AulaHero84State = {
  /** 0–2. */
  profile: number;
  /** null when the keyboard reports a travel unit BROKE does not take. */
  travel: AulaHero84Travel | null;
  keys: AulaHero84Light;
  side: AulaHero84Light;
  /** Polling rate in Hz; null for a level AULA's driver does not name. */
  hertz: number | null;
  /**
   * Colour of every key, read only while the key lighting effect is
   * Per-key Color, as AULA's HERO driver does; null otherwise.
   */
  colors: Record<number, [number, number, number]> | null;
  /** Firmware version as AULA's driver reads it (82 / 2); null if silent. */
  firmware: number | null;
  /** Name of each profile, null where unnamed; null if not answered. */
  names: (string | null)[] | null;
} & Record<AulaHero84Toggle, boolean>;
export type AulaHero84Change =
  | { kind: AulaHero84Toggle; value: boolean }
  | { kind: "profile"; value: number }
  | { kind: "polling"; value: number }
  | { kind: "actuation"; value: number; keys?: number[] }
  | {
      kind: "rapidTrigger";
      mode: number;
      press: number;
      release: number;
      keys?: number[];
    }
  | {
      kind: "deadZone";
      enabled: boolean;
      top: number;
      bottom: number;
      keys?: number[];
    }
  | { kind: "switch"; value: number; keys?: number[] }
  | { kind: "keys" | "side"; value: AulaHero84Light }
  /** Colours of the given keys; only while the effect is Per-key Color. */
  | { kind: "colors"; value: Record<number, [number, number, number]> }
  | { kind: "profileName"; profile: number; value: string };

const sum = (b: Uint8Array) =>
  (0xff - ((REPORT + b.reduce((a, v) => a + v, 0)) & 0xff)) & 0xff;

/**
 * One packet of the transport; `total` and `idx` split a long transfer.
 * `head` sets byte 2 and, where AULA's driver sends a length that differs
 * from the data, byte 5. The answer is its data from byte 6; replyHead
 * gives its first six bytes.
 */
export type AulaHero84Request = (
  cmd: number,
  zone: number,
  data?: number[],
  total?: number,
  idx?: number,
  head?: { b2?: number; len?: number },
) => Promise<Uint8Array>;
type Request = AulaHero84Request;
/** Bytes 0–5 of the answer whose data `d` is. */
export const replyHead = (d: Uint8Array) =>
  new Uint8Array(d.buffer, d.byteOffset - 6, 6);

export async function withHero84<T>(
  device: AulaHero84Hid,
  run: (request: Request) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isAulaHero84(device) || !aulaHero84Interface(device))
    throw new Error(
      "The AULA settings interface is unavailable. Connect the HERO84 by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The keyboard connection is busy. Close the AULA web driver and try again.",
    );
  let waiting: {
    cmd: number;
    zone: number;
    done: (r: Uint8Array) => void;
  } | null = null;
  const input = (e: Event) => {
    const ev = e as Event & { reportId: number; data: DataView };
    const r = new Uint8Array(
      ev.data.buffer,
      ev.data.byteOffset,
      ev.data.byteLength,
    );
    if (
      ev.reportId !== REPORT ||
      r.length !== 63 ||
      r[62] !== sum(r.subarray(0, 62)) ||
      !waiting ||
      r[0] !== waiting.cmd ||
      r[1] !== waiting.zone
    )
      return;
    const w = waiting;
    waiting = null;
    w.done(r.slice());
  };
  const request: Request = (cmd, zone, data = [], total = 1, idx = 0, head) =>
    new Promise((resolve, reject) => {
      if (data.length > 56) throw new Error("A packet carries 56 bytes.");
      const packet = new Uint8Array(63);
      const len = head?.len ?? data.length;
      packet.set([cmd, zone, head?.b2 ?? 0, total, idx, len, ...data]);
      packet[62] = sum(packet.subarray(0, 62));
      const timer = setTimeout(() => {
        waiting = null;
        reject(
          new Error(
            "The keyboard did not answer. Connect it by cable and try again.",
          ),
        );
      }, timeout);
      waiting = {
        cmd,
        zone,
        done: (r) => {
          clearTimeout(timer);
          resolve(r.subarray(6, 62));
        },
      };
      device.sendReport(REPORT, packet).catch((e) => {
        clearTimeout(timer);
        waiting = null;
        reject(e);
      });
    });
  await device.open();
  device.addEventListener("inputreport", input);
  try {
    const uuid = Array.from((await request(0x82, 1)).subarray(0, 6))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join(" ");
    if (!UUIDS.includes(uuid))
      throw new Error(
        "This keyboard is not a HERO84 BROKE knows. Nothing was changed.",
      );
    return await run(request);
  } finally {
    device.removeEventListener("inputreport", input);
    await device.close().catch(() => {});
  }
}

const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const be = (v: number) => [v >> 8, v & 0xff];
const chunks = <V>(list: V[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );

/** Records of every key, read `per` keys at a time; checks the key ids. */
async function records(
  request: Request,
  cmd: number,
  per: number,
  size: number,
) {
  const out = new Map<number, Uint8Array>();
  for (const keys of chunks(AULA_HERO84_KEYS, per)) {
    const data = await request(cmd, 0, keys.flatMap(be));
    keys.forEach((key, i) => {
      const rec = data.subarray(i * size, i * size + size);
      if (u16(rec, 0) !== key)
        throw new Error(
          "The keyboard answered for another key. Nothing was changed.",
        );
      out.set(key, rec.slice());
    });
  }
  return out;
}
async function writeRecords(
  request: Request,
  block: { write: number; per: number },
  targets: number[],
  record: (key: number) => number[],
) {
  for (const keys of chunks(targets, block.per))
    await request(block.write, 0, keys.flatMap(record));
}
const ACT = { write: 0x13, read: 0x93, per: 11, size: 5 };
const RT = { write: 0x19, read: 0x99, per: 6, size: 8 };
const DEAD = { write: 0x16, read: 0x96, per: 6, size: 8 };
const SW = { write: 0x15, read: 0x95, per: 18, size: 3 };
/**
 * Per-key colours (fetch_custom_light / sync_custom_light in AULA's HERO
 * driver): read 86 with 11 key ids, answer 5 bytes a key [id, R, G, B];
 * write 06 with [id, R, G, B], 11 keys a packet, total and index in bytes
 * 3 and 4.
 */
const COLOR = { write: 0x06, read: 0x86, per: 11, size: 5 };
/** The key lighting effect that shows per-key colours (light_mode 19). */
export const AULA_HERO84_PER_KEY = 19;

async function readColors(request: Request) {
  const rec = await records(request, COLOR.read, COLOR.per, COLOR.size);
  const out: Record<number, [number, number, number]> = {};
  for (const [k, r] of rec) out[k] = [r[2], r[3], r[4]];
  return out;
}

function light(b: Uint8Array): AulaHero84Light {
  return {
    effect: b[0],
    multicolor: (b[1] & 0x0f) === 7,
    color: [b[2], b[3], b[4]],
    brightness: b[5],
    speed: b[6],
  };
}

async function readTravel(request: Request): Promise<AulaHero84Travel | null> {
  const unit = (await request(0x82, 8))[0];
  const rtUnit = (await request(0x82, 6))[0];
  if (!UNITS.includes(unit) || !UNITS.includes(rtUnit)) return null;
  const act = await records(request, ACT.read, ACT.per, ACT.size);
  const rt = await records(request, RT.read, RT.per, RT.size);
  const dead = await records(request, DEAD.read, DEAD.per, DEAD.size);
  const sw = await records(request, SW.read, SW.per, SW.size);
  const keys: Record<number, AulaHero84Key> = {};
  for (const p of AULA_HERO84_KEYS) {
    const a = act.get(p)!;
    const r = rt.get(p)!;
    const d = dead.get(p)!;
    keys[p] = {
      actuation: u16(a, 2) * unit,
      rtMode: r[2],
      release: u16(r, 3) * rtUnit,
      press: u16(r, 5) * rtUnit,
      deadTop: u16(d, 2) * unit,
      deadBottom: u16(d, 4) * unit,
      deadOn: d[7] !== 0,
      switchId: sw.get(p)![2],
    };
  }
  return { unit, rtUnit, keys };
}

async function readState(request: Request): Promise<AulaHero84State> {
  const profile = (await request(0x90, 0, [0]))[0];
  const flag = async (zone: number) =>
    (await request(0x84, zone, [0]))[0] !== 0;
  const toggles = {
    mac: await flag(ZONE.mac),
    winLock: await flag(ZONE.winLock),
    combo: await flag(ZONE.combo),
    autoCalibration: await flag(ZONE.autoCalibration),
  };
  const level = (await request(0x84, POLLING, [0]))[0];
  const hertz =
    AULA_HERO84_RATES.find((hz) => RATE_LEVEL[hz] === level) ?? null;
  const travel = await readTravel(request);
  const keys = light(await request(0x84, 1));
  const side = light(await request(0x84, 6));
  const colors =
    keys.effect === AULA_HERO84_PER_KEY ? await readColors(request) : null;
  // Optional: a keyboard that does not answer still shows the rest.
  const firmware = await request(0x82, 2, [0])
    .then((d) => (d[1] << 8) | d[0])
    .catch(() => null);
  const names = await readNames(request).catch(() => null);
  return {
    profile,
    hertz,
    ...toggles,
    travel,
    keys,
    side,
    colors,
    firmware,
    names,
  };
}

/**
 * Profile names (fetch_profile_name / sync_profile_name in AULA's HERO
 * driver): read 9A per profile, answer [length, UTF-8]; 255 is unnamed.
 * Written with 1A, declared length 56, [length, UTF-8].
 */
export const AULA_HERO84_NAME_BYTES = 55;
async function readNames(request: Request) {
  const out: (string | null)[] = [];
  for (let p = 0; p < AULA_HERO84_PROFILES; p++) {
    const d = await request(0x9a, p, [0]);
    const n = d[0];
    if (n === 255 || n === 0) out.push(null);
    else if (n > AULA_HERO84_NAME_BYTES) throw new Error("Unreadable name.");
    else out.push(new TextDecoder().decode(d.slice(1, 1 + n)));
  }
  return out;
}

export const readAulaHero84 = (device: AulaHero84Hid, timeout = 1200) =>
  withHero84(device, readState, timeout);

const within = (v: number, min: number, max: number, step = 1) =>
  Number.isInteger(v) && v >= min && v <= max && v % step === 0;
const NOT_HELD =
  "The keyboard did not confirm the change. Read it again before retrying.";

function checkLight(kind: "keys" | "side", l: AulaHero84Light) {
  const modes = kind === "keys" ? AULA_HERO84_EFFECTS : AULA_HERO84_SIDE_MODES;
  if (!within(l.effect, 0, modes.length - 1))
    throw new Error("This effect is not offered.");
  if (!within(l.brightness, 0, AULA_HERO84_BRIGHTNESS[kind]))
    throw new Error("Brightness is out of range.");
  if (!within(l.speed, 0, AULA_HERO84_SPEED))
    throw new Error("Speed is 0 to 4.");
  if (l.color.some((c) => !within(c, 0, 255)))
    throw new Error("A colour channel is 0 to 255.");
}

type TravelChange = Extract<
  AulaHero84Change,
  { kind: "actuation" | "rapidTrigger" | "deadZone" | "switch" }
>;
function checkTravel(c: TravelChange, t: AulaHero84Travel) {
  const { unit, rtUnit } = t;
  if (c.kind === "switch") {
    if (!AULA_HERO84_SWITCHES.some((s) => s.id === c.value))
      throw new Error("This switch is not offered.");
  } else if (c.kind === "actuation") {
    const { min, max } = AULA_HERO84_TRAVEL.actuation;
    if (!within(c.value, min, max, unit))
      throw new Error(
        `Actuation is 0.10 to 3.40 mm in ${unit / 1000} mm steps.`,
      );
  } else if (c.kind === "rapidTrigger") {
    if (!within(c.mode, 0, AULA_HERO84_RT_MODES.length - 1))
      throw new Error("This rapid trigger mode is not offered.");
    const max = AULA_HERO84_TRAVEL.rapidTrigger.max;
    if (
      c.mode !== 0 &&
      (!within(c.press, rtUnit, max, rtUnit) ||
        !within(c.release, rtUnit, max, rtUnit))
    )
      throw new Error(
        `Sensitivity is ${rtUnit / 1000} to 3.40 mm in ${rtUnit / 1000} mm steps.`,
      );
  } else {
    const { max } = AULA_HERO84_TRAVEL.deadZone;
    const top = c.enabled ? AULA_HERO84_DEAD_TOP_MIN : 0;
    if (!within(c.top, top, max, unit) || !within(c.bottom, 0, max, unit))
      throw new Error(
        c.enabled
          ? "Dead zones are 0.05 to 0.50 mm at the top, 0 to 0.50 mm at the bottom."
          : "Dead zones are 0 to 0.50 mm.",
      );
  }
}

/** One change, then the block is read again and must hold it. */
export const applyAulaHero84 = (
  device: AulaHero84Hid,
  change: AulaHero84Change,
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      const before = await readState(request);
      const t = before.travel;
      const needTravel = () => {
        if (!t)
          throw new Error(
            "This keyboard reports a travel unit BROKE does not know. Nothing was changed.",
          );
        return t;
      };
      if (change.kind === "profileName") {
        if (!before.names)
          throw new Error(
            "The keyboard did not answer the profile name read. Nothing was changed.",
          );
        if (!within(change.profile, 0, AULA_HERO84_PROFILES - 1))
          throw new Error("Profile is 1 to 3.");
        const name = change.value.trim();
        const bytes = Array.from(new TextEncoder().encode(name));
        if (bytes.length === 0 || bytes.length > AULA_HERO84_NAME_BYTES)
          throw new Error(
            `A profile name is 1 to ${AULA_HERO84_NAME_BYTES} bytes.`,
          );
        await request(0x1a, change.profile, [bytes.length, ...bytes], 1, 0, {
          len: 56,
        });
        const after = await readNames(request);
        if (after[change.profile] !== name) throw new Error(NOT_HELD);
      } else if (change.kind === "colors") {
        if (before.keys.effect !== AULA_HERO84_PER_KEY)
          throw new Error(
            "Set the key lighting to Per-key Color first. Nothing was changed.",
          );
        const targets = Object.keys(change.value).map(Number);
        if (
          targets.length === 0 ||
          targets.some((k) => !AULA_HERO84_KEYS.includes(k))
        )
          throw new Error("Pick one or more keys of this keyboard.");
        for (const k of targets)
          if (
            change.value[k].length !== 3 ||
            change.value[k].some((v) => !within(v, 0, 255))
          )
            throw new Error("Colours are 0 to 255 per channel.");
        const parts = chunks(targets, COLOR.per);
        for (let i = 0; i < parts.length; i++)
          await request(
            COLOR.write,
            0,
            parts[i].flatMap((k) => [...be(k), ...change.value[k]]),
            parts.length,
            i,
          );
        const after = await readColors(request);
        if (
          targets.some((k) => change.value[k].some((v, i) => after[k][i] !== v))
        )
          throw new Error(NOT_HELD);
      } else if (change.kind === "profile") {
        if (!within(change.value, 0, AULA_HERO84_PROFILES - 1))
          throw new Error("Profile is 1 to 3.");
        await request(0x10, 0, [change.value]);
        if ((await request(0x90, 0, [0]))[0] !== change.value)
          throw new Error(NOT_HELD);
      } else if (change.kind === "polling") {
        if (!AULA_HERO84_RATES.includes(change.value))
          throw new Error("This polling rate is not offered.");
        const level = RATE_LEVEL[change.value];
        await request(0x04, POLLING, [level]);
        if ((await request(0x84, POLLING, [0]))[0] !== level)
          throw new Error(NOT_HELD);
      } else if (change.kind in ZONE) {
        const { kind, value } = change as {
          kind: AulaHero84Toggle;
          value: boolean;
        };
        await request(0x04, ZONE[kind], [value ? 1 : 0]);
        if (((await request(0x84, ZONE[kind], [0]))[0] !== 0) !== value)
          throw new Error(NOT_HELD);
      } else if (
        change.kind === "actuation" ||
        change.kind === "rapidTrigger" ||
        change.kind === "deadZone" ||
        change.kind === "switch"
      ) {
        const t = needTravel();
        const targets = change.keys ?? AULA_HERO84_KEYS;
        if (
          targets.length === 0 ||
          targets.some((k) => !AULA_HERO84_KEYS.includes(k)) ||
          new Set(targets).size !== targets.length
        )
          throw new Error("Pick one or more keys of this keyboard.");
        const want = (k: number): AulaHero84Key => {
          const old = t.keys[k];
          if (change.kind === "actuation")
            return { ...old, actuation: change.value };
          if (change.kind === "switch")
            return { ...old, switchId: change.value };
          if (change.kind === "deadZone")
            return {
              ...old,
              deadOn: change.enabled,
              deadTop: change.top,
              deadBottom: change.bottom,
            };
          const on = change.mode !== 0;
          return {
            ...old,
            rtMode: change.mode,
            press: on ? change.press : 0,
            release: on ? change.release : 0,
          };
        };
        checkTravel(change, t);
        const act = (k: number) => [
          ...be(k),
          ...be(want(k).actuation / t.unit),
          1,
        ];
        const rt = (k: number) => {
          const w = want(k);
          return [
            ...be(k),
            w.rtMode,
            ...be(w.release / t.rtUnit),
            ...be(w.press / t.rtUnit),
            1,
          ];
        };
        const dead = (k: number) => {
          const w = want(k);
          return [
            ...be(k),
            ...be(w.deadTop / t.unit),
            ...be(w.deadBottom / t.unit),
            1,
            w.deadOn ? 1 : 0,
          ];
        };
        if (change.kind === "switch") {
          // The official order: switch, then the key's other settings.
          await writeRecords(request, SW, targets, (k) => [
            ...be(k),
            change.value,
          ]);
          await writeRecords(request, ACT, targets, act);
          await writeRecords(request, RT, targets, rt);
          await writeRecords(request, DEAD, targets, dead);
        } else if (change.kind === "actuation")
          await writeRecords(request, ACT, targets, act);
        else if (change.kind === "rapidTrigger")
          await writeRecords(request, RT, targets, rt);
        else await writeRecords(request, DEAD, targets, dead);
        const after = await readTravel(request);
        if (
          !after ||
          targets.some((k) => {
            const got = after.keys[k];
            const w = want(k);
            if (change.kind === "switch") return got.switchId !== w.switchId;
            if (change.kind === "actuation")
              return got.actuation !== w.actuation;
            if (change.kind === "rapidTrigger")
              return (
                got.rtMode !== w.rtMode ||
                got.press !== w.press ||
                got.release !== w.release
              );
            return (
              got.deadOn !== w.deadOn ||
              got.deadTop !== w.deadTop ||
              got.deadBottom !== w.deadBottom
            );
          })
        )
          throw new Error(NOT_HELD);
      } else {
        const kind = change.kind as "keys" | "side";
        const l = (change as { value: AulaHero84Light }).value;
        checkLight(kind, l);
        const zone = kind === "keys" ? 1 : 6;
        const old = await request(0x84, zone);
        // Key lighting keeps the direction nibble; the bar takes 0 there,
        // as the HERO84 tool writes it.
        const second =
          kind === "keys" ? (old[1] & 0xf0) | (l.multicolor ? 7 : 0) : 0;
        const raw = [l.effect, second, ...l.color, l.brightness, l.speed];
        await request(0x04, zone, raw);
        const after = await request(0x84, zone);
        if (raw.some((v, i) => after[i] !== v)) throw new Error(NOT_HELD);
      }
      return readState(request);
    },
    timeout,
  );
