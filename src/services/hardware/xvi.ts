import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import type { BatteryHid } from "./maya";
import catalog from "./xviMice.json";

/**
 * Mice of the 64-byte feature-report platform shared by several web
 * configurators: WLmouse, LAMZU Aurora, Hitscan Control and RAWM HUB.
 *
 * Sources, read 2026-12-06: OpenATK (github.com/SunnybeeXD/OpenATK, f39989b,
 * MIT) — notes on the three vendor bundles and its own WLmouse driver — and
 * BROKE's MAYA X driver, which speaks the same frames and was checked on a
 * physical MAYA X (maya.ts keeps that mouse). The models here were NOT
 * checked on a physical mouse by BROKE.
 *
 * Feature report 0, 64 bytes: [_, _, target 2 = mouse, length, category,
 * opcode, payload…]; a get opcode is the set opcode | 0x80. Reply:
 * [status 0xA1, _, _, length, category, opcode, payload…], sometimes with a
 * leading zero. 0xA0 = nothing from the mouse yet, 0xA2 = not supported.
 *
 * Each brand is sent only what its own source documents (FEATURES below).
 * Hitscan battery, lift-off and profile choice were added 2026-12-07 from
 * OpenMouse (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0,
 * docs/hitscan-web-protocol.md, read as text; taken from the
 * control.hitscan.com 1.0.15 bundle, not checked on hardware there).
 * Hitscan button bindings (class 3, read 0x80 / write 0x00, function id plus
 * data) come from the same document and its input codec
 * (src/hitscan/xvi-inputs.ts). Profile names, macros, lighting, factory
 * reset and bootloader commands are never sent.
 *
 * LunaFury LUNA33 (373E:0032 cable, 0033 8K receiver) added 2026-12-08 from
 * OpenMouse (7b3b657, docs/lunafury-testing.md, src/lamzu/lunafury*.ts and
 * src/drivers/lamzu/hid.ts, read as text). There the owner checked profiles,
 * DPI stages, button polling and sleep/never on the mouse over cable and 8K.
 * Its quirks: the cable answers target 0, not 2; sleep "never" is 0xFFFF;
 * three profiles without a count read; the DPI write keeps the dormant slots
 * and trailing bytes of the 26-byte table. TYPE33, buttons, lightning,
 * angle and the receiver light are not sent.
 *
 * Vancer x Arbiter Akitsu Medium 3950 (373E:0066 cable, 0067 8K receiver)
 * added 2026-12-08 from OpenMouse (7b3b657, docs/vancer-akitsu.md): there
 * every read and write sent here was checked on the mouse, writes by read
 * back. Five DPI stages; the active stage, separate X/Y, High-Speed Mode
 * and 20K FPS are not sent.
 */
export type XviModel = {
  brand: "WLmouse" | "LAMZU" | "Hitscan" | "RAWM" | "LunaFury" | "Vancer";
  models: string[];
  link: "wired" | "receiver";
  rates: number[];
  maxDpi: number;
  lod: number[];
  stages: number;
  /** Target byte for the mouse; 2 unless the source says otherwise. */
  target?: number;
  /** A fixed profile count, for firmware that has no count read. */
  profiles?: number;
};
const mice = catalog as unknown as Record<string, XviModel>;
type Feature =
  | "battery"
  | "active"
  | "lod"
  | "motionSync"
  | "angleSnap"
  | "ripple"
  | "debounce"
  | "sleep"
  | "profiles"
  | "buttons"
  | "buttonRate"
  | "tracking";
