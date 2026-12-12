import type { LogiSession } from "./logitech";

/**
 * Logitech keyboard lighting and key blocking over HID++ 2.0.
 *
 * Sources, read 2026-12-12: Solaar (settings_templates.py `LEDControl`,
 * `LEDZoneSetting`, `BrightnessControl`, `DisableKeyboardKeys`; hidpp20.py
 * `LEDEffects`, `LEDEffectsInfo`, `LEDZoneInfo`, `LEDEffectInfo`,
 * `LEDEffectSetting`; special_keys.py `DISABLE`) and g810-led
 * (Keyboard.cpp, wave layout on the G512 family). Implemented from them, not
 * copied. Not checked on a physical Logitech keyboard by BROKE.
 *
 *   0x8070 colour LED effects
 *     fn0 getInfo → [zones, ?, ?, caps hi, caps lo]   (caps bit 0: readable)
 *     fn1 [zone, 0xFF, 0] → [zone, location hi, lo, effect count]
 *     fn2 [zone, i, 0]    → [zone, i, id hi, id lo, caps hi, lo, period hi, lo]
 *     fn3 [zone, effect index, 10 parameter bytes]   set effect
 *     fn14 [zone]         → [effect index, parameters…]  current effect
 *     fn7 → [1 = host control]   fn8 [0|1]   host / device control
 *   0x8040 brightness
 *     fn0 → [max hi, lo, steps, caps, min hi, lo] (caps bit 2: has on/off)
 *     fn1 → [value hi, lo]   fn2 [hi, lo]   fn3 → [on]   fn4 [on]
 *   0x4521 key blocking
 *     fn0 → [mask of blockable keys]   fn1 → [mask blocked]   fn2 [mask]
 */
export const LF = { LED: 0x8070, BRIGHTNESS: 0x8040, DISABLE: 0x4521 } as const;

export type FieldKey =
  "color" | "period" | "speed" | "intensity" | "saturation" | "direction";
type Field = { key: FieldKey; at: number; size: number };
type Spec = {
  name: string;
  fields: Field[];
  defaults: Partial<Record<FieldKey, number>>;
};
/** Effect ids Solaar documents, with their parameter layouts (byte offset in the 10 parameter bytes). */
const EFFECTS: Record<number, Spec> = {
  0x00: { name: "Off", fields: [], defaults: {} },
  0x01: {
    name: "Static",
    fields: [{ key: "color", at: 0, size: 3 }],
    defaults: { color: 0xffffff },
  },
  0x02: {
    name: "Pulse",
    fields: [
      { key: "color", at: 0, size: 3 },
      { key: "speed", at: 3, size: 1 },
    ],
    defaults: { color: 0xffffff, speed: 128 },
  },
  0x03: {
    name: "Cycle",
    fields: [
      { key: "period", at: 5, size: 2 },
      { key: "intensity", at: 7, size: 1 },
    ],
    defaults: { period: 5000, intensity: 100 },
  },
  // Waves on the G512 family: g810-led writes direction at 7 and the period
  // split (low byte at 6, high at 9); handled in encode/decode below.
  0x04: {
    name: "Wave",
    fields: [
      { key: "period", at: 6, size: 2 },
      { key: "direction", at: 7, size: 1 },
    ],
    defaults: { period: 5000, direction: 1 },
  },
  0x0a: {
    name: "Breathe",
    fields: [
      { key: "color", at: 0, size: 3 },
      { key: "period", at: 3, size: 2 },
      { key: "intensity", at: 6, size: 1 },
    ],
    defaults: { color: 0xffffff, period: 5000, intensity: 100 },
  },
  0x0b: {
    name: "Ripple",
    fields: [
      { key: "color", at: 0, size: 3 },
      { key: "period", at: 4, size: 2 },
    ],
    defaults: { color: 0xffffff, period: 20 },
  },
  0x15: {
    name: "Cycle",
    fields: [
      { key: "saturation", at: 1, size: 1 },
      { key: "period", at: 6, size: 2 },
      { key: "intensity", at: 8, size: 1 },
    ],
    defaults: { saturation: 255, period: 5000, intensity: 100 },
  },
  0x16: {
    name: "Wave",
    fields: [
      { key: "saturation", at: 1, size: 1 },
      { key: "period", at: 6, size: 2 },
      { key: "intensity", at: 8, size: 1 },
      { key: "direction", at: 9, size: 1 },
    ],
    defaults: { saturation: 255, period: 5000, intensity: 100, direction: 1 },
  },
  0x17: {
    name: "Ripple",
    fields: [
      { key: "color", at: 0, size: 3 },
      { key: "saturation", at: 3, size: 1 },
      { key: "period", at: 6, size: 2 },
    ],
    defaults: { color: 0xffffff, saturation: 255, period: 20 },
  },
};
export const effectName = (id: number) =>
  EFFECTS[id]?.name ?? `Effect 0x${id.toString(16)}`;
