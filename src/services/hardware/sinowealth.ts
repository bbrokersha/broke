import type { BrowserHidDevice } from "../browser";
import data from "./sinowealthMice.json";

/**
 * SinoWealth-based mice (Glorious Model O / D, G-Wolves Hati, Machenike,
 * Marvo, Genesis Xenon…) as libratbag drives them (github.com/libratbag/
 * libratbag, 1aec93b, src/driver-sinowealth.c and data/devices/*.device,
 * read 2026-11-30). The product list is data parsed from the .device
 * files; the protocol is re-written here.
 *
 *  - Commands: feature report 5, 6 bytes [05, command, value…]; a read
 *    sends it, then reads report 5 back (byte 1 must echo the command).
 *  - Settings live in one configuration block per profile, 123–167
 *    bytes, read from feature report 4 (or 6 on "long" mice) after the
 *    command 0x11 / 0x21 / 0x31. A change rewrites the whole block with
 *    byte 3 = size − 8, exactly as read apart from the changed fields.
 *  - Several mice share a product id; the firmware version (command 1,
 *    four ASCII characters) picks the model, as in libratbag.
 * Not checked on a physical SinoWealth mouse by BROKE.
 */
export interface SinoHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}
export type SinoFirmware = {
  firmware: string;
  name: string;
  buttons: number;
  ledType: string;
  sensor: string | null;
  profiles: number;
};
export type SinoProduct = {
  vendorId: number;
  productId: number;
  name: string;
  firmware: SinoFirmware[];
};
export const sinoProducts = data.products as SinoProduct[];

export const sinoProductFor = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  sinoProducts.find(
    (p) => p.vendorId === d.vendorId && p.productId === d.productId,
  ) ?? null;

const REPORT = { config: 0x04, cmd: 0x05, configLong: 0x06 };
const CMD = { firmware: 0x01, profile: 0x02, debounce: 0x1a };
const CONFIG_CMD = [0x11, 0x21, 0x31];
const CONFIG_REPORT_SIZE = 520;
const CONFIG_MIN = 123;
const CONFIG_MAX = 167;
export const SINO_RATES = [125, 250, 500, 1000]; // raw 1–4
export const SINO_DEBOUNCE = [4, 6, 8, 10, 12, 14, 16];
/** driver-sinowealth.c: highest DPI by sensor id byte. */
const SENSOR_MAX: Record<number, number> = {
  0x0e: 10200, // PMW3327
  0x08: 7200, // PMW3212
  0x06: 12000, // PMW3360
  0x0f: 16000, // PMW3389
};
/** The interface that has the configuration report (4, or 6 = long). */
export const sinoInterface = (d: BrowserHidDevice) =>
  !!sinoProductFor(d) &&
  d.collections.some((c) =>
    c.featureReports?.some(
      (r) => r.reportId === REPORT.config || r.reportId === REPORT.configLong,
    ),
  );
const isLong = (d: BrowserHidDevice) =>
  !d.collections.some((c) =>
    c.featureReports?.some((r) => r.reportId === REPORT.config),
  );

/** Byte offsets in the block (report id included), from the C struct. */
const O = {
  configWrite: 3,
  sensor: 9,
  rateFlags: 10, // rate low nibble, flags high nibble
  countActive: 11, // dpi count low nibble, active (1-based) high nibble
  disabled: 12,
  dpis: 13, // 8 bytes, or 8 × (x, y) with the XY flag
  effect: 53,
  gloriousMode: 54,
  singleMode: 56,
  singleColor: 57,
  breathing7Mode: 60,
  breathing7Count: 61,
  breathing7Colors: 62,
  breathing1Mode: 125,
  breathing1Color: 126,
};
const XY_INDEPENDENT = 0b1000;
const EFFECT = {
  off: 0x00,
  glorious: 0x01,
  single: 0x02,
  breathing7: 0x03,
  breathing1: 0x0a,
  notSupported: 0xff,
};

