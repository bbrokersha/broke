import {
  AULA_HERO84_KEYS,
  replyHead,
  withHero84,
  type AulaHero84Hid,
  type AulaHero84Request,
} from "./aulaHero84";

/**
 * HERO84 HE key remapping and on-board macros, over the transport in
 * aulaHero84.ts.
 *
 * Sources, read 2026-12-08 as text:
 * - AULA's HERO web driver hero.aulastar.com, app-CPb3bToC.js (sha256
 *   095af1923cf4406a…): _fetch_keys (83), _sync_keys (03), _sync_macro and
 *   _transfer_macro_to_raw_data (05), the action catalog of its button page,
 *   the AULA_2829 default layout and the macro event catalog.
 * - AULA's hub driver hub.aulacn.com, BVL45sde.js: getMacroHeaderLength,
 *   getMacroHeaders and getMacros, the macro read (85).
 * - shizunavn/OpenAula (Apache-2.0, 87446a8): MACRO_KEYBIND_CMD03_RE.md and
 *   remap.ts (layer in byte 1 of the 83 / 03 answers too).
 * Code here is BROKE's own; BROKE has not been run on a HERO84.
 *
 * Remap: 83 with the layer in byte 1 and nine key ids (u16 big-endian) reads
 * nine 6-byte records [id u16, action u32 big-endian]; 03 writes them. Layers
 * 0–2 are "Standard", "Fn" and "Fn1" in AULA's driver.
 * A macro on a key is the action 03 TT CC II: TT the playback mode, CC the
 * count, II the macro's place in the library.
 * Macros: 05 writes the whole library in 56-byte packets (total, index in
 * bytes 3 and 4). The library is N rows [offset u16le, length u16le], then
 * each macro [name length, name, events of 4 bytes]. An event is
 * [code | delay bits 16–19, delay bits 8–15, delay bits 0–7, value].
 * AULA's HERO driver cannot read macros back; the hub driver reads them with
 * 85: two bytes give the row size (FF FF: none), then the rows, then the
 * library. BROKE offers macros only when the keyboard answers that read, and
 * keeps the library within five packets, where both drivers fill byte 2 the
 * same way.
 */

export const AULA_HERO84_LAYERS = ["Standard", "Fn", "Fn1"];