const FEATURES: Record<XviModel["brand"], Feature[]> = {
  WLmouse: [
    "battery",
    "active",
    "lod",
    "motionSync",
    "angleSnap",
    "ripple",
    "debounce",
    "sleep",
  ],
  // The LAMZU notes did not decode the opcode table: only what BROKE checked
  // on a physical MAYA X (same configurator) is sent.
  LAMZU: ["battery", "active"],
  // The two Hitscan sources disagree on opcode 0x82 (stage count or active
  // stage), and its click timing is four values, not one: neither is sent.
  // Battery [charging, percent], lift-off and profiles come from OpenMouse.
  Hitscan: [
    "battery",
    "lod",
    "motionSync",
    "angleSnap",
    "ripple",
    "sleep",
    "profiles",
    "buttons",
  ],
  // RAWM HUB notes (docs/rawm-protocol.md) list no debounce command.
  RAWM: [
    "battery",
    "active",
    "lod",
    "motionSync",
    "angleSnap",
    "ripple",
    "sleep",
  ],
  // Owner-checked on LUNA33 (docs/lunafury-testing.md).
  // Buttons: mouse, scroll, DPI, media and keyboard mappings were checked.
  LunaFury: ["battery", "active", "sleep", "profiles", "buttonRate", "buttons"],
  // Every one checked on an Akitsu Medium 3950 (docs/vancer-akitsu.md).
  Vancer: [
    "battery",
    "lod",
    "motionSync",
    "angleSnap",
    "ripple",
    "debounce",
    "sleep",
    "tracking",
  ],
};
type Ids = { vendorId: number | null; productId: number | null };
const hex = (n: number) => n.toString(16).padStart(4, "0");
export const xviModelFor = (d: Ids): XviModel | null =>
  d.vendorId === null || d.productId === null
    ? null
    : (mice[`${hex(d.vendorId)}:${hex(d.productId)}`] ?? null);
/** A shared receiver does not say which mouse it has. */
export const xviName = (m: XviModel) =>
  m.models.length === 1
    ? `${m.brand} ${m.models[0]}${m.link === "receiver" ? " receiver" : ""}`
    : `${m.brand} receiver`;
/** The command interface: a 64-byte feature report 0. */
export const xviInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) =>
    c.featureReports?.some(
      (r) =>
        r.reportId === 0 &&
        r.items.reduce(
          (sum, item) => sum + item.reportSize * item.reportCount,
          0,
        ) === 512,
    ),
  );

export const XVI_RATE_CODES: Record<number, number> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 32,
  4000: 64,
  8000: 128,
};
export const XVI_DEBOUNCE = [0, 1, 2, 4, 8, 15];
/** Seconds; the vendor range is 1–30 minutes. */
export const XVI_SLEEP = [60, 120, 300, 600, 900, 1800];
/** LunaFury also offers "never" (0, stored as 0xFFFF). */
export const xviSleepOptions = (m: XviModel) =>
  m.brand === "LunaFury" ? [0, ...XVI_SLEEP] : XVI_SLEEP;
/** Button scan rate, separate from USB polling: [code, Hz]. */
export const XVI_BUTTON_RATES: [number, number][] = [
  [1, 1000],
  [32, 2000],
  [64, 4000],
  [128, 8000],
];
/** The cable runs buttons at 1000 Hz only. */
export const xviButtonRates = (m: XviModel) =>
  m.link === "wired" ? [1000] : XVI_BUTTON_RATES.map(([, hz]) => hz);
export const validXviDpi = (v: number, max: number) =>
  Number.isInteger(v) && v >= 50 && v <= max && v % 50 === 0;
const lodByte = (mm: number) => (mm < 1 ? 128 + Math.round(mm * 10) : mm);
const lodMm = (n: number) =>
  n >= 128
    ? (n - 128) / 10
    : n === 1 || n === 2
      ? n
      : ((n >> 4) * 10 + (n & 15)) / 10;

/** Physical buttons and their record ids (Hitscan web app order). */
export const XVI_BUTTONS = [
  { id: 1, name: "Left" },
  { id: 2, name: "Right" },
  { id: 3, name: "Middle" },
  { id: 5, name: "Forward" },
  { id: 4, name: "Back" },
  { id: 0x14, name: "DPI" },
] as const;
export type XviBinding = { fn: number; data: number[] };
/** LunaFury maps five buttons; 0x14 is its bottom power button, not a key. */
export const xviButtonsFor = (m: XviModel) =>
  m.brand === "LunaFury" ? XVI_BUTTONS.slice(0, 5) : [...XVI_BUTTONS];
