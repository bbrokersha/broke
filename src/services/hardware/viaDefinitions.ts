/**
 * Keyboard definitions from the VIA project (usevia.app/definitions): the
 * same files the official VIA app uses, compiled from the-via/keyboards.
 * They give the switch matrix, key positions and the keyboard's own
 * settings menus. Fetching one sends only the model id (vendor/product)
 * to usevia.app; the panel says so.
 *
 * Built-in menus are expanded from VIA's "Built-in menus" documentation
 * (caniusevia.com/docs/built_in_menus); channels and value ids match
 * QMK's quantum/via.h.
 */
export type ViaKey = {
  row: number;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
};
export type ViaControl = {
  label: string;
  type: "range" | "dropdown" | "toggle" | "color";
  key: string;
  channel: number;
  id: number;
  /** range: [min, max]; dropdown: [label, value][] */
  options?: [number, number] | [string, number][];
  showIf?: string;
};
export type ViaMenu = { label: string; controls: ViaControl[] };
export type ViaDefinition = {
  name: string;
  version: "v2" | "v3";
  rows: number;
  cols: number;
  keys: ViaKey[];
  width: number;
  height: number;
  menus: ViaMenu[];
};

const BASE = "https://usevia.app/definitions";
export const viaModelId = (vendorId: number, productId: number) =>
  vendorId * 0x10000 + productId;