type Item = [name: string, action: number];
/** Actions of AULA's button page, by group. Mouse DPI keys are left out. */
export const AULA_HERO84_ACTIONS: { group: string; items: Item[] }[] = [
  {
    group: "Keys",
    items: [
      ["Fn", 0x0d000000],
      ["Fn1", 0x0d010000],
      ["Esc", 0x29],
      ["F1", 0x3a],
      ["F2", 0x3b],
      ["F3", 0x3c],
      ["F4", 0x3d],
      ["F5", 0x3e],
      ["F6", 0x3f],
      ["F7", 0x40],
      ["F8", 0x41],
      ["F9", 0x42],
      ["F10", 0x43],
      ["F11", 0x44],
      ["F12", 0x45],
      ["`~", 0x35],
      ["1", 0x1e],
      ["2", 0x1f],
      ["3", 0x20],
      ["4", 0x21],
      ["5", 0x22],
      ["6", 0x23],
      ["7", 0x24],
      ["8", 0x25],
      ["9", 0x26],
      ["0", 0x27],
      ["-_", 0x2d],
      ["=+", 0x2e],
      ["Backspace", 0x2a],
      ["Tab", 0x2b],
      ["A", 0x04],
      ["B", 0x05],
      ["C", 0x06],
      ["D", 0x07],
      ["E", 0x08],
      ["F", 0x09],
      ["G", 0x0a],
      ["H", 0x0b],
      ["I", 0x0c],
      ["J", 0x0d],
      ["K", 0x0e],
      ["L", 0x0f],
      ["M", 0x10],
      ["N", 0x11],
      ["O", 0x12],
      ["P", 0x13],
      ["Q", 0x14],
      ["R", 0x15],
      ["S", 0x16],
      ["T", 0x17],
      ["U", 0x18],
      ["V", 0x19],
      ["W", 0x1a],
      ["X", 0x1b],
      ["Y", 0x1c],
      ["Z", 0x1d],
      ["[{", 0x2f],
      ["]}", 0x30],
      ["\\|", 0x31],
      [";:", 0x33],
      ["'\"", 0x34],
      [",<", 0x36],
      [".>", 0x37],
      ["/?", 0x38],
      ["Caps", 0x39],
      ["Enter", 0x28],
      ["Space", 0x2c],
      ["Left Shift", 0x00020000],
      ["Right Shift", 0x00200000],
      ["Left Ctrl", 0x00010000],
      ["Right Ctrl", 0x00100000],
      ["Left Alt", 0x00040000],
      ["Right Alt", 0x00400000],
      ["Left Win", 0x00080000],
      ["Right Win", 0x00800000],
      ["App", 0x65],
      ["PrtSc", 0x46],
      ["Scroll Lock", 0x47],
      ["Pause", 0x48],
      ["Insert", 0x49],
      ["Home", 0x4a],
      ["PgUp", 0x4b],
      ["Delete", 0x4c],
      ["End", 0x4d],
      ["PgDn", 0x4e],
      ["Up", 0x52],
      ["Down", 0x51],
      ["Left", 0x50],
      ["Right", 0x4f],
      ["Num Lock", 0x53],
      ["Num /", 0x54],
      ["Num *", 0x55],
      ["Num -", 0x56],
      ["Num +", 0x57],
      ["Num Enter", 0x58],
      ["Num 1", 0x59],
      ["Num 2", 0x5a],
      ["Num 3", 0x5b],
      ["Num 4", 0x5c],
      ["Num 5", 0x5d],
      ["Num 6", 0x5e],
      ["Num 7", 0x5f],
      ["Num 8", 0x60],
      ["Num 9", 0x61],
      ["Num 0", 0x62],
      ["Num Del", 0x63],
    ],
  },
  {
    group: "Mouse",
    items: [
      ["None", 0],
      ["Left button", 0x01010100],
      ["Right button", 0x01020100],
      ["Middle button", 0x01030100],
      ["Back", 0x01040100],
      ["Forward", 0x01050100],
    ],
  },
  {
    group: "Edit",
    items: [
      ["Ctrl + .", 0x00013700],
      ["Ctrl + ;", 0x00013300],
      ["Ctrl + 0", 0x00012700],
      ["Ctrl + O", 0x00011200],
      ["Ctrl + A", 0x00010400],
      ["Ctrl + C", 0x00010600],
      ["Ctrl + F", 0x00010900],
      ["Ctrl + N", 0x00011100],
      ["Ctrl + S", 0x00011600],
      ["Ctrl + T", 0x00011700],
      ["Ctrl + V", 0x00011900],
      ["Ctrl + W", 0x00011a00],
      ["Ctrl + X", 0x00011b00],
      ["Ctrl + Y", 0x00011c00],
      ["Ctrl + Z", 0x00011d00],
    ],
  },
  {
    group: "Navigation",
    items: [
      ["Alt + Left", 0x00045000],
      ["Alt + Right", 0x00044f00],
    ],
  },
  {
    group: "Windows",
    items: [
      ["Win + Tab", 0x00082b00],
      ["Win + D", 0x00080700],
      ["Win + Ctrl + Enter", 0x00095800],
      ["Win + T", 0x00081700],
      ["Win + A", 0x00080400],
      ["Win + E", 0x00080800],
      ["Win + I", 0x00080c00],
      ["Win + L", 0x00080f00],
      ["Win + K", 0x00080e00],
      ["Win + B", 0x00080500],
      ["Win + G", 0x00080a00],
      ["Win + R", 0x00081500],
      ["Win + S", 0x00081600],
      ["Win + U", 0x00081800],
      ["Win + X", 0x00081b00],
      ["Win + P", 0x00080013],
      ["Win + .", 0x00083700],
      ["Win + =", 0x00082e00],
    ],
  },
  {
    group: "Shortcuts",
    items: [
      ["Ctrl + Shift + Esc", 0x00032900],
      ["Ctrl + Esc", 0x00010029],
      ["Alt + Tab", 0x00042b00],
      ["Alt + F4", 0x00043d00],
      ["Alt + Esc", 0x00042900],
    ],
  },
  {
    group: "Media",
    items: [
      ["Play / pause", 0x020000cd],
      ["Stop", 0x020000b7],
      ["Previous track", 0x020000b6],
      ["Next track", 0x020000b5],
      ["Mute", 0x020000e2],
      ["Volume up", 0x020000e9],
      ["Volume down", 0x020000ea],
      ["Media player", 0x02000183],
    ],
  },
  {
    group: "System",
    items: [
      ["Windows mode", 0x0700000e],
      ["Mac mode", 0x0700000f],
      ["Browser", 0x02000223],
      ["Calculator", 0x02000192],
      ["Mail", 0x0200018a],
      ["My computer", 0x02000194],
      ["Favourites", 0x0200022a],
      ["Task manager", 0x00054c00],
      ["Screen brighter", 0x0200006f],
      ["Screen dimmer", 0x02000070],
      ["Zoom in", 0x00012e00],
      ["Zoom out", 0x00012d00],
    ],
  },
];