/** The bindings the Hitscan web app names, as function id plus data. */
export const XVI_ACTIONS: { id: string; label: string; binding: XviBinding }[] =
  (
    [
      ["left", "Left click", 1, [1]],
      ["right", "Right click", 1, [2]],
      ["middle", "Middle click", 1, [3]],
      ["back", "Back", 1, [4]],
      ["forward", "Forward", 1, [5]],
      ["scroll-up", "Scroll up", 1, [16]],
      ["scroll-down", "Scroll down", 1, [17]],
      ["dpi-loop", "DPI cycle", 7, [6]],
      ["dpi-up", "DPI up", 7, [1]],
      ["dpi-down", "DPI down", 7, [2]],
      ["profile", "Profile switch", 8, [3]],
      ["polling", "Polling rate switch", 13, [3]],
      ["play", "Play / pause", 5, [0x00, 0xcd]],
      ["next", "Next track", 5, [0x00, 0xb5]],
      ["previous", "Previous track", 5, [0x00, 0xb6]],
      ["volume-up", "Volume up", 5, [0x00, 0xe9]],
      ["volume-down", "Volume down", 5, [0x00, 0xea]],
      ["mute", "Mute", 5, [0x00, 0xe2]],
      ["disabled", "Disabled", 0, []],
    ] as [string, string, number, number[]][]
  ).map(([id, label, fn, data]) => ({ id, label, binding: { fn, data } }));
/** Key bindings: function 4, [modifier bits, HID usage]. */
export const XVI_KEY_FN = 4;
export const XVI_MODIFIERS = [
  { bit: 1, label: "Ctrl" },
  { bit: 2, label: "Shift" },
  { bit: 4, label: "Alt" },
  { bit: 8, label: "Win/Cmd" },
] as const;
/** LunaFury's configurator has no profile or polling switch action. */
export const xviActionsFor = (m: XviModel) =>
  m.brand === "LunaFury"
    ? XVI_ACTIONS.filter((a) => a.id !== "profile" && a.id !== "polling")
    : XVI_ACTIONS;
const sameBinding = (a: XviBinding, b: XviBinding) =>
  a.fn === b.fn &&
  a.data.length === b.data.length &&
  a.data.every((v, i) => v === b.data[i]);
/** The listed action a binding is, a key binding, or null (kept as is). */
export const xviActionFor = (b: XviBinding) =>
  XVI_ACTIONS.find((a) => sameBinding(a.binding, b)) ?? null;
export const validXviKey = (b: XviBinding) =>
  b.fn === XVI_KEY_FN &&
  b.data.length === 2 &&
  b.data[0] <= 0xff &&
  b.data[1] >= 4 &&
  b.data[1] <= 0xe7;

export type XviState = {
  model: XviModel;
  profile: number;
  /** How many onboard profiles; null when not read for this brand. */
  profiles: number | null;
  firmware: string;
  battery: { percent: number; charging: boolean } | null;
  hertz: number | null;
  stages: { x: number; y: number }[];
  /** Active stage, from 1; null when the brand's source does not say. */
  active: number | null;
  /** null: not read from this brand, or the mouse does not report it. */
  lod: { mm: number; mode: number } | null;
  motionSync: boolean | null;
  angleSnap: boolean | null;
  ripple: boolean | null;
  debounce: number | null;
  sleep: number | null;
  /** The six bindings in XVI_BUTTONS order; null when not read. */
  buttons: XviBinding[] | null;
  /** Button scan rate in Hz; only on brands that have it. */
  buttonRate?: number | null;
  /** 20K FPS tracking (Vancer); only on brands that have it. */
  tracking?: boolean | null;
};
export type XviChange =
  | { kind: "hertz"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "lod"; value: number }
  | {
      kind: "motionSync" | "angleSnap" | "ripple" | "tracking";
      value: boolean;
    }
  | { kind: "debounce"; value: number }
  | { kind: "sleep"; value: number }
  | { kind: "profile"; value: number }
  | { kind: "buttonRate"; value: number }
  | { kind: "button"; index: number; binding: XviBinding };

const TOGGLE = {
  angleSnap: 0x04,
  motionSync: 0x09,
  ripple: 0x0a,
  tracking: 0x13,
} as const;