const rgbMatrixEffects = [
  "All Off",
  "Solid Color",
  "Alphas Mods",
  "Gradient Up Down",
  "Gradient Left Right",
  "Breathing",
  "Band Sat",
  "Band Val",
  "Band Pinwheel Sat",
  "Band Pinwheel Val",
  "Band Spiral Sat",
  "Band Spiral Val",
  "Cycle All",
  "Cycle Left Right",
  "Cycle Up Down",
  "Rainbow Moving Chevron",
  "Cycle Out In",
  "Cycle Out In Dual",
  "Cycle Pinwheel",
  "Cycle Spiral",
  "Dual Beacon",
  "Rainbow Beacon",
  "Rainbow Pinwheels",
  "Raindrops",
  "Jellybean Raindrops",
  "Hue Breathing",
  "Hue Pendulum",
  "Hue Wave",
  "Pixel Rain",
  "Pixel Flow",
  "Pixel Fractal",
  "Typing Heatmap",
  "Digital Rain",
  "Solid Reactive Simple",
  "Solid Reactive",
  "Solid Reactive Wide",
  "Solid Reactive Multi Wide",
  "Solid Reactive Cross",
  "Solid Reactive Multi Cross",
  "Solid Reactive Nexus",
  "Solid Reactive Multi Nexus",
  "Splash",
  "Multi Splash",
  "Solid Splash",
  "Solid Multi Splash",
];
const rgblightEffects = [
  "All Off",
  "Solid Color",
  ...[1, 2, 3, 4].map((n) => `Breathing ${n}`),
  ...[1, 2, 3].map((n) => `Rainbow Mood ${n}`),
  ...[1, 2, 3, 4, 5, 6].map((n) => `Rainbow Swirl ${n}`),
  ...[1, 2, 3, 4, 5, 6].map((n) => `Snake ${n}`),
  ...[1, 2, 3].map((n) => `Knight ${n}`),
  "Christmas",
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Gradient ${n}`),
  "RGB Test",
  "Alternating",
  ...[1, 2, 3, 4, 5, 6].map((n) => `Twinkle ${n}`),
];
const list = (names: string[]) =>
  names.map((n, i) => [n, i] as [string, number]);
const lighting = (channel: number, prefix: string, effects: string[]) => [
  {
    label: "Brightness",
    type: "range" as const,
    key: `${prefix}_brightness`,
    channel,
    id: 1,
    options: [0, 255] as [number, number],
  },
  {
    label: "Effect",
    type: "dropdown" as const,
    key: `${prefix}_effect`,
    channel,
    id: 2,
    options: list(effects),
  },
  {
    label: "Effect speed",
    type: "range" as const,
    key: `${prefix}_effect_speed`,
    channel,
    id: 3,
    options: [0, 255] as [number, number],
    showIf: `{${prefix}_effect} != 0`,
  },
  {
    label: "Color",
    type: "color" as const,
    key: `${prefix}_color`,
    channel,
    id: 4,
    showIf: `{${prefix}_effect} != 0`,
  },
];
const backlight: ViaControl[] = [
  {
    label: "Brightness",
    type: "range",
    key: "id_qmk_backlight_brightness",
    channel: 1,
    id: 1,
    options: [0, 255],
  },
  {
    label: "Effect",
    type: "dropdown",
    key: "id_qmk_backlight_effect",
    channel: 1,
    id: 2,
    options: [
      ["Off", 0],
      ["Breathing", 1],
    ],
  },
];
const builtIn: Record<string, ViaMenu[]> = {
  qmk_backlight: [{ label: "Backlight", controls: backlight }],
  qmk_rgblight: [
    {
      label: "Underglow",
      controls: lighting(2, "id_qmk_rgblight", rgblightEffects),
    },
  ],
  qmk_backlight_rgblight: [
    { label: "Backlight", controls: backlight },
    {
      label: "Underglow",
      controls: lighting(2, "id_qmk_rgblight", rgblightEffects),
    },
  ],
  qmk_rgb_matrix: [
    {
      label: "RGB lighting",
      controls: lighting(3, "id_qmk_rgb_matrix", rgbMatrixEffects),
    },
  ],
  qmk_audio: [
    {
      label: "Audio",
      controls: [
        {
          label: "Audio",
          type: "toggle",
          key: "id_qmk_audio_enable",
          channel: 4,
          id: 1,
        },
        {
          label: "Clicky",
          type: "toggle",
          key: "id_qmk_audio_clicky_enable",
          channel: 4,
          id: 2,
        },
      ],
    },
  ],
};

type RawControl = {
  label?: string;
  type?: string;
  content?: unknown[];
  options?: unknown[];
  showIf?: string;
};
/** Custom menu objects: keep the control types BROKE can drive. */
function customMenus(raw: unknown): ViaMenu[] {
  const out: ViaMenu[] = [];
  const top = raw as { label?: string; content?: unknown[] };
  for (const section of (top.content ?? []) as {
    label?: string;
    content?: RawControl[];
  }[]) {
    const controls: ViaControl[] = [];
    for (const c of section.content ?? []) {
      const [key, channel, id, ...extra] = (c.content ?? []) as [
        string,
        number,
        number,
      ];
      // Extra arguments (index, layer) are not driven yet; skip those.
      if (extra.length || typeof channel !== "number" || typeof id !== "number")
        continue;
      if (
        c.type === "range" &&
        Array.isArray(c.options) &&
        c.options.length === 2
      )
        controls.push({
          label: c.label ?? key,
          type: "range",
          key,
          channel,
          id,
          options: c.options as [number, number],
          showIf: c.showIf,
        });
      else if (c.type === "dropdown" && Array.isArray(c.options))
        controls.push({
          label: c.label ?? key,
          type: "dropdown",
          key,
          channel,
          id,
          options: (c.options as (string | [string, number])[]).map((o, i) =>
            Array.isArray(o) ? o : ([o, i] as [string, number]),
          ),
          showIf: c.showIf,
        });
      else if (c.type === "toggle" && !c.options)
        controls.push({
          label: c.label ?? key,
          type: "toggle",
          key,
          channel,
          id,
          showIf: c.showIf,
        });
      else if (c.type === "color")
        controls.push({
          label: c.label ?? key,
          type: "color",
          key,
          channel,
          id,
          showIf: c.showIf,
        });
    }
    if (controls.length)
      out.push({ label: section.label ?? top.label ?? "Settings", controls });
  }
  return out;
}

type RawKey = ViaKey & { d?: boolean };
/** Keys of the default layout: no option, or option choice 0; no decals. */
export function defaultKeys(layouts: {
  keys: RawKey[];
  optionKeys?: Record<string, Record<string, RawKey[]>>;
}) {
  const keys = layouts.keys.filter((k) => !k.d);
  for (const group of Object.values(layouts.optionKeys ?? {}))
    keys.push(...(group["0"] ?? []).filter((k) => !k.d));
  return keys.map(({ row, col, x, y, w, h }) => ({
    row,
    col,
    x,
    y,
    w: w || 1,
    h: h || 1,
  }));
}

export function parseDefinition(
  raw: unknown,
  version: "v2" | "v3",
): ViaDefinition {
  const d = raw as {
    name: string;
    matrix: { rows: number; cols: number };
    layouts: Parameters<typeof defaultKeys>[0];
    menus?: unknown[];
  };
  if (!d?.matrix?.rows || !d?.matrix?.cols || !Array.isArray(d.layouts?.keys))
    throw new Error("This keyboard's VIA definition could not be read.");
  const keys = defaultKeys(d.layouts);
  const minX = Math.min(...keys.map((k) => k.x)),
    minY = Math.min(...keys.map((k) => k.y));
  for (const k of keys) {
    k.x -= minX;
    k.y -= minY;
  }
  // Lighting menus need protocol v3 definitions (v2 ones target the older
  // lighting commands, which BROKE does not drive).
  const menus =
    version === "v3"
      ? (d.menus ?? []).flatMap((m) =>
          typeof m === "string" ? (builtIn[m] ?? []) : customMenus(m),
        )
      : [];
  return {
    name: d.name,
    version,
    rows: d.matrix.rows,
    cols: d.matrix.cols,
    keys,
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    menus,
  };
}

let supported: Promise<{ v2: number[]; v3: number[] }> | null = null;
/** Fetch this keyboard's definition from usevia.app (v3 preferred). */
export async function fetchDefinition(
  vendorId: number,
  productId: number,
  fetcher: typeof fetch = fetch,
): Promise<ViaDefinition | null> {
  // Never leave the panel loading forever if usevia.app does not answer.
  const get = (url: string) =>
    fetcher(url, { signal: AbortSignal.timeout(10000) });
  supported ??= get(`${BASE}/supported_kbs.json`)
    .then((r) => {
      if (!r.ok) throw new Error();
      return r.json();
    })
    .then((j) => j.vendorProductIds)
    .catch((e) => {
      supported = null;
      throw e;
    });
  const ids = await supported;
  const id = viaModelId(vendorId, productId);
  const version = ids.v3.includes(id)
    ? "v3"
    : ids.v2.includes(id)
      ? "v2"
      : null;
  if (!version) return null;
  const response = await get(`${BASE}/${version}/${id}.json`);
  if (!response.ok) throw new Error("The VIA definition could not be loaded.");
  return parseDefinition(await response.json(), version);
}

/** Evaluate a VIA showIf expression against current values. */
export function showIf(
  expr: string | undefined,
  values: Record<string, number>,
): boolean {
  if (!expr) return true;
  const js = expr.replace(/\{([a-z0-9_]+)\}/gi, (_, k: string) =>
    String(values[k] ?? 0),
  );
  // Only numbers, comparisons, logic and parentheses may remain.
  if (!/^[\d\s()!=<>&|]+$/.test(js)) return true;
  try {
    return Boolean(new Function(`return (${js});`)());
  } catch {
    return true;
  }
}
