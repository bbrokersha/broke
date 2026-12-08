import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import {
  REDRAGON_KEYS,
  REDRAGON_SHORTCUTS,
  redragonComboName,
  redragonKeyUsage,
} from "./redragon";

/**
 * Redragon M690 PRO ("MIRAGE PRO"): a SinoWealth design, cable 258A:002E
 * and its 2.4 GHz receiver 258A:002F. Unrelated to the Holtek Redragons in
 * redragon.ts.
 *
 * Source: OpenMouse mouse-protocol (AGPL-3.0, 7b3b657),
 * docs/redragon-m690-pro-testing.md, src/redragon/m690-pro.ts and
 * src/drivers/redragon/m690-pro-hid.ts, read as text. The owner checked three
 * units (firmware 2.95 and 2.97, receiver 6.05) in Chrome over the cable and
 * the receiver: every write matched the vendor app on the wire and read back
 * identically. BROKE has not been run on this mouse.
 *
 * A command on feature report 5 selects the block feature report 8 answers.
 * Settings (154 bytes) and buttons (88 bytes) are read, changed and written
 * back whole, settings first, then buttons with an `a5` trailer, as the
 * vendor app does; both are read back and compared.
 *
 * Quirks honoured here:
 * - Chrome cannot read report 5 (the mouse stalls any read longer than 8
 *   bytes), so there is no battery, identify or link check. The mouse is
 *   recognised by its settings block (`a5` end marker, byte 9 = 0x13);
 *   258A:002F is a generic SinoWealth receiver id, so nothing is written
 *   to a block that does not match.
 * - The cable and the receiver keep separate settings banks (0x11/0x12 and
 *   0x21/0x22); each id uses its own, as the vendor app does.
 * - Through the receiver a write made while the mouse is off is accepted and
 *   read back, then undone by the mouse when it reconnects. The panel warns.
 * - DPI is a position in the vendor's list of 24 values, not a number.
 * - Lighting values are sent as the panel shows them, never "kept when
 *   equal": that rule broke effect switches on this mouse.
 * - Not sent: macros (0x30/0x31), stage count and disabled stages, breathing
 *   colours, keys with right-hand modifiers.
 */
export interface M690Hid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

type Ids = { vendorId: number | null; productId: number | null };
const BANKS: Record<number, { config: number; buttons: number }> = {
  0x002e: { config: 0x11, buttons: 0x12 },
  0x002f: { config: 0x21, buttons: 0x22 },
};
export const isRedragonM690 = (d: Ids) =>
  d.vendorId === 0x258a && d.productId !== null && d.productId in BANKS;
export const m690Wireless = (d: Ids) => d.productId === 0x002f;
export const m690Interface = (d: BrowserHidDevice) =>
  d.collections.some((c) => {
    const ids = (c.featureReports ?? []).map((r) => r.reportId);
    return c.usagePage === 0xff00 && ids.includes(5) && ids.includes(8);
  });

const CONFIG = 154;
const BUTTONS = 88;
const BLOCK = 520;
const MODEL_BYTE = 0x13;
const O = {
  model: 0x09,
  polling: 0x0a,
  stages: 0x0b,
  dpi: 0x0d,
  effect: 0x45,
  wave: 0x46,
  steady: 0x48,
  breathing: 0x4c,
  colours: 0x66,
};
/** The vendor app's DPI list; each stage stores a 1-based position in it. */
export const M690_DPI = [
  250, 500, 800, 1000, 1200, 1500, 1750, 2000, 2250, 2400, 2750, 3000, 3200,
  3500, 3750, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7500, 8000,
];
export const M690_RATES: [number, number][] = [
  [125, 1],
  [250, 2],
  [500, 3],
  [1000, 4],
];
/** Effect byte at 0x45 and its parameter byte; Off is Static at brightness 0. */
const EFFECTS = [
  { name: "Static", code: 2, at: O.steady, speed: false },
  { name: "Wave", code: 1, at: O.wave, speed: true },
  { name: "Breathing", code: 3, at: O.breathing, speed: true },
] as const;
export const M690_EFFECTS = ["Static", "Wave", "Breathing", "Off"] as const;