export const effectFields = (id: number): FieldKey[] =>
  (EFFECTS[id]?.fields ?? []).map((f) => f.key);
export const effectDefaults = (id: number) => ({
  ...(EFFECTS[id]?.defaults ?? {}),
});
/** Slider ranges. */
export const FIELD_RANGE: Record<FieldKey, [number, number]> = {
  color: [0, 0xffffff],
  period: [1000, 20000],
  speed: [0, 255],
  intensity: [0, 100],
  saturation: [0, 255],
  direction: [0, 8],
};
export const periodRange = (id: number): [number, number] =>
  id === 0x0b || id === 0x17 ? [2, 200] : FIELD_RANGE.period;
/** Direction names: g810-led's three wave shapes, Solaar's nine for 0x16. */
export const directionNames = (id: number): Record<number, string> =>
  id === 0x04
    ? { 1: "Horizontal", 2: "Vertical", 3: "From the centre" }
    : {
        0: "Cycle",
        1: "Right",
        2: "Down",
        3: "Centre out",
        4: "In",
        5: "Out",
        6: "Left",
        7: "Up",
        8: "Centre in",
      };

export type LedEffectInfo = { index: number; id: number; name: string };
export type LedZone = {
  index: number;
  location: number;
  effects: LedEffectInfo[];
  current: { id: number; values: Partial<Record<FieldKey, number>> } | null;
};
export type LogiLighting = {
  host: boolean;
  readable: boolean;
  zones: LedZone[];
};
export type LogiBrightness = {
  value: number;
  min: number;
  max: number;
  onOff: boolean;
};
export type LogiKeyBlock = {
  /** Bit masks of the keys this keyboard can block. */
  options: number[];
  mask: number;
};
export const BLOCKABLE: Record<number, string> = {
  0x01: "Caps Lock",
  0x02: "Num Lock",
  0x04: "Scroll Lock",
  0x08: "Insert",
  0x10: "Windows key",
};

const be = (b: ArrayLike<number>, at: number, size: number) => {
  let v = 0;
  for (let i = 0; i < size; i++) v = v * 256 + (b[at + i] ?? 0);
  return v;
};
function decode(id: number, reply: Uint8Array) {
  const spec = EFFECTS[id];
  const values: Partial<Record<FieldKey, number>> = {};
  if (!spec) return values;
  const p = reply.slice(1, 11);
  if (id === 0x04) {
    values.period = p[6] | (p[9] << 8);
    values.direction = p[7];
    return values;
  }
  for (const f of spec.fields) values[f.key] = be(p, f.at, f.size);
  return values;
}
function encode(id: number, values: Partial<Record<FieldKey, number>>) {
  const spec = EFFECTS[id];
  const out = new Array<number>(10).fill(0);
  const merged = { ...spec.defaults, ...values };
  if (id === 0x04) {
    const period = merged.period ?? 5000;
    out[6] = period & 0xff;
    out[7] = merged.direction ?? 1;
    out[8] = 0x64;
    out[9] = (period >> 8) & 0xff;
    return out;
  }
  for (const f of spec.fields) {
    const v = merged[f.key] ?? 0;
    for (let i = 0; i < f.size; i++)
      out[f.at + i] = Math.floor(v / 256 ** (f.size - 1 - i)) & 0xff;
  }
  return out;
}

