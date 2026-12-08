import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Redragon Holtek wired mice: Predator M612 (04D9:FC61), K1NG 1K M724
 * (04D9:FC7A) and M901 Perdition (04D9:FC5E).
 *
 * Source, read 2026-12-08 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/redragon/{holtek,m612,m724,m901}.ts, src/drivers/redragon/hid.ts and
 * docs/redragon-m612/m724/m901-testing.md. The M612 was driven from Chrome
 * over WebHID (DPI, active stage, polling and profiles written, read back
 * and felt); the M724 and M901 through hidraw with the same feature reports.
 * BROKE itself has not checked these mice.
 *
 * Wire: collection 0xFFA0 / 0x01, feature report 2. One flat memory:
 *   read   F2 lo hi len           then GET_FEATURE → 08 lo base+hi len 00 FA FA data
 *   write  F3 lo hi len 00 00 00 data (≤ 8 bytes)
 *   commit F1 02 code; codes 04 01 02 08 10 reload each area
 *   session F5 00 … F5 01 around writes. A session left open hangs the
 *   interface until the mouse is replugged, so it is always closed.
 * No checksum; a malformed frame stalls.
 *
 * Buttons (M612, M724): four bytes per slot from the profile's button base,
 * action codes as RDCfg writes them. Left click stays on some button.
 * Lighting (M612 only): the global effect bit at 0x446 and that effect's
 * 8-byte block [flag, R, G, B, kind, speed, ?, brightness]. Flash is shown
 * but not written (not checked on the mouse); M724 lighting is not sent
 * (only a static colour was checked there). Macros are never sent.
 */
export interface RedragonHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

type Ids = { vendorId: number | null; productId: number | null };

const M724_CODES = [
  4, 6, 9, 11, 13, 15, 18, 20, 22, 24, 27, 29, 31, 33, 36, 38, 40, 43, 45, 47,
  49, 52, 54, 56, 58, 61, 63, 65, 67, 70, 72, 74, 77, 79, 81, 83, 86, 88, 90,
  92, 95, 97, 99, 102, 104, 106, 108, 111, 113, 115, 117, 120, 122, 124, 127,
  129, 131, 133, 135, 138, 140,
];
const M724_LABELS = [
  ...M724_CODES.map((_, i) => (i + 2) * 100),
  ...Array.from({ length: 31 }, (_, i) => 6400 + i * 200),
];
/** RDCfg's 146 slider labels for the M612; rounded vendor values. */
const M612_LABELS = [
  500, 570, 600, 640, 680, 700, 760, 800, 830, 870, 900, 950, 980, 1000, 1060,
  1100, 1140, 1170, 1200, 1250, 1300, 1330, 1360, 1400, 1440, 1480, 1500, 1550,
  1600, 1630, 1670, 1700, 1740, 1780, 1800, 1860, 1900, 1930, 1970, 2000, 2050,
  2090, 2100, 2160, 2200, 2240, 2280, 2300, 2350, 2400, 2430, 2470, 2500, 2540,
  2580, 2600, 2660, 2700, 2730, 2770, 2800, 2850, 2880, 2900, 2960, 3000, 3040,
  3070, 3100, 3150, 3200, 3230, 3260, 3300, 3340, 3380, 3400, 3450, 3500, 3530,
  3570, 3600, 3640, 3680, 3700, 3760, 3800, 3830, 3870, 3900, 3950, 3990, 4000,
  4100, 4180, 4250, 4330, 4400, 4480, 4560, 4630, 4700, 4780, 4860, 4940, 5000,
  5100, 5160, 5240, 5300, 5400, 5470, 5540, 5600, 5700, 5770, 5850, 5900, 6000,
  6080, 6150, 6230, 6300, 6380, 6460, 6530, 6600, 6680, 6760, 6840, 6900, 7000,
  7060, 7140, 7200, 7300, 7370, 7440, 7500, 7600, 7670, 7750, 7800, 7900, 7980,
  8000,
];
/** Slider position where the M612 switches to range 1. */
const M612_RANGE1 = 93;