/** Default action of every key, AULA_2829 in AULA's driver (all layers). */
export const AULA_HERO84_FACTORY: Record<number, number> = {
  1: 0x29,
  2: 0x3a,
  3: 0x3b,
  4: 0x3c,
  5: 0x3d,
  6: 0x3e,
  7: 0x3f,
  8: 0x40,
  9: 0x41,
  10: 0x42,
  11: 0x43,
  12: 0x44,
  13: 0x45,
  14: 0x35,
  15: 0x1e,
  16: 0x1f,
  17: 0x20,
  18: 0x21,
  19: 0x22,
  20: 0x23,
  21: 0x24,
  22: 0x25,
  23: 0x26,
  24: 0x27,
  25: 0x2d,
  26: 0x2e,
  27: 0x2a,
  28: 0x2b,
  29: 0x14,
  30: 0x1a,
  31: 0x08,
  32: 0x15,
  33: 0x17,
  34: 0x1c,
  35: 0x18,
  36: 0x0c,
  37: 0x12,
  38: 0x13,
  39: 0x2f,
  40: 0x30,
  41: 0x31,
  42: 0x39,
  43: 0x04,
  44: 0x16,
  45: 0x07,
  46: 0x09,
  47: 0x0a,
  48: 0x0b,
  49: 0x0d,
  50: 0x0e,
  51: 0x0f,
  52: 0x33,
  53: 0x34,
  54: 0x28,
  55: 0x00020000,
  56: 0x1d,
  57: 0x1b,
  58: 0x06,
  59: 0x19,
  60: 0x05,
  61: 0x11,
  62: 0x10,
  63: 0x36,
  64: 0x37,
  65: 0x38,
  66: 0x00200000,
  67: 0x00010000,
  68: 0x00080000,
  69: 0x00040000,
  70: 0x2c,
  71: 0x00400000,
  72: 0x0d000000,
  73: 0x00100000,
  74: 0x52,
  75: 0x51,
  76: 0x50,
  77: 0x4f,
  95: 0x46,
  98: 0x49,
  99: 0x4c,
  100: 0x4a,
  101: 0x4d,
  102: 0x4b,
  103: 0x4e,
};

/** Macro playback, AULA's ids. Only "Run N times" takes a count. */
export const AULA_HERO84_MACRO_MODES = [
  { id: 1, name: "Run N times" },
  { id: 4, name: "While held" },
  { id: 2, name: "Until another key" },
];
/** Event kinds: the code AULA writes for "down"; "up" adds 0x80. */
export const MACRO_KEY = 0x00;
export const MACRO_MODIFIER = 0x10;
export const MACRO_MOUSE = 0x20;
type StepItem = [name: string, kind: number, value: number];
/** Keys and buttons a macro step can press, AULA's macro event catalog. */
export const AULA_HERO84_MACRO_KEYS: StepItem[] = [
  ...AULA_HERO84_ACTIONS[0].items
    .filter(([, v]) => v > 0 && v < 0x100)
    .map(([n, v]): StepItem => [n, MACRO_KEY, v]),
  ...(
    [
      ["Left Ctrl", 224],
      ["Left Shift", 225],
      ["Left Alt", 226],
      ["Left Win", 227],
      ["Right Ctrl", 228],
      ["Right Shift", 229],
      ["Right Alt", 230],
      ["Right Win", 231],
    ] as const
  ).map(([n, v]): StepItem => [n, MACRO_MODIFIER, v]),
  ...(
    [
      ["Mouse left", 1],
      ["Mouse right", 2],
      ["Mouse middle", 4],
      ["Mouse back", 8],
      ["Mouse forward", 16],
    ] as const
  ).map(([n, v]): StepItem => [n, MACRO_MOUSE, v]),
].filter(([, kind, v]) => kind !== MACRO_KEY || (v !== 0x53 && v !== 0x65));
export const AULA_HERO84_MACRO_LIMITS = {
  macros: 14,
  name: 16,
  bytes: 5 * 56,
  delay: 60000,
  count: 255,
};

export type AulaHero84MacroStep = {
  kind: number;
  value: number;
  down: boolean;
  /** ms after this step. */
  delay: number;
};
export type AulaHero84Macro = { name: string; steps: AulaHero84MacroStep[] };
export type AulaHero84Keymap = {
  /** Action of every key, per layer. */
  layers: Record<number, number>[];
  /** null when macros are not offered; macroNote says why. */
  macros: AulaHero84Macro[] | null;
  macroNote: string | null;
  /** Advanced function per key, per layer; null when 92 is not answered. */
  advanced: Record<number, AulaHero84Advanced>[] | null;
};
export type AulaHero84Remap = { layer: number; keys: Record<number, number> };

export const macroAction = (index: number, mode: number, count: number) =>
  ((3 << 24) | (mode << 16) | (count << 8) | index) >>> 0;
export const readMacroAction = (action: number) =>
  action >>> 24 === 3
    ? {
        index: action & 0xff,
        mode: (action >> 16) & 0xff,
        count: (action >> 8) & 0xff,
      }
    : null;

const NAMES = new Map<number, string>();
for (const { items } of AULA_HERO84_ACTIONS)
  for (const [n, v] of items) if (!NAMES.has(v)) NAMES.set(v, n);
export const actionName = (
  action: number,
  macros?: AulaHero84Macro[] | null,
) => {
  const m = readMacroAction(action);
  if (m) {
    const name = macros?.[m.index]?.name ?? `Macro ${m.index + 1}`;
    return `${name} (macro)`;
  }
  return (
    NAMES.get(action) ?? `Vendor action ${action.toString(16).padStart(8, "0")}`
  );
};
export const stepName = (s: AulaHero84MacroStep) =>
  AULA_HERO84_MACRO_KEYS.find(
    ([, k, v]) => k === s.kind && v === s.value,
  )?.[0] ?? "?";

