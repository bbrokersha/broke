import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Zaunkoenig M3K and M2K (wired).
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * docs/zaunkoenig-protocol.md and src/zaunkoenig/index.ts, which follow the
 * public Zaunkoenfigurator. Only the wire facts are used; the code here is
 * BROKE's own. Not checked on a physical mouse, there or by BROKE.
 *
 * The vendor id 0x0483 belongs to STMicroelectronics and is shared by many
 * products, so BROKE also needs the vendor collection 0xFF00 and the firmware
 * string "parawizard new v0.8" (feature report 2) before it writes anything.
 *
 * Feature report 3 holds every setting in one little-endian word:
 * bit 15 primary button (right), 14 angle snapping, 13 High-speed USB,
 * 12–11 polling interval (0 = 8 kHz … 3 = 1 kHz), 10–9 lift-off,
 * 8–0 DPI index ((index + 1) × step). A write is [lo, hi, 0, 0]; the
 * factory reset [0, 0, 0xFF, 0xFF] is never sent.
 */
export interface ZaunkoenigHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

export type ZaunkoenigModel = {
  name: string;
  step: number;
  max: number;
  /** Lift-off choices in mm. */
  lod: number[];
  /** The M3K stores lift-off as mm − 1, the M2K as mm. */
  lodOffset: number;
};
const MODELS: Record<number, ZaunkoenigModel> = {
  0xa462: { name: "M3K", step: 50, max: 20000, lod: [1, 2, 3], lodOffset: 1 },
  0xa3cf: { name: "M2K", step: 100, max: 12000, lod: [2, 3], lodOffset: 0 },
};
const VERSION = 2;
const CONFIG = 3;
const FIRMWARE = "parawizard new v0.8";
/** Polling interval code → Hz on High-speed USB. */
export const ZK_RATES = [8000, 4000, 2000, 1000];

type Ids = { vendorId: number | null; productId: number | null };
export const zaunkoenigModelFor = (d: Ids) =>
  d.vendorId === 0x0483 && d.productId !== null
    ? (MODELS[d.productId] ?? null)
    : null;
export const zaunkoenigInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff00);
/** Recognised as a Zaunkoenig only with its vendor collection present. */
export const isZaunkoenig = (d: BrowserHidDevice) =>
  !!zaunkoenigModelFor(d) && zaunkoenigInterface(d);

export type ZaunkoenigConfig = {
  dpi: number;
  /** Stored interval code, kept even while Full-speed caps the rate. */
  rateCode: number;
  highSpeed: boolean;
  lod: number;
  angleSnap: boolean;
  rightHanded: boolean;
};
export type ZaunkoenigState = ZaunkoenigConfig & {
  model: ZaunkoenigModel;
  firmware: string;
  /** The rate in effect: Full-speed USB runs at 1000 Hz. */
  hertz: number;
};
export type ZaunkoenigChange =
  | { kind: "dpi"; value: number }
  | { kind: "hertz"; value: number }
  | { kind: "lod"; value: number }
  | { kind: "highSpeed"; value: boolean }
  | { kind: "angleSnap"; value: boolean }
  /** true: right-handed buttons (left primary). */
  | { kind: "rightHanded"; value: boolean };

export function decodeZk(m: ZaunkoenigModel, word: number): ZaunkoenigConfig {
  const lod = ((word >> 9) & 3) + m.lodOffset;
  if (!m.lod.includes(lod))
    throw new Error("The mouse reported an unknown lift-off distance.");
  const dpi = ((word & 0x1ff) + 1) * m.step;
  if (dpi > m.max) throw new Error("The mouse reported an unknown DPI.");
  return {
    dpi,
    rateCode: (word >> 11) & 3,
    highSpeed: (word & 0x2000) !== 0,
    lod,
    angleSnap: (word & 0x4000) !== 0,
    rightHanded: (word & 0x8000) === 0,
  };
}
export function encodeZk(m: ZaunkoenigModel, c: ZaunkoenigConfig) {
  if (
    !Number.isInteger(c.dpi) ||
    c.dpi < m.step ||
    c.dpi > m.max ||
    c.dpi % m.step
  )
    throw new Error(`DPI is ${m.step} to ${m.max} in steps of ${m.step}.`);
  if (!m.lod.includes(c.lod))
    throw new Error("Choose a listed lift-off distance.");
  return (
    ((c.dpi / m.step - 1) & 0x1ff) |
    ((c.lod - m.lodOffset) << 9) |
    ((c.rateCode & 3) << 11) |
    (c.highSpeed ? 0x2000 : 0) |
    (c.angleSnap ? 0x4000 : 0) |
    (c.rightHanded ? 0 : 0x8000)
  );
}