class Unsupported extends Error {}
type Send = (
  category: number,
  opcode: number,
  length: number,
  payload: number[],
) => Promise<number[]>;

async function withXvi<T>(
  device: BatteryHid,
  run: (send: Send, model: XviModel) => Promise<T>,
  delay: number,
): Promise<T> {
  const model = xviModelFor(device);
  if (!model || !xviInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its receiver (not Bluetooth).",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close other configurators and try again.",
    );
  const wait = () => new Promise((resolve) => setTimeout(resolve, delay));
  const send: Send = async (category, opcode, length, payload) => {
    const packet = new Uint8Array(64);
    packet.set([0, 0, model.target ?? 2, length, category, opcode, ...payload]);
    const read = (opcode & 0x80) !== 0;
    // Reads may be asked again; a write goes out exactly once.
    for (let attempt = 0; attempt < (read ? 3 : 1); attempt++) {
      await device.sendFeatureReport(0, packet);
      for (let poll = 0; poll < 8; poll++) {
        await wait();
        const view = await device.receiveFeatureReport(0);
        let r = Array.from(
          new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
        );
        if (r[0] === 0 && r[1] >= 0xa0) r = r.slice(1);
        if (r[4] !== category || r[5] !== opcode) continue;
        if (r[0] === 0xa2)
          throw new Unsupported("The mouse does not support this setting.");
        // A profile read echoes the profile before the value.
        if (r[0] === 0xa1 && (!read || !payload.length || r[6] === payload[0]))
          return r;
      }
    }
    throw new Error(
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

async function readState(send: Send, model: XviModel): Promise<XviState> {
  const bad = () =>
    new Error(
      "The mouse reported values BROKE does not recognise. Nothing was changed.",
    );
  const profile = (await send(0, 0x85, 1, []))[6];
  if (profile < 1 || profile > 10) throw bad();
  /** Settings a firmware may lack: left out, not an error. */
  const optional = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof Unsupported) return null;
      throw e;
    }
  };
  const value = async (category: number, opcode: number) =>
    (await send(category, opcode, 2, [profile]))[7];
  const has = (feature: Feature) => FEATURES[model.brand].includes(feature);
  const when = async <T>(feature: Feature, work: () => Promise<T>) =>
    has(feature) ? optional(work) : null;
  const flag = (feature: Feature, opcode: number) =>
    when(feature, async () => {
      const v = await value(1, opcode);
      if (v > 1) throw bad();
      return v === 1;
    });
  const firmware = (await send(0, 0x81, 16, [])).slice(6, 10).join(".");
  const battery = await when("battery", async () => {
    const r = await send(0, 0x83, 2, []);
    return r[7] <= 100 ? { percent: r[7], charging: r[6] === 1 } : null;
  });
  // The WLmouse hub also reads 16 as 1000 Hz.
  const raw = await value(1, 0x80);
  const code = raw === 16 ? 1 : raw;
  const rate = Object.entries(XVI_RATE_CODES).find(([, c]) => c === code);
  // Vancer and LunaFury ask with their own stage count, as their apps do.
  const own = model.brand === "Vancer" || model.brand === "LunaFury";
  const table = await send(1, 0x81, 10, [profile, own ? model.stages : 6]);
  const count = table[7];
  const active = has("active") ? await value(1, 0x82) : null;
  if (count < 1 || count > model.stages) throw bad();
  if (active !== null && (active < 1 || active > count)) throw bad();
  const stages = Array.from({ length: count }, (_, i) => {
    const at = 8 + i * 4;
    return {
      x: (table[at] << 8) | table[at + 1],
      y: (table[at + 2] << 8) | table[at + 3],
    };
  });
  if (stages.some((s) => !s.x || !s.y)) throw bad();
  const profiles = await when("profiles", async () => {
    if (model.profiles) {
      if (profile > model.profiles) throw bad();
      return model.profiles;
    }
    const n = (await send(0, 0x86, 1, []))[6];
    if (n < 1 || n > 10 || profile > n) throw bad();
    return n;
  });
  const buttons = await when("buttons", async () => {
    const list: XviBinding[] = [];
    for (const { id } of xviButtonsFor(model)) {
      // Ask for ten data bytes, then again for the full length if longer.
      let r = await send(3, 0x80, 15, [profile, id, 0, 0xff, 10]);
      if (r[7] !== id) throw bad();
      if (r[10] > 10 && r[10] <= 53)
        r = await send(3, 0x80, 5 + r[10], [profile, id, 0, 0xff, r[10]]);
      if (r[7] !== id || r[10] > 53) throw bad();
      list.push({ fn: r[9], data: r.slice(11, 11 + r[10]) });
    }
    return list;
  });
  return {
    model,
    profile,
    profiles,
    buttons,
    firmware,
    battery,
    hertz: rate ? Number(rate[0]) : null,
    stages,
    active,
    lod: await when("lod", async () => {
      const r = await send(1, 0x88, 3, [profile]);
      return { mm: lodMm(r[7]), mode: r[8] };
    }),
    motionSync: await flag("motionSync", 0x80 | TOGGLE.motionSync),
    angleSnap: await flag("angleSnap", 0x80 | TOGGLE.angleSnap),
    ripple: await flag("ripple", 0x80 | TOGGLE.ripple),
    debounce: await when("debounce", () => value(0, 0x88)),
    sleep: await when("sleep", async () => {
      const r = await send(0, 0x87, 3, [profile]);
      const v = (r[7] << 8) | r[8];
      return model.brand === "LunaFury" && v === 0xffff ? 0 : v;
    }),
    ...(has("tracking")
      ? { tracking: await flag("tracking", 0x80 | TOGGLE.tracking) }
      : {}),
    ...(has("buttonRate")
      ? {
          buttonRate: await optional(async () => {
            const code = (await send(0, 0x9f, 2, [profile]))[7];
            return XVI_BUTTON_RATES.find(([c]) => c === code)?.[1] ?? null;
          }),
        }
      : {}),
  };
}