export type SinoLed = {
  mode: "off" | "static" | "breathing" | "cycle" | "other";
  rgb: [number, number, number];
  /** 0–4 on the wire. */
  brightness: number;
  /** 1 slow – 3 fast (0: static). */
  speed: number;
};
export type SinoState = {
  product: SinoProduct;
  model: SinoFirmware;
  firmware: string;
  profile: { current: number; count: number };
  maxDpi: number;
  /** Eight slots; null when the slot is switched off. */
  dpi: ({ x: number; y: number } | null)[];
  /** Index of the active slot among all eight. */
  activeDpi: number | null;
  rate: number | null;
  debounce: number | null;
  /** null: the mouse has no lights (or reports none). */
  led: SinoLed | null;
  /** The block exactly as read (report id first). */
  block: number[];
  /** Its real size, or null when the browser padded it. */
  blockSize: number | null;
};

class Session {
  constructor(private d: SinoHid) {}
  async open() {
    if (!sinoInterface(this.d))
      throw new Error("The mouse's configuration interface is not available.");
    if (this.d.opened)
      throw new Error(
        "The mouse connection is busy. Close the maker's software and try again.",
      );
    await this.d.open();
  }
  async close() {
    await this.d.close().catch(() => {});
  }
  /** A feature report as bytes with its report id first. */
  async get(id: number) {
    const v = await this.d.receiveFeatureReport(id);
    const b = Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    return b[0] === id ? b : [id, ...b];
  }
  /** Send [id, data…] padded to `size` bytes (id included). */
  async set(bytes: number[], size: number) {
    const out = new Uint8Array(size - 1);
    out.set(bytes.slice(1, size));
    await this.d.sendFeatureReport(bytes[0], out);
  }
  /** sinowealth_query_read: write the command, read it back, check echo. */
  async command(cmd: number, value?: number) {
    await this.set(
      [REPORT.cmd, cmd, ...(value === undefined ? [] : [value])],
      6,
    );
    if (value !== undefined) return null;
    const r = await this.get(REPORT.cmd);
    if (r[1] !== cmd) throw new Error("The mouse gave an unexpected answer.");
    return r;
  }
  async block(profile: number, long: boolean) {
    await this.set([REPORT.cmd, CONFIG_CMD[profile]], 6);
    return this.get(long ? REPORT.configLong : REPORT.config);
  }
}
/**
 * libratbag takes the block's size from the number of bytes the mouse
 * returned (123–167) and writes it back in byte 3 as size − 8. A browser
 * may hand over the report padded to its declared length; then the real
 * size is unknown and BROKE reads the block but will not write it.
 */
const blockSize = (r: number[]) =>
  r.length >= CONFIG_MIN && r.length <= CONFIG_MAX ? r.length : null;

const nibbles = (b: number) => [b & 0x0f, b >> 4];
const dpiOf = (sensor: number, raw: number) =>
  (sensor === 0x0e || sensor === 0x06 ? raw + 1 : raw) * 100;
const rawOf = (sensor: number, dpi: number) =>
  dpi / 100 - (sensor === 0x0e || sensor === 0x06 ? 1 : 0);
const colorOf = (ledType: string, c: number[]): [number, number, number] =>
  ledType === "RGB" ? [c[0], c[1], c[2]] : [c[0], c[2], c[1]]; // RBG / None
const rawColor = (ledType: string, [r, g, b]: number[]) =>
  ledType === "RGB" ? [r, g, b] : [r, b, g];