type Code = { value: number; range: number };
export type RedragonModel = {
  model: string;
  name: string;
  /** Byte 3 of a read answer is this plus the address high byte. */
  replyBase: number;
  labels: number[];
  encode: (position: number) => Code;
  decode: (value: number, range: number) => number | null;
  /** Lift-off `[level, 00]`, where the mouse honours it. */
  liftOff?: number;
  buttons?: {
    names: string[];
    offsets: number[];
    actions: [string, number[]][];
    /** What a plain "Key X" writes before the usage. */
    keyPrefix: number[];
  };
  /** The M612's global effect selector and per-effect blocks. */
  lighting?: boolean;
};

const M612_ACTIONS: [string, number[]][] = [
  ["Left click", [0x81]],
  ["Right click", [0x82]],
  ["Middle click", [0x83]],
  ["Back", [0x84]],
  ["Forward", [0x85]],
  ["Scroll up", [0x8b]],
  ["Scroll down", [0x8c]],
  ["Rapid fire", [0x99, 0x81, 0x03]],
  ["DPI cycle", [0x88]],
  ["DPI up", [0x8a]],
  ["DPI down", [0x89]],
  ["Profile cycle", [0x8d]],
  ["Profile up", [0x94]],
  ["Profile down", [0x95]],
  ["Polling rate up", [0x97]],
  ["Polling rate down", [0x98]],
  ["Lighting effect cycle", [0x9b, 0x08]],
  ["Disabled", []],
];
const M724_ACTIONS: [string, number[]][] = [
  ...M612_ACTIONS.map(([n, b]): [string, number[]] =>
    n === "Lighting effect cycle" ? [n, [0x9b, 0x04]] : [n, b],
  ),
  ["Play/Pause", [0x8e, 0x01, 0xcd]],
  ["Stop", [0x8e, 0x01, 0xb7]],
  ["Previous track", [0x8e, 0x01, 0xb6]],
  ["Next track", [0x8e, 0x01, 0xb5]],
  ["Volume up", [0x8e, 0x01, 0xe9]],
  ["Volume down", [0x8e, 0x01, 0xea]],
  ["Mute", [0x8e, 0x01, 0xe2]],
];
/** HID keyboard usages (page 0x07) offered for a single key. */
export const REDRAGON_KEYS: [string, number][] = [
  ...Array.from({ length: 26 }, (_, i): [string, number] => [
    String.fromCharCode(65 + i),
    0x04 + i,
  ]),
  ...Array.from({ length: 9 }, (_, i): [string, number] => [
    String(i + 1),
    0x1e + i,
  ]),
  ["0", 0x27],
  ["Enter", 0x28],
  ["Escape", 0x29],
  ["Backspace", 0x2a],
  ["Tab", 0x2b],
  ["Space", 0x2c],
  ...Array.from({ length: 12 }, (_, i): [string, number] => [
    `F${i + 1}`,
    0x3a + i,
  ]),
  ["Print Screen", 0x46],
  ["Insert", 0x49],
  ["Home", 0x4a],
  ["Page Up", 0x4b],
  ["Delete", 0x4c],
  ["End", 0x4d],
  ["Page Down", 0x4e],
  ["Right arrow", 0x4f],
  ["Left arrow", 0x50],
  ["Down arrow", 0x51],
  ["Up arrow", 0x52],
];
const MODS: [number, string][] = [
  [1, "Ctrl"],
  [2, "Shift"],
  [4, "Alt"],
  [8, "Win"],
];
/** RDCfg's named shortcuts (plus Undo/Redo), written as `8F mods usage`. */
export const REDRAGON_SHORTCUTS: [string, number, string][] = [
  ["Copy", 1, "C"],
  ["Cut", 1, "X"],
  ["Paste", 1, "V"],
  ["Select all", 1, "A"],
  ["Undo", 1, "Z"],
  ["Redo", 1, "Y"],
  ["Find", 1, "F"],
  ["Save", 1, "S"],
  ["Switch window", 4, "Tab"],
  ["Close window", 4, "F4"],
  ["File explorer", 8, "E"],
  ["Run", 8, "R"],
  ["Show desktop", 8, "D"],
  ["Lock PC", 8, "L"],
];
export const redragonKeyUsage = (key: string) =>
  REDRAGON_KEYS.find(([n]) => n === key)![1];