const be = (v: number) => [v >> 8, v & 0xff];
const chunks = <V>(list: V[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );
const zeros = (n: number) => new Array<number>(n).fill(0);
const PART = 56;
const NOT_HELD =
  "The keyboard did not confirm the change. Read it again before retrying.";

async function readLayer(request: AulaHero84Request, layer: number) {
  const map: Record<number, number> = {};
  for (const keys of chunks(AULA_HERO84_KEYS, 9)) {
    const data = await request(0x83, layer, keys.flatMap(be));
    keys.forEach((key, i) => {
      const r = data.subarray(i * 6, i * 6 + 6);
      if (((r[0] << 8) | r[1]) !== key)
        throw new Error(
          "The keyboard answered for another key. Nothing was changed.",
        );
      map[key] = ((r[2] << 24) | (r[3] << 16) | (r[4] << 8) | r[5]) >>> 0;
    });
  }
  return map;
}
async function readLayers(request: AulaHero84Request) {
  const layers: Record<number, number>[] = [];
  for (let l = 0; l < AULA_HERO84_LAYERS.length; l++)
    layers.push(await readLayer(request, l));
  return layers;
}

const encodeStep = (s: AulaHero84MacroStep) => [
  ((s.kind | (s.down ? 0 : 0x80)) & 0xf0) | ((s.delay >> 16) & 0x0f),
  (s.delay >> 8) & 0xff,
  s.delay & 0xff,
  s.value,
];
const ascii = (name: string) => Array.from(name, (c) => c.charCodeAt(0));
export function encodeMacros(list: AulaHero84Macro[]): number[] {
  const head = list.length * 4;
  const rows: number[] = [];
  const body: number[] = [];
  for (const m of list) {
    const entry = [
      m.name.length,
      ...ascii(m.name),
      ...m.steps.flatMap(encodeStep),
    ];
    const at = head + body.length;
    rows.push(at & 0xff, at >> 8, entry.length & 0xff, entry.length >> 8);
    body.push(...entry);
  }
  return [...rows, ...body];
}

const UNREADABLE =
  "The keyboard holds macros BROKE cannot read. Edit them in AULA's driver.";
/** Library as read with 85, or a note on why macros are not offered. */
async function readMacros(
  request: AulaHero84Request,
): Promise<{ macros: AulaHero84Macro[] | null; macroNote: string | null }> {
  const first = await request(0x85, 0, [0, 0]).catch(() => null);
  if (!first)
    return {
      macros: null,
      macroNote:
        "The keyboard did not answer the macro read, so BROKE does not write macros. Macros stay in AULA's driver.",
    };
  if (first[0] === 0xff && first[1] === 0xff)
    return { macros: [], macroNote: null };
  const unreadable = { macros: null, macroNote: UNREADABLE };
  const head = first[0] | (first[1] << 8);
  const { macros: most, bytes } = AULA_HERO84_MACRO_LIMITS;
  if (head === 0 || head % 4 !== 0 || head > most * 4) return unreadable;
  const h = await request(0x85, 0, zeros(head));
  const rows: [number, number][] = [];
  for (let i = 0; i < head; i += 4)
    rows.push([h[i] | (h[i + 1] << 8), h[i + 2] | (h[i + 3] << 8)]);
  const size = Math.max(...rows.map(([at, len]) => at + len));
  if (rows[0][0] !== head || size > bytes) return unreadable;
  const total = Math.ceil(size / PART);
  const blob: number[] = [];
  for (let idx = 0; idx < total; idx++) {
    const len = Math.min(PART, size - idx * PART);
    const data = await request(0x85, 0, zeros(len), total, idx);
    blob.push(...data.subarray(0, len));
  }
  const macros: AulaHero84Macro[] = [];
  for (const [at, len] of rows) {
    const entry = blob.slice(at, at + len);
    const n = entry[0];
    const events = entry.slice(1 + n);
    if (len < 1 + n || events.length % 4 !== 0) return unreadable;
    const name = String.fromCharCode(...entry.slice(1, 1 + n));
    const steps: AulaHero84MacroStep[] = [];
    for (let i = 0; i < events.length; i += 4) {
      const [b0, b1, b2, value] = events.slice(i, i + 4);
      const step = {
        kind: b0 & 0x70,
        value,
        down: (b0 & 0x80) === 0,
        delay: ((b0 & 0x0f) << 16) | (b1 << 8) | b2,
      };
      if (
        !AULA_HERO84_MACRO_KEYS.some(
          ([, k, v]) => k === step.kind && v === step.value,
        )
      )
        return unreadable;
      steps.push(step);
    }
    macros.push({ name, steps });
  }
  return { macros, macroNote: null };
}

async function readKeymap(
  request: AulaHero84Request,
): Promise<AulaHero84Keymap> {
  const layers = await readLayers(request);
  const macros = await readMacros(request);
  return { layers, ...macros, advanced: await readAllAdvanced(request) };
}

export const readAulaHero84Keymap = (device: AulaHero84Hid, timeout = 1200) =>
  withHero84(device, readKeymap, timeout);

const within = (v: number, min: number, max: number) =>
  Number.isInteger(v) && v >= min && v <= max;

/** Whether BROKE offers this action on this key. */
export function offeredAction(pos: number, action: number, macros: number) {
  if (action === AULA_HERO84_FACTORY[pos] || NAMES.has(action)) return true;
  const m = readMacroAction(action);
  if (!m || m.index >= macros) return false;
  if (m.mode === 1) return within(m.count, 1, AULA_HERO84_MACRO_LIMITS.count);
  return (m.mode === 2 || m.mode === 4) && m.count === 1;
}

/** Writes the given keys of one layer, then reads the layer back. */
export const remapAulaHero84 = (
  device: AulaHero84Hid,
  change: AulaHero84Remap,
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      const { layer } = change;
      const keys = Object.keys(change.keys).map(Number);
      if (!within(layer, 0, AULA_HERO84_LAYERS.length - 1))
        throw new Error("This layer is not offered.");
      if (keys.length === 0 || keys.some((k) => !AULA_HERO84_KEYS.includes(k)))
        throw new Error("Pick one or more keys of this keyboard.");
      const { macros } = await readMacros(request);
      const count = macros?.length ?? 0;
      for (const k of keys)
        if (!offeredAction(k, change.keys[k], count))
          throw new Error("This action is not offered. Nothing was changed.");
      for (const part of chunks(keys, 9))
        await request(
          0x03,
          layer,
          part.flatMap((k) => {
            const a = change.keys[k];
            return [
              ...be(k),
              a >>> 24,
              (a >> 16) & 0xff,
              (a >> 8) & 0xff,
              a & 0xff,
            ];
          }),
        );
      const after = await readLayer(request, layer);
      if (keys.some((k) => after[k] !== change.keys[k]))
        throw new Error(NOT_HELD);
      return readKeymap(request);
    },
    timeout,
  );