function parse(
  block: number[],
  product: SinoProduct,
  model: SinoFirmware,
  firmware: string,
  current: number,
  debounce: number | null,
): SinoState {
  const sensor = block[O.sensor];
  const [rateRaw, flags] = nibbles(block[O.rateFlags]);
  const [, active] = nibbles(block[O.countActive]);
  const xy = !!(flags & XY_INDEPENDENT);
  let enabled = 0;
  let activeDpi: number | null = null;
  const dpi = Array.from({ length: 8 }, (_, i) => {
    if (block[O.disabled] & (1 << i)) return null;
    if (enabled === active - 1) activeDpi = i;
    enabled++;
    const x = xy ? block[O.dpis + i * 2] : block[O.dpis + i];
    const y = xy ? block[O.dpis + i * 2 + 1] : x;
    return { x: dpiOf(sensor, x), y: dpiOf(sensor, y) };
  });
  const effect = block[O.effect];
  let led: SinoLed | null = null;
  if (effect !== EFFECT.notSupported && model.ledType !== "None") {
    const mode = (at: number) => {
      const [speed, brightness] = nibbles(block[at]);
      return { speed, brightness };
    };
    const color = (at: number) =>
      colorOf(model.ledType, block.slice(at, at + 3));
    led =
      effect === EFFECT.off
        ? { mode: "off", rgb: [0, 0, 0], brightness: 0, speed: 0 }
        : effect === EFFECT.single
          ? { mode: "static", rgb: color(O.singleColor), ...mode(O.singleMode) }
          : effect === EFFECT.breathing7 && block[O.breathing7Count] >= 1
            ? {
                mode: "breathing",
                rgb: color(O.breathing7Colors),
                ...mode(O.breathing7Mode),
              }
            : effect === EFFECT.breathing1
              ? {
                  mode: "breathing",
                  rgb: color(O.breathing1Color),
                  ...mode(O.breathing1Mode),
                }
              : effect === EFFECT.glorious
                ? { mode: "cycle", rgb: [0, 0, 0], ...mode(O.gloriousMode) }
                : { mode: "other", rgb: [0, 0, 0], brightness: 0, speed: 0 };
  }
  return {
    product,
    model,
    firmware,
    profile: { current, count: model.profiles },
    maxDpi: SENSOR_MAX[sensor] ?? 2000,
    dpi,
    activeDpi,
    rate: SINO_RATES[rateRaw - 1] ?? null,
    debounce,
    led,
    block,
    blockSize: blockSize(block),
  };
}

async function readState(s: Session, device: SinoHid): Promise<SinoState> {
  const product = sinoProductFor(device)!;
  const fw = await s.command(CMD.firmware);
  const firmware = String.fromCharCode(...fw!.slice(2, 6));
  const model = product.firmware.find((f) => f.firmware === firmware);
  if (!model)
    throw new Error(
      `Firmware ${firmware} of this mouse is not described in BROKE.`,
    );
  const p = await s.command(CMD.profile);
  let current = p![2] - 1;
  if (current < 0 || current >= model.profiles) current = 0;
  const block = await s.block(current, isLong(device));
  // Not every mouse answers the debounce command (libratbag tries it).
  let debounce: number | null = null;
  try {
    const d = await s.command(CMD.debounce);
    debounce = d![2] * 2;
  } catch {
    debounce = null;
  }
  return parse(block, product, model, firmware, current, debounce);
}

async function withMouse<T>(device: SinoHid, run: (s: Session) => Promise<T>) {
  const s = new Session(device);
  await s.open();
  try {
    return await run(s);
  } finally {
    await s.close();
  }
}
export const readSino = (device: SinoHid) =>
  withMouse(device, (s) => readState(s, device));

export type SinoChange =
  | { kind: "profile"; index: number }
  | { kind: "rate"; hz: number }
  | { kind: "debounce"; ms: number }
  /** DPI per slot (null: switched off) and the active slot. */
  | { kind: "dpi"; slots: (number | null)[]; active: number }
  | {
      kind: "led";
      mode: "off" | "static" | "breathing" | "cycle";
      rgb: [number, number, number];
      brightness: number;
      speed: number;
    };

/**
 * The new block for a config change, as sinowealth_update_config_from_
 * profile builds it: only the changed fields differ from what was read.
 */