export const readXvi = (device: BatteryHid, delay = 40) =>
  withXvi(device, readState, delay);

function check(change: XviChange, s: XviState) {
  const refuse = (message: string) => {
    throw new Error(message);
  };
  if (change.kind === "hertz") {
    if (!s.model.rates.includes(change.value))
      refuse("This connection does not offer that polling rate.");
    return;
  }
  if (change.kind === "profile") {
    if (s.profiles === null) refuse("The mouse does not support this setting.");
    if (change.value < 1 || change.value > s.profiles!)
      refuse(`The mouse has ${s.profiles} profiles.`);
    return;
  }
  if (change.kind === "button") {
    if (s.buttons === null) refuse("The mouse does not support this setting.");
    if (!s.buttons![change.index]) refuse("Choose one of the listed buttons.");
    const listed = xviActionsFor(s.model).some((a) =>
      sameBinding(a.binding, change.binding),
    );
    if (!listed && !validXviKey(change.binding))
      refuse("Choose a listed action or a key.");
    if (s.model.brand === "LunaFury") {
      if (change.index === 0) refuse("Left stays Left click on this mouse.");
      const now = s.buttons![change.index];
      if (!xviActionFor(now) && !validXviKey(now))
        refuse("Macros and unknown assignments stay as they are.");
    }
    // Left click is kept on some button, or the mouse could not be used.
    const left = XVI_ACTIONS[0].binding;
    if (
      !sameBinding(change.binding, left) &&
      s.buttons!.every((b, i) => i === change.index || !sameBinding(b, left))
    )
      refuse("Keep Left click on at least one button.");
    return;
  }
  if (change.kind === "active" && s.active === null)
    refuse("The mouse does not support this setting.");
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!s.stages[stage - 1])
      refuse(`The mouse has ${s.stages.length} DPI stages.`);
    if (change.kind === "dpi" && !validXviDpi(change.value, s.model.maxDpi))
      refuse(`DPI is 50 to ${s.model.maxDpi} in steps of 50.`);
    return;
  }
  if (s[change.kind] === null || s[change.kind] === undefined)
    refuse("The mouse does not support this setting.");
  // The two modes the WLmouse hub writes back with the distance.
  if (
    change.kind === "lod" &&
    s.model.brand === "WLmouse" &&
    ![3, 11].includes(s.lod!.mode)
  )
    refuse("The mouse reported a lift-off mode BROKE does not recognise.");
  if (change.kind === "lod" && !s.model.lod.includes(change.value))
    refuse("That lift-off distance is not offered for this mouse.");
  if (change.kind === "debounce" && !XVI_DEBOUNCE.includes(change.value))
    refuse("Choose a listed debounce time.");
  if (
    change.kind === "buttonRate" &&
    !xviButtonRates(s.model).includes(change.value)
  )
    refuse("This connection does not offer that button rate.");
  if (
    change.kind === "sleep" &&
    !xviSleepOptions(s.model).includes(change.value)
  )
    refuse("Choose a listed sleep time.");
}

