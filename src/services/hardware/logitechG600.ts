import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import { REDRAGON_KEYS, redragonComboName } from "./redragon";

/**
 * Logitech G600 MMO mouse (046D:C24A). Not HID++: three on-board profiles in
 * feature reports F3, F4 and F5 (153 bytes after the id) and the active
 * profile and DPI stage in feature report F0 (3 bytes), all in the vendor
 * collection FF80/0x80, apart from the keyboard collection, so Chrome
 * lets a page reach them.
 *
 * Source: libratbag (MIT, f77322f), src/driver-logitech-g600.c and
 * data/devices/logitech-g600.device, read as text; the report descriptor
 * from a public dump of a G600 (Apple developer forums attachment
 * a735d9a2-25e8-44e1-ac0c-2731868b5dd0). Code here is BROKE's own. BROKE
 * has not been run on this mouse.
 *
 * A profile is read whole, changed, written whole and read back; every
 * field BROKE knows must come back as written. Bytes libratbag leaves
 * unnamed (6–10, 18–30) and the G-shift layer are written back as read
 * and not compared.
 *
 * Quirks honoured here:
 * - Writing the active profile resets the stage in use, so the stage is set
 *   again on F0 afterwards, as libratbag does, and confirmed by F0.
 * - Switching profile starts at that profile's default stage (libratbag).
 * - Polling is stored as 1000 / (value + 1): 125–1000 Hz in eight steps;
 *   BROKE offers 125, 250, 500 and 1000.
 * - DPI is value × 50 (200–8200); 0 turns a stage off. BROKE sets values
 *   only and never makes a stage that is off the default or the one in use.
 * - Off is Solid with black (libratbag); the colour is not kept.
 */
export interface G600Hid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

type Ids = { vendorId: number | null; productId: number | null };
export const isLogitechG600 = (d: Ids) =>
  d.vendorId === 0x046d && d.productId === 0xc24a;
export const g600Interface = (d: BrowserHidDevice) =>
  d.collections.some((c) => {
    const ids = (c.featureReports ?? []).map((r) => r.reportId);
    return c.usagePage === 0xff80 && ids.includes(0xf0) && ids.includes(0xf3);
  });

const ACTIVE = 0xf0;
const PROFILES = [0xf3, 0xf4, 0xf5];
const SIZE = 154;
const O = {
  red: 1,
  effect: 4,
  duration: 5,
  frequency: 11,
  shift: 12,
  default: 13,
  dpi: 14,
  buttons: 31,
};
/** Bytes BROKE names and therefore compares after a write. */
const KNOWN = [
  ...Array.from({ length: 6 }, (_, i) => i),
  ...Array.from({ length: 7 }, (_, i) => 11 + i),
  ...Array.from({ length: 60 }, (_, i) => O.buttons + i),
];
export const G600_RATES = [125, 250, 500, 1000];
export const G600_DPI = { min: 200, max: 8200, step: 50 };
export const G600_EFFECTS = ["Solid", "Breathe", "Cycle", "Off"] as const;
export const G600_BUTTONS = 20;

const FIXED: [string, number][] = [
  ["Left click", 0x01],
  ["Right click", 0x02],
  ["Middle click", 0x03],
  ["Back (button 4)", 0x04],
  ["Forward (button 5)", 0x05],
  ["DPI up", 0x11],
  ["DPI down", 0x12],
  ["DPI cycle", 0x13],
  ["Profile cycle", 0x14],
  ["DPI shift", 0x15],
  ["G-shift", 0x17],
];
/** Single keys: the shared list plus - and =, the G600's own defaults. */
const KEYS: [string, number][] = [...REDRAGON_KEYS, ["-", 0x2d], ["=", 0x2e]];
export function g600Actions(): string[] {
  return [...FIXED.map(([n]) => n), ...KEYS.map(([n]) => `Key ${n}`)];
}
export function g600EncodeAction(action: string): number[] | null {
  const fixed = FIXED.find(([n]) => n === action);
  if (fixed) return [fixed[1], 0, 0];
  const key = action.startsWith("Key ")
    ? KEYS.find(([n]) => n === action.slice(4))
    : undefined;
  return key ? [0, 0, key[1]] : null;
}
const hex = (b: number[]) =>
  b.map((x) => x.toString(16).padStart(2, "0")).join(" ");