export const redragonComboName = (mods: number, code: number) => {
  const key = REDRAGON_KEYS.find(([, c]) => c === code)?.[0];
  if (!key || mods & ~15) return null;
  return [...MODS.filter(([b]) => mods & b).map(([, n]) => n), key].join("+");
};
const pad = (b: number[]) => [...b, 0, 0, 0, 0].slice(0, 4);
/** Every action a model's buttons take, in display order. */
export function redragonActions(m: RedragonModel): string[] {
  if (!m.buttons) return [];
  return [
    ...m.buttons.actions.map(([n]) => n),
    ...REDRAGON_SHORTCUTS.map(
      ([n, mods, k]) =>
        `${n} (${redragonComboName(mods, redragonKeyUsage(k))})`,
    ),
    ...REDRAGON_KEYS.map(([n]) => `Key ${n}`),
  ];
}
export function redragonEncodeAction(
  m: RedragonModel,
  action: string,
): number[] | null {
  if (!m.buttons) return null;
  const fixed = m.buttons.actions.find(([n]) => n === action);
  if (fixed) return pad(fixed[1]);
  const sc = REDRAGON_SHORTCUTS.find(
    ([n, mods, k]) =>
      `${n} (${redragonComboName(mods, redragonKeyUsage(k))})` === action,
  );
  if (sc) return pad([0x8f, sc[1], redragonKeyUsage(sc[2])]);
  const key = action.startsWith("Key ")
    ? REDRAGON_KEYS.find(([n]) => n === action.slice(4))
    : undefined;
  return key ? pad([...m.buttons.keyPrefix, key[1]]) : null;
}
/** Names a slot; anything not offered is shown and left alone. */
export function redragonDecodeAction(m: RedragonModel, bytes: number[]) {
  const named = redragonActions(m).find((a) =>
    redragonEncodeAction(m, a)!.every((b, i) => b === bytes[i]),
  );
  if (named) return named;
  if (bytes[0] === 0x8f && bytes[3] === 0) {
    const c = redragonComboName(bytes[1], bytes[2]);
    if (c) return `Keys ${c}`;
  }
  return `Vendor action (${bytes.map((b) => b.toString(16).padStart(2, "0")).join(" ")})`;
}

/** M612 effects; `write` false where the effect was not checked on the mouse. */
export const REDRAGON_EFFECTS = [
  {
    name: "Static",
    bit: 0x10,
    block: 0x468,
    color: true,
    speed: false,
    write: true,
  },
  {
    name: "Breathing",
    bit: 0x04,
    block: 0x458,
    color: true,
    speed: true,
    write: true,
  },
  {
    name: "Colour breathing",
    bit: 0x02,
    block: 0x450,
    color: false,
    speed: true,
    write: true,
  },
  {
    name: "Wave",
    bit: 0x01,
    block: 0x448,
    color: false,
    speed: true,
    write: true,
  },
  {
    name: "Flash",
    bit: 0x08,
    block: 0x460,
    color: true,
    speed: true,
    write: false,
  },
  {
    name: "Off",
    bit: 0x20,
    block: null,
    color: false,
    speed: false,
    write: true,
  },
] as const;
const EFFECT_SELECT = 0x0446;
const m724Encode = (i: number): Code =>
  M724_LABELS[i] <= 6200
    ? { value: M724_CODES[i], range: 0 }
    : { value: M724_CODES[M724_LABELS[i] / 200 - 2], range: 1 };