export function sinoBlock(state: SinoState, c: SinoChange): number[] {
  if (state.blockSize === null)
    throw new Error(
      "The browser did not report the size of this mouse's settings block, so BROKE will not rewrite it.",
    );
  const b = state.block.slice(0, state.blockSize);
  const sensor = b[O.sensor];
  b[O.configWrite] = state.blockSize - 8;
  if (c.kind === "rate") {
    const i = SINO_RATES.indexOf(c.hz);
    if (i < 0) throw new Error("Report rate is 125, 250, 500 or 1000 Hz.");
    b[O.rateFlags] = (b[O.rateFlags] & 0xf0) | (i + 1);
  } else if (c.kind === "dpi") {
    if (c.slots.length !== 8) throw new Error("Eight DPI slots are needed.");
    const on = c.slots
      .map((v, i) => (v === null ? -1 : i))
      .filter((i) => i >= 0);
    if (!on.length) throw new Error("Keep at least one DPI slot on.");
    if (!on.includes(c.active)) throw new Error("The active slot must be on.");
    for (const v of c.slots)
      if (
        v !== null &&
        (!Number.isInteger(v) || v < 100 || v > state.maxDpi || v % 100)
      )
        throw new Error(`DPI is 100 to ${state.maxDpi} in steps of 100.`);
    // Equal X and Y: the XY flag is cleared and one byte per slot is used.
    b[O.rateFlags] &= ~(XY_INDEPENDENT << 4) & 0xff;
    let mask = 0;
    c.slots.forEach((v, i) => {
      if (v === null) return;
      b[O.dpis + i] = rawOf(sensor, v);
      mask |= 1 << i;
    });
    b[O.countActive] = on.length | ((on.indexOf(c.active) + 1) << 4);
    b[O.disabled] = ~mask & 0xff;
  } else if (c.kind === "led") {
    if (!state.led) throw new Error("This mouse has no lights.");
    if (!Number.isInteger(c.brightness) || c.brightness < 0 || c.brightness > 4)
      throw new Error("Brightness is 0 to 4.");
    if (![1, 2, 3].includes(c.speed)) throw new Error("Speed is 1 to 3.");
    if (!c.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
      throw new Error("Colour channels are 0 to 255.");
    const raw = rawColor(state.model.ledType, c.rgb);
    const mode = c.speed | (c.brightness << 4);
    if (c.mode === "off") b[O.effect] = EFFECT.off;
    else if (c.mode === "static") {
      // libratbag writes only the colour for a static light.
      b[O.effect] = EFFECT.single;
      b.splice(O.singleColor, 3, ...raw);
    } else if (c.mode === "cycle") {
      b[O.effect] = EFFECT.glorious;
      b[O.gloriousMode] = mode;
    } else {
      b[O.effect] = EFFECT.breathing7;
      b[O.breathing7Mode] = mode;
      b[O.breathing7Count] = 1;
      b.splice(O.breathing7Colors, 3, ...raw);
    }
  } else throw new Error("Not a configuration change.");
  return b;
}

function shows(s: SinoState, c: SinoChange) {
  switch (c.kind) {
    case "profile":
      return s.profile.current === c.index;
    case "rate":
      return s.rate === c.hz;
    case "debounce":
      return s.debounce === c.ms;
    case "dpi":
      return (
        s.activeDpi === c.active &&
        c.slots.every((v, i) =>
          v === null
            ? s.dpi[i] === null
            : s.dpi[i]?.x === v && s.dpi[i]?.y === v,
        )
      );
    case "led": {
      const l = s.led;
      if (!l || l.mode !== c.mode) return false;
      if (c.mode === "off") return true;
      if (c.mode === "static") return l.rgb.every((v, i) => v === c.rgb[i]);
      const same = l.brightness === c.brightness && l.speed === c.speed;
      return c.mode === "cycle"
        ? same
        : same && l.rgb.every((v, i) => v === c.rgb[i]);
    }
  }
}

/** Send one change, then read everything again; the change must show. */
export function applySino(device: SinoHid, c: SinoChange) {
  return withMouse(device, async (s) => {
    const before = await readState(s, device);
    if (c.kind === "profile") {
      if (
        !Number.isInteger(c.index) ||
        c.index < 0 ||
        c.index >= before.profile.count
      )
        throw new Error(`Profiles are 1 to ${before.profile.count}.`);
      await s.command(CMD.profile, c.index + 1);
    } else if (c.kind === "debounce") {
      if (before.debounce === null)
        throw new Error("This mouse does not take a debounce time.");
      if (!SINO_DEBOUNCE.includes(c.ms))
        throw new Error("Debounce is 4 to 16 ms in steps of 2.");
      await s.command(CMD.debounce, c.ms / 2);
    } else {
      const block = sinoBlock(before, c);
      block[1] = CONFIG_CMD[before.profile.current];
      await s.set(block, CONFIG_REPORT_SIZE);
    }
    const after = await readState(s, device);
    if (!shows(after, c))
      throw new Error("The mouse did not confirm the change.");
    return after;
  });
}
