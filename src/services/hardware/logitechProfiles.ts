import { F, withLogi, type LogiHid, type LogiSession } from "./logitech";
import { storesLighting } from "./logitechLighting";

/**
 * Logitech onboard profiles (HID++ 2.0 feature 0x8100).
 *
 * Sources, read 2026-12-12: Solaar (hidpp20.py `OnboardProfiles`,
 * `OnboardProfile`, `Button`, `ButtonFunctions`; common.py `crc16`;
 * special_keys.py `MOUSE_BUTTONS`). Implemented from them, not copied. On a
 * physical G102 LIGHTSYNC BROKE has read the profile and stored a lighting
 * effect in it; no other edit is checked on a physical mouse. Macros are
 * neither read nor written.
 *
 *   fn0 → [memory (1 = flash), profile format, macro format, profile count,
 *          out-of-box count, buttons, sectors, size hi, size lo, shift flags]
 *   fn1 [1 onboard | 2 host]   fn2 → [mode]
 *   fn3 [sector hi, lo]        set the active profile   fn4 → [sector hi, lo]
 *   fn5 [sector hi, lo, offset hi, lo] → 16 bytes       read memory
 *   fn6 [sector hi, lo, 0, 0, size hi, lo]              start a sector write
 *   fn7 [up to 16 bytes]                                 data
 *   fn8                                                  end the write
 *
 * Sector 0 lists the profiles as [sector hi, lo, enabled, 0] entries ending
 * with 0xFFFF (when it is empty the list is in ROM, sector 0x0100). A profile
 * sector is `size` bytes: rate (ms), default and shift DPI index, five DPI
 * stages (u16 LE), colour, power mode, angle snapping, write counter, timeouts,
 * 16 buttons and 16 G-buttons of 4 bytes, a 24-character UTF-16 name, four
 * lighting effects, 0xFF padding and a CRC-16/CCITT-FALSE (big endian) of every
 * byte before it.
 */
const SECTOR_RO = 0x100;