const m724Decode = (value: number, range: number) => {
  const i = M724_CODES.indexOf(value);
  return i < 0 || range > 1 ? null : (i + 2) * 100 * (range + 1);
};
const MODELS: Record<number, RedragonModel> = {
  0xfc61: {
    model: "M612",
    name: "Predator M612",
    replyBase: 0x32,
    labels: M612_LABELS,
    encode: (i) =>
      i < M612_RANGE1
        ? { value: 14 + i, range: 0 }
        : { value: i - 39, range: 1 },
    decode: (value, range) => {
      const i = range === 0 ? value - 14 : range === 1 ? value + 39 : -1;
      const ok = range === 0 ? i < M612_RANGE1 : i >= M612_RANGE1;
      return ok && i >= 0 && i < M612_LABELS.length ? M612_LABELS[i] : null;
    },
    buttons: {
      names: [
        "Left (1)",
        "Right (2)",
        "Wheel click (3)",
        "Fire (4)",
        "Button 5",
        "Button 6",
        "Button 7",
        "Button 8",
        "Button 9",
        "Wheel up",
        "Wheel down",
      ],
      offsets: [
        0x00, 0x04, 0x08, 0x0c, 0x10, 0x14, 0x18, 0x1c, 0x20, 0x28, 0x2c,
      ],
      actions: M612_ACTIONS,
      keyPrefix: [0x8f, 0x00],
    },
    lighting: true,
  },
  0xfc7a: {
    model: "M724",
    name: "K1NG 1K M724",
    replyBase: 0x32,
    labels: M724_LABELS,
    encode: m724Encode,
    decode: m724Decode,
    liftOff: 0x002a,
    buttons: {
      names: [
        "Left",
        "Right",
        "Wheel click",
        "Side front",
        "Side rear",
        "DPI button",
        "Profile button",
        "Wheel up",
        "Wheel down",
      ],
      offsets: [0x00, 0x04, 0x08, 0x0c, 0x10, 0x14, 0x18, 0x28, 0x2c],
      actions: M724_ACTIONS,
      // RDCfg's SINGLE KEY on this mouse, checked on hardware.
      keyPrefix: [0x90, 0x00],
    },
  },
  0xfc5e: {
    model: "M901",
    name: "M901 Perdition",
    replyBase: 0x60,
    labels: M724_LABELS,
    encode: m724Encode,
    decode: m724Decode,
  },
};
export const redragonModelFor = (d: Ids) =>
  d.vendorId === 0x04d9 && d.productId !== null
    ? (MODELS[d.productId] ?? null)
    : null;
export const isRedragon = (d: Ids) => redragonModelFor(d) !== null;
export const redragonInterface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xffa0 &&
      c.usage === 0x01 &&
      (c.featureReports ?? []).some((r) => r.reportId === 2),
  );

/** The label nearest to a requested DPI (ties go to the lower one). */
export function redragonSnap(m: RedragonModel, dpi: number) {
  let best = 0;
  for (let i = 1; i < m.labels.length; i++)
    if (Math.abs(m.labels[i] - dpi) < Math.abs(m.labels[best] - dpi)) best = i;
  return best;
}

const ACTIVE_PROFILE = 0x002c;
const POLL = 0x0032;
const BASES = [0x0042, 0x0102, 0x01b2, 0x0262, 0x0312];
const COMMITS = [0x04, 0x01, 0x02, 0x08, 0x10];
export const REDRAGON_RATES: [number, number][] = [
  [125, 8],
  [250, 4],
  [500, 2],
  [1000, 1],
];
export const REDRAGON_LOD = ["Low", "Medium", "High"] as const;
const slot = (profile: number, stage: number) => BASES[profile] + 2 + 6 * stage;
const BUTTON_BASES = [0x0082, 0x0142, 0x01f2, 0x02a2, 0x0352];
const hex2 = (b: number) => b.toString(16).padStart(2, "0");
export type RedragonLight = {
  /** null when the selector holds an unknown bit. */
  mode: string | null;
  color: string | null;
  /** 1 slowest to 8 fastest. */
  speed: number | null;
  /** 1 to 3. */
  brightness: number | null;
};