/** Names a button's three bytes; anything not offered is shown and kept. */
export function g600DecodeAction(b: number[]) {
  if (b[0] === 0 && b[1] === 0 && b[2] === 0) return "Nothing";
  const fixed = FIXED.find(([, c]) => c === b[0]);
  if (fixed && b[1] === 0 && b[2] === 0) return fixed[0];
  if (b[0] === 0) {
    if (b[1] === 0) {
      const k = KEYS.find(([, c]) => c === b[2]);
      if (k) return `Key ${k[0]}`;
    }
    const c = redragonComboName(b[1], b[2]);
    if (c) return `Keys ${c}`;
  }
  return `Custom (${hex(b)})`;
}

export type G600Light = {
  mode: (typeof G600_EFFECTS)[number] | null;
  color: string;
  /** Seconds, for Breathe and Cycle. */
  seconds: number;
};
export type G600State = {
  /** From 1. */
  profile: number;
  /** From 1; the stage in use. */
  active: number;
  /** From 1; the stage the profile starts at. */
  start: number;
  hertz: number;
  /** DPI, or null for a stage that is off. */
  stages: (number | null)[];
  light: G600Light;
  buttons: string[];
};
export type G600Change =
  | { kind: "profile"; value: number }
  | { kind: "active"; value: number }
  | { kind: "start"; value: number }
  | { kind: "hertz"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "button"; index: number; action: string }
  | {
      kind: "light";
      mode: (typeof G600_EFFECTS)[number];
      color: string;
      seconds: number;
    };

const rgb = (b: number[]) =>
  "#" + hex(b.slice(O.red, O.red + 3)).replaceAll(" ", "");
const stageOf = (f0: number[]) => (f0[1] >> 1) & 3;
const profileOf = (f0: number[]) => f0[1] >> 4;
function decode(p: number[], f0: number[]): G600State {
  const black = p[1] === 0 && p[2] === 0 && p[3] === 0;
  const effect = p[O.effect];
  return {
    profile: profileOf(f0) + 1,
    active: stageOf(f0) + 1,
    start: p[O.default],
    hertz: Math.round(1000 / (p[O.frequency] + 1)),
    stages: Array.from({ length: 4 }, (_, i) =>
      p[O.dpi + i] ? p[O.dpi + i] * 50 : null,
    ),
    light: {
      mode:
        effect === 0
          ? black
            ? "Off"
            : "Solid"
          : effect === 1
            ? "Breathe"
            : effect === 2
              ? "Cycle"
              : null,
      color: rgb(p),
      seconds: p[O.duration],
    },
    buttons: Array.from({ length: G600_BUTTONS }, (_, i) =>
      g600DecodeAction(p.slice(O.buttons + 3 * i, O.buttons + 3 * i + 3)),
    ),
  };
}

type Io = {
  active: () => Promise<number[]>;
  profile: (index: number) => Promise<number[]>;
  setActive: (byte: number) => Promise<void>;
  write: (index: number, p: number[]) => Promise<void>;
};
const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

/** Errors BROKE raises itself; anything else is the link failing. */
class Refusal extends Error {}
const refuse = (m: string): never => {
  throw new Refusal(m);
};

async function withG600<T>(
  device: G600Hid,
  run: (io: Io) => Promise<T>,
  delay: number,
): Promise<T> {
  if (!isLogitechG600(device) || !g600Interface(device))
    throw new Error(
      "The G600 settings interface is unavailable. Connect the mouse again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Logitech G HUB or Gaming Software and try again.",
    );
  /** A feature report with its id first, whether or not the platform kept it. */
  const get = async (id: number, size: number) => {
    const view = await device.receiveFeatureReport(id);
    const b = Array.from(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
    );
    if (b.length === size - 1) return [id, ...b];
    if (b.length >= size && b[0] === id) return b.slice(0, size);
    return refuse(
      "The mouse answered something BROKE does not recognise. Nothing was changed.",
    );
  };
  const io: Io = {
    active: () => get(ACTIVE, 4),
    profile: async (i) => {
      const p = await get(PROFILES[i], SIZE);
      if (p[O.default] < 1 || p[O.default] > 4)
        refuse(
          "This profile is not laid out as BROKE expects. Nothing was changed.",
        );
      return p;
    },
    setActive: async (byte) => {
      await device.sendFeatureReport(ACTIVE, Uint8Array.from([byte, 0, 0]));
      await sleep(delay);
    },
    write: async (i, p) => {
      await device.sendFeatureReport(PROFILES[i], Uint8Array.from(p.slice(1)));
      await sleep(delay);
    },
  };
  await device.open();
  try {
    return await run(io);
  } catch (e) {
    if (e instanceof Refusal) throw new Error(e.message);
    throw new Error(
      `The mouse did not answer (${e instanceof Error ? e.message : String(e)}).`,
    );
  } finally {
    await device.close().catch(() => {});
  }
}