export const crc16 = (bytes: ArrayLike<number>, length = bytes.length) => {
  let crc = 0xffff;
  for (let i = 0; i < length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
};

export type ButtonAction =
  | { type: "none" }
  | { type: "mouse"; code: number }
  | { type: "key"; modifiers: number; key: number }
  | { type: "consumer"; code: number }
  | { type: "function"; id: number; data: number }
  | { type: "other"; raw: number[] };

export const MOUSE_BUTTONS: Record<number, string> = {
  0x0001: "Left click",
  0x0002: "Right click",
  0x0004: "Middle click",
  0x0008: "Back",
  0x0010: "Forward",
  0x0020: "Button 6",
  0x0040: "Scroll left",
  0x0080: "Scroll right",
  0x0100: "Button 9",
  0x0200: "Button 10",
  0x2000: "DPI button",
};
export const FUNCTIONS: Record<number, string> = {
  0x01: "Tilt left",
  0x02: "Tilt right",
  0x03: "Next DPI",
  0x04: "Previous DPI",
  0x05: "Cycle DPI",
  0x06: "Default DPI",
  0x07: "Shift DPI",
  0x08: "Next profile",
  0x09: "Previous profile",
  0x0a: "Cycle profile",
  0x0c: "Battery status",
  0x10: "Scroll down",
  0x11: "Scroll up",
};
export const CONSUMER: Record<number, string> = {
  0x00cd: "Play / pause",
  0x00b5: "Next track",
  0x00b6: "Previous track",
  0x00b7: "Stop",
  0x00e2: "Mute",
  0x00e9: "Volume up",
  0x00ea: "Volume down",
};
export const MODIFIERS: Record<number, string> = {
  0x01: "Ctrl",
  0x02: "Shift",
  0x04: "Alt",
  0x08: "Meta",
};
/** USB HID usage ids for the keys BROKE offers. */
export const KEYS: Record<number, string> = (() => {
  const k: Record<number, string> = {};
  for (let i = 0; i < 26; i++) k[0x04 + i] = String.fromCharCode(65 + i);
  for (let i = 1; i <= 9; i++) k[0x1d + i] = String(i);
  k[0x27] = "0";
  for (let i = 1; i <= 12; i++) k[0x39 + i] = `F${i}`;
  Object.assign(k, {
    0x28: "Enter",
    0x29: "Esc",
    0x2a: "Backspace",
    0x2b: "Tab",
    0x2c: "Space",
    0x4c: "Delete",
    0x4f: "Right",
    0x50: "Left",
    0x51: "Down",
    0x52: "Up",
  });
  return k;
})();

export function decodeButton(b: ArrayLike<number>): ButtonAction {
  const behavior = b[0] >> 4;
  if (behavior === 8) {
    if (b[1] === 0 && b[2] === 0xff && b[3] === 0xff) return { type: "none" };
    if (b[1] === 1) return { type: "mouse", code: (b[2] << 8) | b[3] };
    if (b[1] === 2) return { type: "key", modifiers: b[2], key: b[3] };
    if (b[1] === 3) return { type: "consumer", code: (b[2] << 8) | b[3] };
  } else if (behavior === 9) {
    return { type: "function", id: b[1], data: b[3] };
  }
  return { type: "other", raw: [b[0], b[1], b[2], b[3]] };
}
export function encodeButton(a: ButtonAction): number[] {
  switch (a.type) {
    case "none":
      return [0x80, 0x00, 0xff, 0xff];
    case "mouse":
      return [0x80, 0x01, a.code >> 8, a.code & 0xff];
    case "key":
      return [0x80, 0x02, a.modifiers, a.key];
    case "consumer":
      return [0x80, 0x03, a.code >> 8, a.code & 0xff];
    case "function":
      return [0x90, a.id, 0xff, a.data];
    default:
      return a.raw;
  }
}
export const buttonLabel = (a: ButtonAction) => {
  switch (a.type) {
    case "none":
      return "Disabled";
    case "mouse":
      return MOUSE_BUTTONS[a.code] ?? `Mouse button 0x${a.code.toString(16)}`;
    case "key": {
      const mods = Object.entries(MODIFIERS)
        .filter(([bit]) => a.modifiers & Number(bit))
        .map(([, name]) => name);
      return [...mods, KEYS[a.key] ?? `key 0x${a.key.toString(16)}`].join(
        " + ",
      );
    }
    case "consumer":
      return CONSUMER[a.code] ?? `Media 0x${a.code.toString(16)}`;
    case "function":
      return FUNCTIONS[a.id] ?? `Function 0x${a.id.toString(16)}`;
    default:
      return a.raw[0] >> 4 < 2 ? "Macro (not editable here)" : "Other";
  }
};
const editable = (a: ButtonAction) => a.type !== "other";

export type Profile = {
  sector: number;
  enabled: boolean;
  /** False when the stored checksum does not match: BROKE will not edit it. */
  valid: boolean;
  writable: boolean;
  name: string;
  rateMs: number;
  defaultIndex: number;
  shiftIndex: number;
  dpis: number[];
  color: [number, number, number];
  angleSnap: number;
  buttons: ButtonAction[];
};
export type LogiProfiles = {
  mode: "onboard" | "host";
  active: number | null;
  size: number;
  sectors: number;
  buttonCount: number;
  profiles: Profile[];
};
export type ProfilePatch = {
  dpis?: number[];
  defaultIndex?: number;
  shiftIndex?: number;
  rateMs?: number;
  buttons?: { index: number; action: ButtonAction }[];
  /** Written to both lighting entries. */
  effect?: number[];
};
export type ProfileChange =
  | { kind: "profile"; sector: number; patch: ProfilePatch }
  | { kind: "activeProfile"; sector: number }
  /** Lighting of the active profile: 11 bytes from `storedLedEffect`. */
  | { kind: "lighting"; effect: number[] };
export type ProfileLimits = { dpis: number[]; ratesMs: number[] };

const DPI_AT = 3;
const BUTTON_AT = 32;
const NAME_AT = 160;
/**
 * The first two of the four lighting effects, 11 bytes each. The other two
 * belong to other models (libratbag `alt_leds`) and are left alone.
 */
const LED_AT = [208, 219];
const LED_SIZE = 11;

async function info(s: LogiSession, f: number) {
  const r = await s.call(f, 0);
  if (r[0] !== 1 || r[1] > 5) return null;
  return {
    count: r[3],
    buttons: r[5],
    sectors: r[6],
    size: (r[7] << 8) | r[8],
  };
}
async function readSector(
  s: LogiSession,
  f: number,
  sector: number,
  size: number,
) {
  const out: number[] = [];
  let o = 0;
  for (; o < size - 15; o += 16)
    out.push(
      ...(await s.call(f, 5, [sector >> 8, sector & 0xff, o >> 8, o & 0xff])),
    );
  const last = await s.call(f, 5, [
    sector >> 8,
    sector & 0xff,
    (size - 16) >> 8,
    (size - 16) & 0xff,
  ]);
  out.push(...last.slice(16 + o - size, 16));
  return Uint8Array.from(out.slice(0, size));
}
async function headers(s: LogiSession, f: number) {
  const list: { sector: number; enabled: boolean }[] = [];
  let base = 0;
  const first = await s.call(f, 5, [0, 0, 0, 0]);
  const head = first.slice(0, 4);
  if (head.every((v) => v === 0) || head.every((v) => v === 0xff)) base = 1; // the list is in ROM
  for (let i = 0; i < 16; i++) {
    const c = await s.call(f, 5, [base, 0, 0, i * 4]);
    if (c[0] === 0xff && c[1] === 0xff) break;
    list.push({ sector: (c[0] << 8) | c[1], enabled: c[2] !== 0 });
  }
  return list;
}
function parse(
  sector: number,
  enabled: boolean,
  bytes: Uint8Array,
  buttonCount: number,
  sectors: number,
): Profile {
  const valid =
    crc16(bytes, bytes.length - 2) ===
    ((bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1]);
  let name = "";
  for (let i = NAME_AT; i + 1 < NAME_AT + 48; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    if (c === 0 || c === 0xffff) break;
    name += String.fromCharCode(c);
  }
  return {
    sector,
    enabled,
    valid,
    writable: sector > 0 && sector < sectors && sector < SECTOR_RO,
    name,
    rateMs: bytes[0],
    defaultIndex: bytes[1],
    shiftIndex: bytes[2],
    dpis: [0, 1, 2, 3, 4].map(
      (i) => bytes[DPI_AT + i * 2] | (bytes[DPI_AT + i * 2 + 1] << 8),
    ),
    color: [bytes[13], bytes[14], bytes[15]],
    angleSnap: bytes[17],
    buttons: Array.from({ length: buttonCount }, (_, i) =>
      decodeButton(bytes.slice(BUTTON_AT + i * 4, BUTTON_AT + i * 4 + 4)),
    ),
  };
}
async function snapshot(s: LogiSession): Promise<LogiProfiles | null> {
  const f = await s.feature(F.ONBOARD);
  if (!f) return null;
  const i = await info(s, f);
  if (!i) return null;
  const mode = (await s.call(f, 2))[0] === 1 ? "onboard" : "host";
  const act = await s.call(f, 4);
  const profiles: Profile[] = [];
  for (const h of await headers(s, f))
    profiles.push(
      parse(
        h.sector,
        h.enabled,
        await readSector(s, f, h.sector, i.size),
        i.buttons,
        i.sectors,
      ),
    );
  return {
    mode,
    active: mode === "onboard" ? (act[0] << 8) | act[1] : null,
    size: i.size,
    sectors: i.sectors,
    buttonCount: i.buttons,
    profiles,
  };
}
export const readProfiles = (device: LogiHid) => withLogi(device, snapshot);

function patched(bytes: Uint8Array, patch: ProfilePatch) {
  const next = Uint8Array.from(bytes);
  patch.dpis?.forEach((v, i) => {
    next[DPI_AT + i * 2] = v & 0xff;
    next[DPI_AT + i * 2 + 1] = v >> 8;
  });
  if (patch.defaultIndex !== undefined) next[1] = patch.defaultIndex;
  if (patch.shiftIndex !== undefined) next[2] = patch.shiftIndex;
  if (patch.rateMs !== undefined) next[0] = patch.rateMs;
  for (const b of patch.buttons ?? [])
    next.set(encodeButton(b.action), BUTTON_AT + b.index * 4);
  if (patch.effect) for (const at of LED_AT) next.set(patch.effect, at);
  const crc = crc16(next, next.length - 2);
  next[next.length - 2] = crc >> 8;
  next[next.length - 1] = crc & 0xff;
  return next;
}
async function writeSector(
  s: LogiSession,
  f: number,
  sector: number,
  bytes: Uint8Array,
) {
  await s.call(f, 6, [
    sector >> 8,
    sector & 0xff,
    0,
    0,
    bytes.length >> 8,
    bytes.length & 0xff,
  ]);
  for (let o = 0; o < bytes.length; o += 16)
    await s.call(f, 7, Array.from(bytes.slice(o, o + 16)));
  await s.call(f, 8);
}
const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Change the active profile, or edit one profile with a verified rewrite. */
export function applyProfile(
  device: LogiHid,
  change: ProfileChange,
  limits: ProfileLimits,
) {
  return withLogi(device, async (s) => {
    const f = await s.feature(F.ONBOARD);
    if (!f) throw new Error("No onboard profiles on this device.");
    const i = await info(s, f);
    if (!i) throw new Error("This mouse's profile memory is not supported.");
    const list = await headers(s, f);
    let sector: number;
    if (change.kind === "lighting") {
      if (!storesLighting(s.productId) || change.effect.length !== LED_SIZE)
        throw new Error("BROKE cannot store lighting in this device.");
      const act = await s.call(f, 4);
      sector = (act[0] << 8) | act[1];
    } else sector = change.sector;
    const entry = list.find((h) => h.sector === sector);
    if (!entry)
      throw new Error(
        change.kind === "lighting"
          ? "The mouse is not using a profile from its memory. Switch Onboard memory on first."
          : "That profile does not exist.",
      );
    if (change.kind === "activeProfile") {
      if (!entry.enabled) throw new Error("That profile is switched off.");
      await s.call(f, 1, [1]);
      await s.call(f, 3, [sector >> 8, sector & 0xff]);
      const now = await snapshot(s);
      if (now?.active !== sector || now.mode !== "onboard")
        throw new Error(
          "The mouse did not confirm the profile switch. Read it again before retrying.",
        );
      return now;
    }
    if (sector <= 0 || sector >= i.sectors || sector >= SECTOR_RO)
      throw new Error("That profile is stored in read-only memory.");
    const original = await readSector(s, f, sector, i.size);
    const current = parse(
      sector,
      entry.enabled,
      original,
      i.buttons,
      i.sectors,
    );
    if (!current.valid)
      throw new Error(
        "This profile's checksum is wrong, so BROKE will not rewrite it.",
      );
    const patch: ProfilePatch =
      change.kind === "lighting" ? { effect: change.effect } : change.patch;
    if (patch.dpis) {
      if (patch.dpis.length !== 5)
        throw new Error("Five DPI stages are needed.");
      for (const v of patch.dpis)
        if (!limits.dpis.includes(v))
          throw new Error("A DPI value is not offered by the mouse.");
    }
    for (const idx of [patch.defaultIndex, patch.shiftIndex])
      if (idx !== undefined && (!Number.isInteger(idx) || idx < 0 || idx > 4))
        throw new Error("DPI stage numbers are 1 to 5.");
    if (patch.rateMs !== undefined && !limits.ratesMs.includes(patch.rateMs))
      throw new Error("That report rate is not offered for profiles.");
    for (const b of patch.buttons ?? []) {
      if (!Number.isInteger(b.index) || b.index < 0 || b.index >= i.buttons)
        throw new Error("That button does not exist.");
      if (!editable(current.buttons[b.index]) || !editable(b.action))
        throw new Error(
          "This button holds a macro or a setting BROKE cannot edit.",
        );
    }
    const next = patched(original, patch);
    if (same(next, original)) {
      if (change.kind === "lighting") return snapshot(s); // already stored
      throw new Error("Nothing would change.");
    }
    await writeSector(s, f, sector, next);
    const stored = await readSector(s, f, sector, i.size);
    if (!same(stored, next)) {
      // Put the earlier profile back before reporting the failure.
      let restored = false;
      try {
        await writeSector(s, f, sector, original);
        restored = same(await readSector(s, f, sector, i.size), original);
      } catch {
        restored = false;
      }
      throw new Error(
        restored
          ? "The mouse did not store the profile; the earlier profile was restored."
          : "The mouse did not store the profile and the earlier one could not be restored. Open Logitech G HUB to repair it.",
      );
    }
    return snapshot(s);
  });
}