/** The vendor app's buttons and the slot each one uses (4 and 5 swap). */
export const M690_BUTTONS: [string, number][] = [
  ["Left (1)", 1],
  ["Right (2)", 2],
  ["Wheel click (3)", 3],
  ["Forward (4)", 5],
  ["Back (5)", 4],
  ["DPI up (6)", 6],
  ["DPI down (7)", 7],
  ["Fire (8)", 8],
];
const FIXED: [string, number[]][] = [
  ["Left click", [0x11, 0x01, 0, 0]],
  ["Right click", [0x11, 0x02, 0, 0]],
  ["Middle click", [0x11, 0x04, 0, 0]],
  ["Back", [0x11, 0x08, 0, 0]],
  ["Forward", [0x11, 0x10, 0, 0]],
  ["DPI up", [0x41, 0x01, 0, 0]],
  ["DPI down", [0x41, 0x02, 0, 0]],
  ["Three click", [0x31, 0x01, 0x32, 0x03]],
  ["Lighting on/off", [0x50, 0x02, 0, 0]],
  ["Disabled", [0x50, 0x01, 0, 0]],
];
/** Consumer keys: one bit in the order of the mouse's own report 2. */
const MEDIA: [string, number, number][] = [
  ["Play/Pause", 0, 3],
  ["Next track", 0, 0],
  ["Previous track", 0, 1],
  ["Mute", 0, 4],
  ["Volume up", 0, 6],
  ["Volume down", 0, 7],
  ["Web back", 2, 2],
  ["Web forward", 2, 3],
  ["Web refresh", 2, 5],
];
const shortcutName = ([n, mods, k]: [string, number, string]) =>
  `${n} (${redragonComboName(mods, redragonKeyUsage(k))})`;

export function m690Actions(): string[] {
  return [
    ...FIXED.map(([n]) => n),
    ...MEDIA.map(([n]) => n),
    ...REDRAGON_SHORTCUTS.map(shortcutName),
    ...REDRAGON_KEYS.map(([n]) => `Key ${n}`),
  ];
}
export function m690EncodeAction(action: string): number[] | null {
  const fixed = FIXED.find(([n]) => n === action);
  if (fixed) return [...fixed[1]];
  const media = MEDIA.find(([n]) => n === action);
  if (media) {
    const b = [0x22, 0, 0, 0];
    b[1 + media[1]] = 1 << media[2];
    return b;
  }
  const sc = REDRAGON_SHORTCUTS.find((s) => shortcutName(s) === action);
  if (sc) return [0x21, sc[1], redragonKeyUsage(sc[2]), 0];
  const key = action.startsWith("Key ")
    ? REDRAGON_KEYS.find(([n]) => n === action.slice(4))
    : undefined;
  return key ? [0x21, 0, key[1], 0] : null;
}
const hex = (b: number[]) =>
  b.map((x) => x.toString(16).padStart(2, "0")).join(" ");
/** Names a slot; macros and anything not offered are shown and left alone. */
export function m690DecodeAction(bytes: number[]) {
  const named = m690Actions().find((a) =>
    m690EncodeAction(a)!.every((b, i) => b === bytes[i]),
  );
  if (named) return named;
  if (bytes[0] === 0x21 && bytes[3] === 0) {
    const c = redragonComboName(bytes[1], bytes[2]);
    if (c) return `Keys ${c}`;
  }
  if (bytes[0] === 0x70) return `Macro ${bytes[1]}`;
  return `Custom (${hex(bytes)})`;
}

export type M690Light = {
  mode: (typeof M690_EFFECTS)[number] | null;
  /** Static colour (the selected swatch slot). */
  color: string;
  /** 1 slowest to 5 fastest; null on Static and Off. */
  speed: number | null;
  /** 1 to 4. */
  brightness: number | null;
};
export type M690State = {
  wireless: boolean;
  hertz: number | null;
  /** From 1. */
  active: number;
  /** Five stages; null where the mouse holds a code outside the list. */
  stages: (number | null)[];
  light: M690Light;
  buttons: { name: string; action: string }[];
};
export type M690Change =
  | { kind: "hertz"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "button"; index: number; action: string }
  | {
      kind: "light";
      mode: (typeof M690_EFFECTS)[number];
      color: string;
      speed: number;
      brightness: number;
    };