/** The active profile's index, refusing one the mouse should not report. */
const indexOf = (f0: number[]) =>
  profileOf(f0) > 2
    ? refuse(
        "The mouse reports a profile BROKE does not know. Nothing was changed.",
      )
    : profileOf(f0);

export const readLogitechG600 = (device: G600Hid, delay = 50) =>
  withG600(
    device,
    async (io) => {
      const f0 = await io.active();
      return decode(await io.profile(indexOf(f0)), f0);
    },
    delay,
  );

function check(change: G600Change, s: G600State) {
  const whole = (v: number, lo: number, hi: number) =>
    Number.isInteger(v) && v >= lo && v <= hi;
  if (change.kind === "profile" && !whole(change.value, 1, 3))
    refuse("Choose profile 1–3.");
  if (change.kind === "active" || change.kind === "start") {
    if (!whole(change.value, 1, 4)) refuse("Choose stage 1–4.");
    if (s.stages[change.value - 1] === null)
      refuse("That stage is off. Give it a DPI value first.");
  }
  if (change.kind === "hertz" && !G600_RATES.includes(change.value))
    refuse("BROKE offers 125, 250, 500 and 1000 Hz.");
  if (change.kind === "dpi") {
    if (!whole(change.stage, 1, 4)) refuse("Choose stage 1–4.");
    if (
      !whole(change.value, G600_DPI.min, G600_DPI.max) ||
      change.value % G600_DPI.step
    )
      refuse("Choose 200–8200 DPI in steps of 50.");
  }
  if (change.kind === "button") {
    if (!whole(change.index, 0, G600_BUTTONS - 1))
      refuse("Choose one of the listed buttons.");
    if (!g600EncodeAction(change.action)) refuse("Choose a listed action.");
    if (
      change.action !== "Left click" &&
      s.buttons.every((b, i) => i === change.index || b !== "Left click")
    )
      refuse(
        "Keep Left click on at least one button, or the mouse cannot click.",
      );
  }
  if (change.kind === "light") {
    if (!G600_EFFECTS.includes(change.mode)) refuse("Choose a listed effect.");
    if (!/^#[0-9a-f]{6}$/i.test(change.color)) refuse("Choose a colour.");
    if (!whole(change.seconds, 1, 15)) refuse("The effect takes 1–15 seconds.");
  }
}

function edit(p: number[], change: G600Change) {
  const c = [...p];
  if (change.kind === "start") c[O.default] = change.value;
  if (change.kind === "hertz") c[O.frequency] = 1000 / change.value - 1;
  if (change.kind === "dpi") c[O.dpi + change.stage - 1] = change.value / 50;
  if (change.kind === "button")
    c.splice(
      O.buttons + 3 * change.index,
      3,
      ...g600EncodeAction(change.action)!,
    );
  if (change.kind === "light") {
    const off = change.mode === "Off";
    c[O.effect] =
      off || change.mode === "Solid" ? 0 : change.mode === "Breathe" ? 1 : 2;
    const v = off
      ? [0, 0, 0]
      : change.color
          .slice(1)
          .match(/../g)!
          .map((h) => parseInt(h, 16));
    c.splice(O.red, 3, ...v);
    if (change.mode === "Breathe" || change.mode === "Cycle")
      c[O.duration] = change.seconds;
  }
  return c;
}

const CONFIRM = "The mouse did not confirm the new value.";

export const applyLogitechG600 = (
  device: G600Hid,
  change: G600Change,
  delay = 50,
) =>
  withG600(
    device,
    async (io) => {
      const f0 = await io.active();
      const index = indexOf(f0);
      const p = await io.profile(index);
      check(change, decode(p, f0));
      if (change.kind === "profile") {
        const to = change.value - 1;
        const next = await io.profile(to);
        await io.setActive(0x80 | (to << 4));
        await io.setActive(0x40 | ((next[O.default] - 1) << 1));
        const after = await io.active();
        if (profileOf(after) !== to) refuse(CONFIRM);
        return decode(next, after);
      }
      if (change.kind === "active") {
        await io.setActive(0x40 | ((change.value - 1) << 1));
        const after = await io.active();
        if (stageOf(after) !== change.value - 1) refuse(CONFIRM);
        return decode(p, after);
      }
      const want = edit(p, change);
      await io.write(index, want);
      // Writing the active profile resets the stage in use; put it back.
      let stage = stageOf(f0);
      if (!want[O.dpi + stage]) stage = want[O.default] - 1;
      await io.setActive(0x40 | (stage << 1));
      const got = await io.profile(index);
      const after = await io.active();
      if (KNOWN.some((i) => got[i] !== want[i]) || stageOf(after) !== stage)
        refuse(CONFIRM);
      return decode(got, after);
    },
    delay,
  );