/**
 * Returns one layer to the keyboard's own defaults (11, reset_layer_keys in
 * AULA's HERO driver), then reads everything back. The Standard layer must
 * then match AULA_2829; the firmware's Fn defaults are not in AULA's code,
 * so those layers are shown as read.
 */
export const resetAulaHero84Layer = (
  device: AulaHero84Hid,
  layer: number,
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      if (!within(layer, 0, AULA_HERO84_LAYERS.length - 1))
        throw new Error("This layer is not offered.");
      await request(0x11, layer, [1]);
      if (layer === 0) {
        const after = await readLayer(request, 0);
        if (AULA_HERO84_KEYS.some((k) => after[k] !== AULA_HERO84_FACTORY[k]))
          throw new Error(NOT_HELD);
      }
      return readKeymap(request);
    },
    timeout,
  );

function checkMacros(list: AulaHero84Macro[]) {
  const lim = AULA_HERO84_MACRO_LIMITS;
  if (!within(list.length, 1, lim.macros))
    throw new Error(`Keep 1 to ${lim.macros} macros.`);
  const names = new Set<string>();
  for (const m of list) {
    if (!/^[\x20-\x7e]+$/.test(m.name) || m.name.length > lim.name)
      throw new Error(
        `A macro name is 1 to ${lim.name} Latin letters, digits or signs.`,
      );
    if (names.has(m.name)) throw new Error("Macro names must differ.");
    names.add(m.name);
    if (m.steps.length === 0) throw new Error(`Macro ${m.name} has no steps.`);
    for (const s of m.steps)
      if (
        typeof s.down !== "boolean" ||
        !within(s.delay, 0, lim.delay) ||
        !AULA_HERO84_MACRO_KEYS.some(
          ([, k, v]) => k === s.kind && v === s.value,
        )
      )
        throw new Error(`Macro ${m.name} has a step BROKE does not offer.`);
  }
  const size = encodeMacros(list).length;
  if (size > lim.bytes)
    throw new Error(
      `Macros take ${size} of ${lim.bytes} bytes. Shorten them first.`,
    );
}

/**
 * Writes the whole macro library, then reads it back. Keys keep pointing to
 * a macro by its place, so a library shorter than a key's macro is refused.
 */
export const saveAulaHero84Macros = (
  device: AulaHero84Hid,
  list: AulaHero84Macro[],
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      checkMacros(list);
      const before = await readKeymap(request);
      if (before.macros === null)
        throw new Error(`${before.macroNote} Nothing was changed.`);
      for (const layer of before.layers)
        for (const action of Object.values(layer)) {
          const m = readMacroAction(action);
          if (m && m.index >= list.length)
            throw new Error(
              `A key plays macro ${m.index + 1}. Give that key another action first. Nothing was changed.`,
            );
        }
      const blob = encodeMacros(list);
      const parts = chunks(blob, PART);
      for (let idx = 0; idx < parts.length; idx++)
        await request(0x05, 0, parts[idx], parts.length, idx);
      const after = await readKeymap(request);
      if (!after.macros || encodeMacros(after.macros).join() !== blob.join())
        throw new Error(NOT_HELD);
      return after;
    },
    timeout,
  );