export async function readLighting(
  s: LogiSession,
): Promise<LogiLighting | null> {
  const f = await s.feature(LF.LED);
  if (!f) return null;
  const info = await s.call(f, 0);
  const count = info[0];
  const readable = !!(((info[3] << 8) | info[4]) & 1);
  const zones: LedZone[] = [];
  for (let z = 0; z < count; z++) {
    const zi = await s.call(f, 1, [z, 0xff, 0]);
    const location = (zi[1] << 8) | zi[2];
    const effects: LedEffectInfo[] = [];
    for (let e = 0; e < zi[3]; e++) {
      const ei = await s.call(f, 2, [z, e, 0]);
      const id = (ei[2] << 8) | ei[3];
      effects.push({ index: ei[1], id, name: effectName(id) });
    }
    let current: LedZone["current"] = null;
    if (readable) {
      const r = await s.call(f, 14, [z]);
      const hit = effects.find((x) => x.index === r[0]);
      if (!hit)
        throw new Error(
          "The keyboard reported a lighting effect BROKE cannot identify.",
        );
      current = { id: hit.id, values: decode(hit.id, r) };
    }
    zones.push({ index: z, location, effects, current });
  }
  return { host: (await s.call(f, 7))[0] === 1, readable, zones };
}
export async function writeLedHost(s: LogiSession, on: boolean) {
  await s.call(await s.feature(LF.LED), 8, [on ? 1 : 0]);
}
export async function writeLedEffect(
  s: LogiSession,
  lighting: LogiLighting,
  zone: number,
  id: number,
  values: Partial<Record<FieldKey, number>>,
) {
  const z = lighting.zones.find((x) => x.index === zone);
  const e = z?.effects.find((x) => x.id === id);
  if (!z || !e) throw new Error("This effect is not offered for that zone.");
  if (!EFFECTS[id])
    throw new Error("BROKE does not know the parameters of this effect.");
  for (const f of EFFECTS[id].fields) {
    const v = values[f.key];
    if (v === undefined) continue;
    const [lo, hi] = f.key === "period" ? periodRange(id) : FIELD_RANGE[f.key];
    if (!Number.isInteger(v) || v < lo || v > hi)
      throw new Error(`${f.key} must be ${lo} to ${hi}.`);
  }
  await s.call(await s.feature(LF.LED), 3, [
    zone,
    e.index,
    ...encode(id, values),
  ]);
}

export async function readBrightness(
  s: LogiSession,
): Promise<LogiBrightness | null> {
  const f = await s.feature(LF.BRIGHTNESS);
  if (!f) return null;
  const info = await s.call(f, 0);
  const max = (info[0] << 8) | info[1];
  const min = (info[4] << 8) | info[5];
  const onOff = !!(info[3] & 0x04);
  if (onOff && !((await s.call(f, 3))[0] & 1))
    return { value: 0, min, max, onOff };
  const r = await s.call(f, 1);
  const value = (r[0] << 8) | r[1];
  if (value > max)
    throw new Error("The keyboard reported a brightness above its maximum.");
  return { value, min, max, onOff };
}
export async function writeBrightness(
  s: LogiSession,
  current: LogiBrightness,
  value: number,
) {
  const f = await s.feature(LF.BRIGHTNESS);
  const off = current.onOff && value < current.min;
  if (!Number.isInteger(value) || value < 0 || value > current.max)
    throw new Error(`Brightness is 0 to ${current.max}.`);
  if (!current.onOff && value < current.min)
    throw new Error(`Brightness is ${current.min} to ${current.max}.`);
  if (current.onOff) await s.call(f, 4, [off ? 0 : 1]);
  if (!off) await s.call(f, 2, [value >> 8, value & 0xff]);
}

export async function readKeyBlock(
  s: LogiSession,
): Promise<LogiKeyBlock | null> {
  const f = await s.feature(LF.DISABLE);
  if (!f) return null;
  const mask = (await s.call(f, 0))[0];
  const options = [0, 1, 2, 3, 4, 5, 6, 7]
    .map((i) => 1 << i)
    .filter((bit) => mask & bit);
  if (!options.length) return null;
  const blocked = (await s.call(f, 1))[0];
  return { options, mask: blocked & mask };
}
export async function writeKeyBlock(
  s: LogiSession,
  current: LogiKeyBlock,
  mask: number,
) {
  if (mask & ~current.options.reduce((a, b) => a | b, 0))
    throw new Error("This keyboard cannot block one of those keys.");
  await s.call(await s.feature(LF.DISABLE), 2, [mask]);
}
