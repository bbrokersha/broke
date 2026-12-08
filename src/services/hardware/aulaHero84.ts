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
 * - Zone 24 is "combo key optimisation" in AULA's driver.
 * Polling is left out: AULA's older driver numbers the levels from 125 Hz,
 * the current one from 8000 Hz, and nothing settles which this board uses.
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
export type AulaHero84Travel = {
  /** µm per unit for actuation / dead zones and for rapid trigger. */
  unit: number;
  rtUnit: number;
  /** µm; null when the keys differ. */
  actuation: number | null;
  rtMode: number | null;
  press: number | null;
  release: number | null;
  deadTop: number | null;
  deadBottom: number | null;
};
export type AulaHero84State = {
  /** 0–2. */
  profile: number;
  /** null when the keyboard reports a travel unit BROKE does not take. */
  travel: AulaHero84Travel | null;
  keys: AulaHero84Light;
  side: AulaHero84Light;
} & Record<AulaHero84Toggle, boolean>;
export type AulaHero84Change =
  | { kind: AulaHero84Toggle; value: boolean }
  | { kind: "profile"; value: number }
  | { kind: "actuation"; value: number }
  | { kind: "rapidTrigger"; mode: number; press: number; release: number }
  | { kind: "deadZone"; top: number; bottom: number }
  | { kind: "keys" | "side"; value: AulaHero84Light };

const sum = (b: Uint8Array) =>
  (0xff - ((REPORT + b.reduce((a, v) => a + v, 0)) & 0xff)) & 0xff;

type Request = (
  cmd: number,
  zone: number,
  data?: number[],
) => Promise<Uint8Array>;

async function withHero84<T>(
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
  const request: Request = (cmd, zone, data = []) =>
    new Promise((resolve, reject) => {
      const packet = new Uint8Array(63);
      packet.set([cmd, zone, 0, 1, 0, data.length, ...data]);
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
const same = <V>(values: V[]) =>
  values.every((v) => v === values[0]) ? values[0] : null;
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
  cmd: number,
  per: number,
  record: (key: number) => number[],
) {
  for (const keys of chunks(AULA_HERO84_KEYS, per))
    await request(cmd, 0, keys.flatMap(record));
}
const ACT = { write: 0x13, read: 0x93, per: 11, size: 5 };
const RT = { write: 0x19, read: 0x99, per: 6, size: 8 };
const DEAD = { write: 0x16, read: 0x96, per: 6, size: 8 };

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
  const act = [
    ...(await records(request, ACT.read, ACT.per, ACT.size)).values(),
  ];
  const rt = [...(await records(request, RT.read, RT.per, RT.size)).values()];
  const dead = [
    ...(await records(request, DEAD.read, DEAD.per, DEAD.size)).values(),
  ];
  const um = (v: number | null, u: number) => (v === null ? null : v * u);
  return {
    unit,
    rtUnit,
    actuation: um(same(act.map((r) => u16(r, 2))), unit),
    rtMode: same(rt.map((r) => r[2])),
    release: um(same(rt.map((r) => u16(r, 3))), rtUnit),
    press: um(same(rt.map((r) => u16(r, 5))), rtUnit),
    deadTop: um(same(dead.map((r) => u16(r, 2))), unit),
    deadBottom: um(same(dead.map((r) => u16(r, 4))), unit),
  };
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
  return {
    profile,
    ...toggles,
    travel: await readTravel(request),
    keys: light(await request(0x84, 1)),
    side: light(await request(0x84, 6)),
  };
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
      if (change.kind === "profile") {
        if (!within(change.value, 0, AULA_HERO84_PROFILES - 1))
          throw new Error("Profile is 1 to 3.");
        await request(0x10, 0, [change.value]);
        if ((await request(0x90, 0, [0]))[0] !== change.value)
          throw new Error(NOT_HELD);
      } else if (change.kind in ZONE) {
        const { kind, value } = change as {
          kind: AulaHero84Toggle;
          value: boolean;
        };
        await request(0x04, ZONE[kind], [value ? 1 : 0]);
        if (((await request(0x84, ZONE[kind], [0]))[0] !== 0) !== value)
          throw new Error(NOT_HELD);
      } else if (change.kind === "actuation") {
        const { unit } = needTravel();
        const { min, max } = AULA_HERO84_TRAVEL.actuation;
        if (!within(change.value, min, max, unit))
          throw new Error(
            `Actuation is 0.10 to 3.40 mm in ${unit / 1000} mm steps.`,
          );
        const raw = change.value / unit;
        await writeRecords(request, ACT.write, ACT.per, (k) => [
          ...be(k),
          ...be(raw),
          1,
        ]);
        const after = await records(request, ACT.read, ACT.per, ACT.size);
        if ([...after.values()].some((r) => u16(r, 2) !== raw))
          throw new Error(NOT_HELD);
      } else if (change.kind === "rapidTrigger") {
        const { rtUnit } = needTravel();
        if (!within(change.mode, 0, AULA_HERO84_RT_MODES.length - 1))
          throw new Error("This rapid trigger mode is not offered.");
        const on = change.mode !== 0;
        const max = AULA_HERO84_TRAVEL.rapidTrigger.max;
        if (
          on &&
          (!within(change.press, rtUnit, max, rtUnit) ||
            !within(change.release, rtUnit, max, rtUnit))
        )
          throw new Error(
            `Sensitivity is ${rtUnit / 1000} to 3.40 mm in ${rtUnit / 1000} mm steps.`,
          );
        const release = on ? change.release / rtUnit : 0;
        const press = on ? change.press / rtUnit : 0;
        await writeRecords(request, RT.write, RT.per, (k) => [
          ...be(k),
          change.mode,
          ...be(release),
          ...be(press),
          1,
        ]);
        const after = await records(request, RT.read, RT.per, RT.size);
        if (
          [...after.values()].some(
            (r) =>
              r[2] !== change.mode ||
              u16(r, 3) !== release ||
              u16(r, 5) !== press,
          )
        )
          throw new Error(NOT_HELD);
      } else if (change.kind === "deadZone") {
        const { unit } = needTravel();
        const { min, max } = AULA_HERO84_TRAVEL.deadZone;
        if (
          !within(change.top, min, max, unit) ||
          !within(change.bottom, min, max, unit)
        )
          throw new Error("Dead zones are 0 to 0.50 mm.");
        const top = change.top / unit;
        const bottom = change.bottom / unit;
        await writeRecords(request, DEAD.write, DEAD.per, (k) => [
          ...be(k),
          ...be(top),
          ...be(bottom),
          1,
          1,
        ]);
        const after = await records(request, DEAD.read, DEAD.per, DEAD.size);
        if (
          [...after.values()].some(
            (r) => u16(r, 2) !== top || u16(r, 4) !== bottom,
          )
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