export type RedragonState = {
  model: RedragonModel;
  /** From 1. */
  profile: number;
  /** From 1. */
  active: number;
  /** Five stages; null where the mouse holds a code outside the table. */
  stages: (number | null)[];
  hertz: number;
  /** 0 low, 1 medium, 2 high; null on mice without it. */
  lod: number | null;
  /** In the model's button order; null on mice without a known layout. */
  buttons: { name: string; action: string }[] | null;
  light: RedragonLight | null;
};
export type RedragonChange =
  | { kind: "profile"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "hertz"; value: number }
  | { kind: "lod"; value: number }
  | { kind: "button"; index: number; action: string }
  /** Fields left out keep the target effect's own stored values. */
  | {
      kind: "light";
      mode: string;
      color?: string;
      speed?: number;
      brightness?: number;
    };

type Io = {
  read: (address: number, length: number) => Promise<number[]>;
  frame: (bytes: number[]) => Promise<void>;
};

async function withRedragon<T>(
  device: RedragonHid,
  run: (io: Io, model: RedragonModel) => Promise<T>,
  delay: number,
): Promise<T> {
  const model = redragonModelFor(device);
  if (!model || !redragonInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again and choose its configuration interface.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the Redragon software and try again.",
    );
  const wait = () =>
    delay > 0 ? new Promise((r) => setTimeout(r, delay)) : Promise.resolve();
  const frame = async (bytes: number[]) => {
    const body = new Uint8Array(15);
    body.set(bytes);
    await device.sendFeatureReport(2, body);
    await wait();
  };
  const read = async (address: number, length: number) => {
    await frame([0xf2, address & 255, address >> 8, length]);
    const view = await device.receiveFeatureReport(2);
    let r = Array.from(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
    );
    if (r[0] === 2 && r[1] === 0x08) r = r.slice(1);
    if (
      r.length < 7 + length ||
      r[0] !== 0x08 ||
      r[1] !== (address & 255) ||
      r[2] !== model.replyBase + (address >> 8) ||
      r[3] !== length ||
      r[5] !== 0xfa ||
      r[6] !== 0xfa
    )
      throw new Error(
        "The mouse answered something BROKE does not recognise. Nothing was changed.",
      );
    return r.slice(7, 7 + length);
  };
  await device.open();
  try {
    return await run({ read, frame }, model);
  } finally {
    await device.close().catch(() => {});
  }
}

async function readAll(io: Io, model: RedragonModel): Promise<RedragonState> {
  const bad = (what: string) =>
    new Error(`The mouse reported an unknown ${what}. Nothing was changed.`);
  const [profile] = await io.read(ACTIVE_PROFILE, 1);
  if (profile > 4) throw bad("profile");
  const [active] = await io.read(BASES[profile], 1);
  if (active > 4) throw bad("DPI stage");
  const stages: (number | null)[] = [];
  for (let s = 0; s < 5; s++) {
    const b = await io.read(slot(profile, s), 5);
    stages.push(model.decode(b[1], b[2]));
  }
  const [code] = await io.read(POLL + 2 * profile, 1);
  const hertz = REDRAGON_RATES.find(([, c]) => c === code)?.[0];
  if (!hertz) throw bad("polling rate");
  let lod: number | null = null;
  if (model.liftOff !== undefined) {
    const [level] = await io.read(model.liftOff, 1);
    lod = level <= 2 ? level : null;
  }
  let buttons: RedragonState["buttons"] = null;
  if (model.buttons) {
    const { names, offsets } = model.buttons;
    const raw: number[] = [];
    const length = offsets[offsets.length - 1] + 4;
    for (let o = 0; o < length; o += 8)
      raw.push(
        ...(await io.read(BUTTON_BASES[profile] + o, Math.min(8, length - o))),
      );
    buttons = names.map((name, i) => ({
      name,
      action: redragonDecodeAction(
        model,
        raw.slice(offsets[i], offsets[i] + 4),
      ),
    }));
  }
  let light: RedragonLight | null = null;
  if (model.lighting) {
    const [bit] = await io.read(EFFECT_SELECT, 1);
    const effect = REDRAGON_EFFECTS.find((e) => e.bit === bit);
    const block = effect?.block ? await io.read(effect.block, 8) : null;
    light = {
      mode: effect?.name ?? null,
      color:
        block && effect?.color
          ? "#" + block.slice(1, 4).map(hex2).join("")
          : null,
      speed:
        block && effect?.speed && block[5] >= 1 && block[5] <= 8
          ? 9 - block[5]
          : null,
      brightness: block && block[7] >= 1 && block[7] <= 3 ? block[7] : null,
    };
  }
  return {
    model,
    profile: profile + 1,
    active: active + 1,
    stages,
    hertz,
    lod,
    buttons,
    light,
  };
}