/*
 * Advanced keys, as AULA's HERO driver (app-CPb3bToC.js) reads and writes
 * them: _get_advanced_keys_all_pos / _get_advanced_keys_one (92) and
 * _sync_advanced_keys_* (12), layer in byte 1, type in byte 2 of the write
 * and of the answer. 92 with no data lists the keys of a layer that have
 * one; 92 with a key id answers its settings. Types: 1 TGL, 2 MT, 3 DKS,
 * 4 SOCD, 5 MPT, 6 END; 0 none, which a write of type 0 also removes.
 * DKS and MPT depths count in the rapid trigger step the keyboard reports
 * (82 / 06, precision_rt in AULA's code); AULA's editors take 0.10 to
 * 4.00 mm. DKS slots are written as AULA's editor converts its bars
 * (to_advanced_key) and read with its reverse (from_advanced_key).
 */
export const AULA_HERO84_SOCD_MODES = [
  { id: 1, name: "Last input wins" },
  { id: 3, name: "Key 1 wins" },
  { id: 4, name: "Key 2 wins" },
  { id: 0, name: "Neither when both" },
];
/** Hold time for TGL and MT, ms; AULA's driver defaults to 200. */
export const AULA_HERO84_HOLD = { min: 0, max: 1000, default: 200 };
/** DKS and MPT depths, µm. */
export const AULA_HERO84_DEPTH = { min: 100, max: 4000 };
export const AULA_HERO84_DKS_POINTS = [1000, 3000, 3000, 1000];
export const AULA_HERO84_MPT_DEPTHS = [500, 1000, 1500];
/** The four DKS phases, in the order of AULA's editor. */
export const AULA_HERO84_DKS_PHASES = [
  "Press",
  "Bottom out",
  "Lift from bottom",
  "Release",
];
/** What a DKS slot does from a phase: AULA's bar lengths. */
export const AULA_HERO84_DKS_MARKS = [
  { id: 0, name: "Nothing" },
  { id: 1, name: "Tap" },
  { id: 4, name: "Hold this phase" },
  { id: 8, name: "Hold 2 phases" },
  { id: 12, name: "Hold 3 phases" },
];
export type AulaHero84DksSlot = {
  action: number;
  marks: [number, number, number, number];
};
export type AulaHero84Advanced =
  | { type: "TGL"; action: number; hold: number }
  | { type: "MT"; hold: number; held: number; tapped: number }
  | { type: "END"; action: number }
  | { type: "SOCD"; keys: [number, number]; mode: number }
  /** points: press, bottom out, lift, release depth in µm; four slots. */
  | {
      type: "DKS";
      points: [number, number, number, number];
      slots: AulaHero84DksSlot[];
    }
  | { type: "MPT"; steps: { action: number; depth: number }[] }
  | { type: "Other"; code: number };
export type AulaHero84AdvancedChange = {
  layer: number;
  pos: number;
  /** null removes the key's advanced function (both keys of a SOCD pair). */
  set: Exclude<AulaHero84Advanced, { type: "Other" }> | null;
};

/** Bars of one DKS slot that AULA's editor allows together. */
export function dksMarksValid(m: number[]) {
  const [a, b, c, d] = m;
  return (
    m.length === 4 &&
    [0, 1, 4, 8, 12].includes(a) &&
    [0, 1, 4, 8].includes(b) &&
    [0, 1, 4].includes(c) &&
    [0, 1].includes(d) &&
    a <= (b ? 4 : c ? 8 : 12) &&
    b <= (c ? 4 : 8)
  );
}
/** AULA's to_advanced_key. */
export function dksCodes(m: number[]) {
  const n = [0, 0, 0, 0];
  if (m[3] === 1) n[3] = 10;
  if (m[2] === 1) n[2] = 10;
  if (m[2] === 4) n[2] = 14;
  if (m[1] === 1) n[1] = 10;
  if (m[1] === 4) n[1] = 14;
  if (m[1] === 8) [n[1], n[2]] = [6, 12];
  if (m[0] === 1) n[0] = 10;
  if (m[0] === 4) n[0] = 14;
  if (m[0] === 8) [n[0], n[1]] = [6, 12];
  if (m[0] === 12) [n[0], n[1], n[2]] = [6, 4, 12];
  return n;
}
/** AULA's from_advanced_key. */
function dksMarks(s: number[]): [number, number, number, number] {
  const n: [number, number, number, number] = [0, 0, 0, 0];
  if (s[3] === 10) n[3] = 1;
  if (s[2] === 10) n[2] = 1;
  if (s[2] === 14) n[2] = 4;
  if (s[1] === 10) n[1] = 1;
  if (s[1] === 14) n[1] = 4;
  if (s[1] === 6 && s[2] === 12) n[1] = 8;
  if (s[0] === 10) n[0] = 1;
  if (s[0] === 14) n[0] = 4;
  if (s[0] === 6 && s[1] === 12) n[0] = 8;
  if (s[0] === 6 && s[1] === 4 && s[2] === 12) n[0] = 12;
  return n;
}