/** The value the vendor slider would land on (ties go to the lower one). */
export const m690Snap = (dpi: number) =>
  M690_DPI.reduce((best, v) =>
    Math.abs(v - dpi) < Math.abs(best - dpi) ? v : best,
  );

const rgb = (b: number[], at: number) =>
  "#" + hex(b.slice(at, at + 3)).replaceAll(" ", "");
function decode(config: number[], buttons: number[], wireless: boolean) {
  const code = config[O.polling] & 15;
  const effect = EFFECTS.find((e) => e.code === config[O.effect]);
  const p = effect ? config[effect.at] : 0;
  const slot = config[O.steady] & 15;
  const off = effect?.name === "Static" && p >> 4 === 0;
  const light: M690Light = {
    mode: off ? "Off" : (effect?.name ?? null),
    color: rgb(config, O.colours + 3 * (slot < 7 ? slot : 0)),
    speed: effect?.speed && (p & 15) <= 4 ? (p & 15) + 1 : null,
    brightness: !off && p >> 4 >= 1 && p >> 4 <= 4 ? p >> 4 : null,
  };
  return {
    wireless,
    hertz: M690_RATES.find(([, c]) => c === code)?.[0] ?? null,
    active: config[O.stages] >> 4,
    stages: Array.from(
      { length: 5 },
      (_, i) => M690_DPI[config[O.dpi + 2 * i] - 1] ?? null,
    ),
    light,
    buttons: M690_BUTTONS.map(([name, s]) => ({
      name,
      action: m690DecodeAction(buttons.slice(4 + 4 * s, 8 + 4 * s)),
    })),
  };
}

type Io = { config: () => Promise<number[]>; buttons: () => Promise<number[]> };
const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

async function withM690<T>(
  device: M690Hid,
  run: (
    io: Io,
    write: (config: number[], buttons: number[]) => Promise<void>,
  ) => Promise<T>,
  delay: number,
): Promise<T> {
  const bank = device.vendorId === 0x258a ? BANKS[device.productId] : null;
  if (!bank || !m690Interface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again and choose its configuration interface.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the Redragon software and try again.",
    );
  const block = async (cmd: number, length: number) => {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(delay * 2.5);
      try {
        await device.sendFeatureReport(
          5,
          Uint8Array.from([cmd, 0, 0, 0, 0, 0, 0]),
        );
        await sleep(delay);
        const view = await device.receiveFeatureReport(8);
        let b = Array.from(
          new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
        );
        // Some platforms keep the report id, others drop it.
        if (b[0] !== 8) b = [8, ...b];
        if (b.length >= length && b[1] === cmd) return b.slice(0, length);
        last = null;
      } catch (e) {
        last = e;
      }
    }
    throw new Error(
      last instanceof Error
        ? `The mouse did not answer (${last.message}).`
        : "The mouse answered something BROKE does not recognise. Nothing was changed.",
    );
  };
  const io: Io = {
    config: async () => {
      const b = await block(bank.config, CONFIG);
      if (b[CONFIG - 2] !== 0xa5 || b[O.model] !== MODEL_BYTE)
        throw new Error(
          "This receiver's settings are not the Redragon M690 PRO's. Nothing was changed.",
        );
      return b;
    },
    buttons: () => block(bank.buttons, BUTTONS),
  };
  const send = async (b: number[], length: number, trailer?: number) => {
    const frame = new Uint8Array(BLOCK);
    frame.set(b.slice(0, length));
    frame[3] = length - 8;
    if (trailer !== undefined) frame[length] = trailer;
    await device.sendFeatureReport(8, frame.slice(1));
    await sleep((delay * 10) / 3); // 200 ms at the default, as OpenMouse
  };
  const write = async (config: number[], buttons: number[]) => {
    await send(config, CONFIG);
    await send(buttons, BUTTONS, 0xa5);
    const [c, b] = [await io.config(), await io.buttons()];
    if (c.some((v, i) => v !== config[i]) || b.some((v, i) => v !== buttons[i]))
      throw new Error("The mouse did not confirm the new value.");
  };
  await device.open();
  try {
    return await run(io, write);
  } finally {
    await device.close().catch(() => {});
  }
}