export const readRedragon = (device: RedragonHid, delay = 30) =>
  withRedragon(device, readAll, delay);

function check(change: RedragonChange, s: RedragonState) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  const within = (v: number, n: number) =>
    Number.isInteger(v) && v >= 1 && v <= n;
  if (change.kind === "profile" && !within(change.value, 5))
    fail("The mouse has five profiles.");
  if (change.kind === "active" && !within(change.value, 5))
    fail("The mouse has five DPI stages.");
  if (change.kind === "dpi") {
    if (!within(change.stage, 5)) fail("The mouse has five DPI stages.");
    const { labels } = s.model;
    if (
      !Number.isInteger(change.value) ||
      change.value < labels[0] ||
      change.value > labels[labels.length - 1]
    )
      fail(`DPI is ${labels[0]} to ${labels[labels.length - 1]}.`);
  }
  if (
    change.kind === "hertz" &&
    !REDRAGON_RATES.some(([hz]) => hz === change.value)
  )
    fail("The mouse offers 125, 250, 500 and 1000 Hz.");
  if (change.kind === "button") {
    if (!s.buttons) fail("This mouse has no button editor in BROKE.");
    if (!s.buttons![change.index]) fail("Choose one of the listed buttons.");
    if (!redragonEncodeAction(s.model, change.action))
      fail("Choose a listed action.");
    const left = "Left click";
    if (
      change.action !== left &&
      s.buttons!.every((b, i) => i === change.index || b.action !== left)
    )
      fail(
        "Keep Left click on at least one button, or the mouse cannot click.",
      );
  }
  if (change.kind === "light") {
    if (!s.light) fail("This mouse has no lighting control in BROKE.");
    const e = REDRAGON_EFFECTS.find((x) => x.name === change.mode);
    if (!e || !e.write) fail("Choose a listed lighting effect.");
    if (change.color !== undefined && !/^#[0-9a-f]{6}$/i.test(change.color))
      fail("Colour is #rrggbb.");
    if (
      change.speed !== undefined &&
      (!Number.isInteger(change.speed) || change.speed < 1 || change.speed > 8)
    )
      fail("Speed is 1 to 8.");
    if (
      change.brightness !== undefined &&
      ![1, 2, 3].includes(change.brightness)
    )
      fail("Brightness is 1 to 3.");
  }
  if (change.kind === "lod") {
    if (s.lod === null) fail("This mouse has no lift-off setting.");
    if (![0, 1, 2].includes(change.value))
      fail("Lift-off is low, medium or high.");
  }
}

/**
 * Fresh read, the vendor tool's write(s), full read back. A DPI request snaps
 * to the nearest label the vendor slider offers; the state shows that label.
 */