const u32 = (v: number) => [
  v >>> 24,
  (v >> 16) & 0xff,
  (v >> 8) & 0xff,
  v & 0xff,
];
const be32 = (d: Uint8Array, at: number) =>
  ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
const be16 = (d: Uint8Array, at: number) => (d[at] << 8) | d[at + 1];
const ADV_TYPES: Record<number, AulaHero84Advanced["type"]> = {
  1: "TGL",
  2: "MT",
  3: "DKS",
  4: "SOCD",
  5: "MPT",
  6: "END",
};

/** Depth step in µm (82 / 06); null for a step BROKE does not take. */
async function depthStep(request: AulaHero84Request) {
  const step = (await request(0x82, 6))[0];
  return step === 5 || step === 10 ? step : null;
}

async function readAdvancedKey(
  request: AulaHero84Request,
  layer: number,
  pos: number,
  step: number | null,
): Promise<AulaHero84Advanced | null> {
  const d = await request(0x92, layer, be(pos));
  const code = replyHead(d)[2];
  if (code === 0) return null;
  const type = ADV_TYPES[code] ?? "Other";
  if (type === "SOCD") {
    if (d[0] !== 2) return { type: "Other", code };
    return {
      type,
      keys: [be16(d, 1), be16(d, 3)],
      mode: d[5],
    };
  }
  if (be16(d, 0) !== pos)
    throw new Error(
      "The keyboard answered for another key. Nothing was changed.",
    );
  if (type === "TGL") return { type, action: be32(d, 2), hold: be16(d, 6) };
  if (type === "MT")
    return { type, held: be32(d, 2), tapped: be32(d, 6), hold: be16(d, 10) };
  if (type === "END") return { type, action: be32(d, 2) };
  const other = { type: "Other" as const, code };
  if (type === "DKS" && step) {
    const slots = [0, 1, 2, 3].map((c) => {
      const codes = Array.from(d.subarray(14 + c * 8, 18 + c * 8));
      return { action: be32(d, 10 + c * 8), codes, marks: dksMarks(codes) };
    });
    // Only patterns AULA's editor writes; anything else is left alone.
    if (slots.some((s) => dksCodes(s.marks).join() !== s.codes.join()))
      return other;
    return {
      type,
      points: [0, 1, 2, 3].map((i) => be16(d, 2 + i * 2) * step) as [
        number,
        number,
        number,
        number,
      ],
      slots: slots.map(({ action, marks }) => ({ action, marks })),
    };
  }
  if (type === "MPT" && step && d[2] >= 1 && d[2] <= 3)
    return {
      type,
      steps: Array.from({ length: d[2] }, (_, i) => ({
        action: be32(d, 3 + i * 6),
        depth: be16(d, 7 + i * 6) * step,
      })),
    };
  return other;
}

/** Advanced keys of one layer by key id; null when 92 is not answered. */
async function readAdvanced(
  request: AulaHero84Request,
  layer: number,
  step: number | null,
) {
  const list = await request(0x92, layer).catch(() => null);
  if (!list) return null;
  const n = replyHead(list)[5];
  const out: Record<number, AulaHero84Advanced> = {};
  for (let i = 0; i + 1 < n; i += 2) {
    const pos = be16(list, i);
    if (!AULA_HERO84_KEYS.includes(pos)) continue;
    const a = await readAdvancedKey(request, layer, pos, step);
    if (a) out[pos] = a;
  }
  return out;
}

async function readAllAdvanced(request: AulaHero84Request) {
  const layers: Record<number, AulaHero84Advanced>[] = [];
  const step = await depthStep(request);
  for (let l = 0; l < AULA_HERO84_LAYERS.length; l++) {
    const one = await readAdvanced(request, l, step);
    if (!one) return null;
    layers.push(one);
  }
  return layers;
}

export const readAulaHero84Advanced = (device: AulaHero84Hid, timeout = 1200) =>
  withHero84(device, readAllAdvanced, timeout);

const advancedText = (a: AulaHero84Advanced | null) => {
  if (!a) return "none";
  if (a.type === "TGL") return `TGL ${a.action} ${a.hold}`;
  if (a.type === "MT") return `MT ${a.held} ${a.tapped} ${a.hold}`;
  if (a.type === "END") return `END ${a.action}`;
  if (a.type === "SOCD") return `SOCD ${a.keys.join(" ")} ${a.mode}`;
  if (a.type === "DKS")
    return `DKS ${a.points.join(" ")} ${a.slots
      .map((s) => `${s.action}:${s.marks.join(",")}`)
      .join(" ")}`;
  if (a.type === "MPT")
    return `MPT ${a.steps.map((s) => `${s.action}@${s.depth}`).join(" ")}`;
  return `${a.type} ${a.code}`;
};
const sameAdvanced = (
  a: AulaHero84Advanced | null,
  b: AulaHero84Advanced | null,
) => advancedText(a) === advancedText(b);