/**
 * Chrome puts the report id in front of a feature report; other browsers may
 * not. The configuration report carries four bytes, so a leading 3 is the id
 * only when more than four arrive.
 */
const bytes = (v: DataView, id: number, size: number) => {
  const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return b[0] === id && b.length > size ? b.subarray(1) : b;
};

async function readState(
  device: ZaunkoenigHid,
  m: ZaunkoenigModel,
): Promise<ZaunkoenigState> {
  const v = bytes(await device.receiveFeatureReport(VERSION), VERSION, 0);
  const end = v.indexOf(0);
  const firmware = String.fromCharCode(
    ...v.subarray(0, end < 0 ? v.length : end),
  ).trim();
  if (!firmware.includes(FIRMWARE))
    throw new Error(
      `This firmware (${firmware || "unknown"}) is not supported. Update it in Zaunkoenfigurator first.`,
    );
  const c = bytes(await device.receiveFeatureReport(CONFIG), CONFIG, 4);
  if (c.length < 2) throw new Error("The mouse sent a short reply.");
  const config = decodeZk(m, c[0] | (c[1] << 8));
  return {
    ...config,
    model: m,
    firmware,
    hertz: config.highSpeed ? ZK_RATES[config.rateCode] : 1000,
  };
}

async function withZk<T>(
  device: ZaunkoenigHid,
  run: (m: ZaunkoenigModel) => Promise<T>,
): Promise<T> {
  const m = zaunkoenigModelFor(device);
  if (!m || !zaunkoenigInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Zaunkoenfigurator and try again.",
    );
  await device.open();
  try {
    return await run(m);
  } finally {
    await device.close().catch(() => {});
  }
}

export const readZaunkoenig = (device: ZaunkoenigHid) =>
  withZk(device, (m) => readState(device, m));

/** Fresh read, one word with only the change, full read back. */
export const applyZaunkoenig = (
  device: ZaunkoenigHid,
  change: ZaunkoenigChange,
): Promise<ZaunkoenigState> =>
  withZk(device, async (m) => {
    const before = await readState(device, m);
    const next: ZaunkoenigConfig = {
      dpi: before.dpi,
      rateCode: before.rateCode,
      highSpeed: before.highSpeed,
      lod: before.lod,
      angleSnap: before.angleSnap,
      rightHanded: before.rightHanded,
    };
    if (change.kind === "hertz") {
      const code = ZK_RATES.indexOf(change.value);
      if (code < 0) throw new Error("Choose a listed polling rate.");
      if (change.value > 1000 && !before.highSpeed)
        throw new Error(
          "Full-speed USB runs at 1000 Hz. Switch to High-speed first.",
        );
      next.rateCode = code;
    } else if (change.kind === "dpi") next.dpi = change.value;
    else if (change.kind === "lod") next.lod = change.value;
    else if (change.kind === "highSpeed") next.highSpeed = change.value;
    else if (change.kind === "angleSnap") next.angleSnap = change.value;
    else next.rightHanded = change.value;
    const word = encodeZk(m, next);
    await device.sendFeatureReport(
      CONFIG,
      Uint8Array.from([word & 255, word >> 8, 0, 0]),
    );
    const after = await readState(device, m);
    if (encodeZk(m, after) !== word)
      throw new Error("The mouse did not confirm the new value.");
    return after;
  });