export const applyRedragon = (
  device: RedragonHid,
  change: RedragonChange,
  delay = 30,
): Promise<RedragonState> =>
  withRedragon(
    device,
    async (io, model) => {
      const before = await readAll(io, model);
      check(change, before);
      const p = before.profile - 1;
      const commit = async () => {
        for (const c of COMMITS) await io.frame([0xf1, 0x02, c]);
      };
      /** All writes in one session, one commit block, then each read back. */
      const writeAll = async (list: [number, number[]][]) => {
        await io.frame([0xf5, 0x00]);
        try {
          for (const [address, data] of list)
            await io.frame([
              0xf3,
              address & 255,
              address >> 8,
              data.length,
              0,
              0,
              0,
              ...data,
            ]);
          await commit();
        } finally {
          await io.frame([0xf5, 0x01]);
        }
        for (const [address, data] of list) {
          const back = await io.read(address, data.length);
          if (back.some((b, i) => b !== data[i]))
            throw new Error("The mouse did not confirm the new value.");
        }
      };
      const write = (address: number, data: number[]) =>
        writeAll([[address, data]]);
      let expect = 0;
      if (change.kind === "profile") {
        // As the vendor MODE menu: outside the session, F1 02 01, then the block.
        const [, next] = await io.read(ACTIVE_PROFILE, 2);
        const data = [change.value - 1, next];
        await io.frame([0xf3, ACTIVE_PROFILE, 0, 2, 0, 0, 0, ...data]);
        await io.frame([0xf1, 0x02, 0x01]);
        await commit();
        const back = await io.read(ACTIVE_PROFILE, 2);
        if (back[0] !== data[0] || back[1] !== data[1])
          throw new Error("The mouse did not confirm the new profile.");
      } else if (change.kind === "active") {
        await write(BASES[p], [change.value - 1]);
      } else if (change.kind === "dpi") {
        const at = slot(p, change.stage - 1);
        const [enabled] = await io.read(at, 1);
        const i = redragonSnap(model, change.value);
        const c = model.encode(i);
        expect = model.labels[i];
        await write(at, [enabled, c.value, c.range, c.value, c.range]);
      } else if (change.kind === "hertz") {
        const at = POLL + 2 * p;
        const [, next] = await io.read(at, 2);
        const code = REDRAGON_RATES.find(([hz]) => hz === change.value)![1];
        await write(at, [code, next]);
      } else if (change.kind === "button") {
        const { offsets } = model.buttons!;
        await write(
          BUTTON_BASES[p] + offsets[change.index],
          redragonEncodeAction(model, change.action)!,
        );
      } else if (change.kind === "light") {
        const e = REDRAGON_EFFECTS.find((x) => x.name === change.mode)!;
        const [, next] = await io.read(EFFECT_SELECT, 2);
        const list: [number, number[]][] = [];
        if (e.block !== null) {
          const block = await io.read(e.block, 8);
          if (e.color && change.color)
            block.splice(
              1,
              3,
              ...[1, 3, 5].map((i) =>
                parseInt(change.color!.slice(i, i + 2), 16),
              ),
            );
          if (e.speed && change.speed !== undefined)
            block[5] = 9 - change.speed;
          if (change.brightness !== undefined) block[7] = change.brightness;
          list.push([e.block, block]);
        }
        list.push([EFFECT_SELECT, [e.bit, next]]);
        await writeAll(list);
      } else {
        const [, next] = await io.read(model.liftOff!, 2);
        await write(model.liftOff!, [change.value, next]);
      }
      const after = await readAll(io, model);
      const held =
        change.kind === "dpi"
          ? after.stages[change.stage - 1] === expect
          : change.kind === "hertz"
            ? after.hertz === change.value
            : change.kind === "lod"
              ? after.lod === change.value
              : change.kind === "button"
                ? after.buttons?.[change.index]?.action === change.action
                : change.kind === "light"
                  ? after.light?.mode === change.mode &&
                    (change.color === undefined ||
                      after.light.color === change.color.toLowerCase()) &&
                    (change.speed === undefined ||
                      after.light.speed === change.speed) &&
                    (change.brightness === undefined ||
                      after.light.brightness === change.brightness)
                  : after[change.kind] === change.value;
      if (!held) throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    delay,
  );