/** Sets or removes one key's advanced function, then reads it back. */
export const setAulaHero84Advanced = (
  device: AulaHero84Hid,
  change: AulaHero84AdvancedChange,
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      const { layer, pos, set } = change;
      if (!within(layer, 0, AULA_HERO84_LAYERS.length - 1))
        throw new Error("This layer is not offered.");
      if (!AULA_HERO84_KEYS.includes(pos))
        throw new Error("Pick a key of this keyboard.");
      const step = await depthStep(request);
      const now = await readAdvanced(request, layer, step);
      if (!now)
        throw new Error(
          "The keyboard did not answer the advanced key read. Nothing was changed.",
        );
      const send = (b2: number, data: number[], len?: number) =>
        request(0x12, layer, data, 1, 0, { b2, len });
      const expect: [number, AulaHero84Advanced | null][] = [];
      if (set === null) {
        const old = now[pos];
        if (!old) throw new Error("This key has no advanced function.");
        const targets = old.type === "SOCD" ? old.keys : [pos];
        for (const k of targets) {
          await send(0, [...be(k), 0], 2);
          expect.push([k, null]);
        }
      } else {
        const targets = set.type === "SOCD" ? set.keys : [pos];
        if (
          set.type === "SOCD" &&
          (set.keys[0] !== pos ||
            set.keys[0] === set.keys[1] ||
            !AULA_HERO84_KEYS.includes(set.keys[1]))
        )
          throw new Error("SOCD takes this key and one other key.");
        const busy = targets.find((k) => now[k]);
        if (busy !== undefined)
          throw new Error(
            "A key already has an advanced function. Remove it first. Nothing was changed.",
          );
        const action = (a: number) => {
          if (!NAMES.has(a))
            throw new Error("This action is not offered. Nothing was changed.");
          return u32(a);
        };
        const hold = (ms: number) => {
          if (!within(ms, AULA_HERO84_HOLD.min, AULA_HERO84_HOLD.max))
            throw new Error("Hold time is 0 to 1000 ms.");
          return be(ms);
        };
        if (set.type === "TGL")
          await send(1, [...be(pos), ...action(set.action), ...hold(set.hold)]);
        else if (set.type === "MT")
          // AULA's driver declares 11 bytes for these 12.
          await send(
            2,
            [
              ...be(pos),
              ...action(set.held),
              ...action(set.tapped),
              ...hold(set.hold),
            ],
            11,
          );
        else if (set.type === "END")
          await send(6, [...be(pos), ...action(set.action)]);
        else if (set.type === "DKS" || set.type === "MPT") {
          if (!step)
            throw new Error(
              "This keyboard reports a travel step BROKE does not know. Nothing was changed.",
            );
          const depth = (um: number) => {
            const { min, max } = AULA_HERO84_DEPTH;
            if (!within(um, min, max) || um % step !== 0)
              throw new Error(
                `Depths are 0.10 to 4.00 mm in ${step / 1000} mm steps.`,
              );
            return be(um / step);
          };
          if (set.type === "DKS") {
            if (set.points.length !== 4 || set.slots.length !== 4)
              throw new Error("DKS takes four depths and four slots.");
            if (
              set.slots.some(
                (s) =>
                  !dksMarksValid(s.marks) ||
                  (s.action === 0 && s.marks.some((m) => m !== 0)),
              ) ||
              !set.slots.some((s) => s.action !== 0 && s.marks.some((m) => m))
            )
              throw new Error(
                "Give at least one DKS slot an action and a phase; phases may not overlap.",
              );
            await send(3, [
              ...be(pos),
              ...set.points.flatMap(depth),
              ...set.slots.flatMap((s) => [
                ...action(s.action),
                ...dksCodes(s.marks),
              ]),
            ]);
          } else {
            if (
              !within(set.steps.length, 1, 3) ||
              !set.steps.some((s) => s.action !== 0)
            )
              throw new Error("MPT takes one to three actions.");
            await send(5, [
              ...be(pos),
              set.steps.length,
              ...set.steps.flatMap((s) => [
                ...action(s.action),
                ...depth(s.depth),
              ]),
            ]);
          }
        } else {
          if (!AULA_HERO84_SOCD_MODES.some((m) => m.id === set.mode))
            throw new Error("This SOCD mode is not offered.");
          await send(4, [2, ...set.keys.flatMap(be), set.mode]);
        }
        for (const k of targets) expect.push([k, set]);
      }
      for (const [k, want] of expect)
        if (!sameAdvanced(await readAdvancedKey(request, layer, k, step), want))
          throw new Error(NOT_HELD);
      return readKeymap(request);
    },
    timeout,
  );