const holds = (change: XviChange, s: XviState) =>
  change.kind === "dpi"
    ? s.stages[change.stage - 1]?.x === change.value &&
      s.stages[change.stage - 1]?.y === change.value
    : change.kind === "lod"
      ? s.lod?.mm === change.value
      : change.kind === "profile"
        ? s.profile === change.value
        : change.kind === "button"
          ? !!s.buttons?.[change.index] &&
            sameBinding(s.buttons[change.index], change.binding)
          : s[change.kind] === change.value;

/** Fresh read, one command, full read back. */
export const applyXvi = (
  device: BatteryHid,
  change: XviChange,
  delay = 40,
): Promise<XviState> =>
  withXvi(
    device,
    async (send, model) => {
      const before = await readState(send, model);
      check(change, before);
      const p = before.profile;
      if (change.kind === "hertz")
        await send(1, 0x00, 2, [p, XVI_RATE_CODES[change.value]]);
      else if (change.kind === "active")
        await send(1, 0x02, 2, [p, change.value]);
      else if (change.kind === "dpi" && model.brand === "LunaFury") {
        // Keep dormant slots and trailing bytes exactly as stored.
        const raw = (await send(1, 0x81, 10, [p, model.stages])).slice(6, 32);
        if (raw[0] !== p || raw[1] !== before.stages.length)
          throw new Error("The DPI table changed while reading. Read again.");
        const at = 2 + (change.stage - 1) * 4;
        const v = change.value;
        raw.splice(at, 4, v >> 8, v & 255, v >> 8, v & 255);
        await send(1, 0x01, 26, raw);
      } else if (change.kind === "dpi") {
        const stages = before.stages.map((s, i) =>
          i === change.stage - 1 ? { x: change.value, y: change.value } : s,
        );
        await send(1, 0x01, 26, [
          p,
          stages.length,
          ...stages.flatMap((s) => [s.x >> 8, s.x & 255, s.y >> 8, s.y & 255]),
        ]);
      } else if (change.kind === "lod") {
        // Only the WLmouse hub writes its mode byte back with the distance.
        if (model.brand === "WLmouse")
          await send(1, 0x08, 3, [p, lodByte(change.value), before.lod!.mode]);
        else await send(1, 0x08, 2, [p, lodByte(change.value)]);
      } else if (change.kind === "debounce")
        await send(0, 0x08, 2, [p, change.value]);
      else if (change.kind === "profile")
        await send(0, 0x05, 1, [change.value]);
      else if (change.kind === "button") {
        const { fn, data } = change.binding;
        await send(3, 0x00, 5 + data.length, [
          p,
          XVI_BUTTONS[change.index].id,
          0,
          fn,
          data.length,
          ...data,
        ]);
      } else if (change.kind === "buttonRate") {
        const code = XVI_BUTTON_RATES.find(([, hz]) => hz === change.value)![0];
        await send(0, 0x1f, 2, [p, code]);
      } else if (change.kind === "sleep") {
        const v = change.value === 0 ? 0xffff : change.value;
        await send(0, 0x07, 3, [p, v >> 8, v & 255]);
      } else await send(1, TOGGLE[change.kind], 2, [p, change.value ? 1 : 0]);
      const after = await readState(send, model);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    delay,
  );