export const readRedragonM690 = (device: M690Hid, delay = 60) =>
  withM690(
    device,
    async (io) =>
      decode(await io.config(), await io.buttons(), m690Wireless(device)),
    delay,
  );

function check(change: M690Change, s: M690State) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  const stage = change.kind === "active" ? change.value : 0;
  if (change.kind === "dpi") {
    if (!(change.stage >= 1 && change.stage <= 5)) fail("Choose stage 1–5.");
    if (!M690_DPI.includes(change.value))
      fail("Choose one of the values the Redragon software offers.");
  }
  if (change.kind === "active" && !(stage >= 1 && stage <= 5))
    fail("Choose stage 1–5.");
  if (
    change.kind === "hertz" &&
    !M690_RATES.some(([hz]) => hz === change.value)
  )
    fail("The mouse offers 125, 250, 500 and 1000 Hz.");
  if (change.kind === "button") {
    if (!s.buttons[change.index]) fail("Choose one of the listed buttons.");
    if (!m690EncodeAction(change.action)) fail("Choose a listed action.");
    if (
      change.action !== "Left click" &&
      s.buttons.every((b, i) => i === change.index || b.action !== "Left click")
    )
      fail(
        "Keep Left click on at least one button, or the mouse cannot click.",
      );
  }
  if (change.kind === "light") {
    if (!M690_EFFECTS.includes(change.mode)) fail("Choose a listed effect.");
    if (!/^#[0-9a-f]{6}$/i.test(change.color)) fail("Choose a colour.");
    if (!(change.speed >= 1 && change.speed <= 5)) fail("Speed is 1–5.");
    if (!(change.brightness >= 1 && change.brightness <= 4))
      fail("Brightness is 1–4.");
  }
}

function edit(config: number[], buttons: number[], change: M690Change) {
  const c = [...config];
  const b = [...buttons];
  if (change.kind === "hertz")
    c[O.polling] =
      (c[O.polling] & 0xf0) |
      M690_RATES.find(([hz]) => hz === change.value)![1];
  if (change.kind === "active")
    c[O.stages] = (change.value << 4) | (c[O.stages] & 15);
  if (change.kind === "dpi")
    c[O.dpi + 2 * (change.stage - 1)] = M690_DPI.indexOf(change.value) + 1;
  if (change.kind === "button") {
    const s = M690_BUTTONS[change.index][1];
    b.splice(4 + 4 * s, 4, ...m690EncodeAction(change.action)!);
  }
  if (change.kind === "light") {
    const off = change.mode === "Off";
    const e = EFFECTS.find((x) => x.name === (off ? "Static" : change.mode))!;
    c[O.effect] = e.code;
    if (e.name === "Static") {
      let slot = c[O.steady] & 15;
      if (slot >= 7) slot = 0;
      c[O.steady] = ((off ? 0 : change.brightness) << 4) | slot;
      if (!off) {
        const v = change.color
          .slice(1)
          .match(/../g)!
          .map((h) => parseInt(h, 16));
        c.splice(O.colours + 3 * slot, 3, ...v);
      }
    } else c[e.at] = (change.brightness << 4) | (change.speed - 1);
  }
  return [c, b];
}

export const applyRedragonM690 = (
  device: M690Hid,
  change: M690Change,
  delay = 60,
) =>
  withM690(
    device,
    async (io, write) => {
      const config = await io.config();
      const buttons = await io.buttons();
      check(change, decode(config, buttons, m690Wireless(device)));
      const [c, b] = edit(config, buttons, change);
      await write(c, b);
      return decode(c, b, m690Wireless(device));
    },
    delay,
  );
