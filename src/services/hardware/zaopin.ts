import type { PulsarModel } from "./pulsar";

/**
 * Zaopin Z1 / Z2: the CompX report-8 memory protocol of the Pulsar and Scyrox
 * mice, so pulsar.ts drives them with the table below.
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/zaopin/index.ts, src/drivers/zaopin/hid.ts and docs/zaopin-testing.md.
 * That project read a Z1 PRO (MID 1) on its receiver (0xf524) and its cable
 * (0xf526) and wrote, read back and restored polling, active stage, stage
 * DPI up to 26,000, debounce, motion sync, angle snapping, ripple and
 * lift-off. Only the facts are used; BROKE itself has NOT checked them on a
 * physical mouse.
 *
 * Differences from Pulsar that matter here:
 * - sleep is at memory 0xBB in seconds, not 0xAD in tens of seconds, so the
 *   sleep control is off (noSleep);
 * - the 8K receiver 0xf527 was never tested and is left out;
 * - the PAW3395 models stop at 26,000 DPI with Lamzu's two lift-off heights.
 */
const VENDOR = 0x3554;
const CID = 7;
/** Receiver, then cable. */
const IDS = [0xf524, 0xf526];

export const isZaopin = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === VENDOR && d.productId !== null && IDS.includes(d.productId);

const PAW3395 = {
  sensor: "5",
  step: 50,
  max: 26000,
  lod: { 1: 1, 2: 2 },
  debounceMax: 20,
  noSleep: true,
} as const;
const PAW3950 = {
  sensor: "5",
  step: 50,
  max: 30000,
  debounceMax: 20,
  noSleep: true,
} as const;

/** Model ids from the vendor app's list; MID 9 (Z11) has another DPI table. */
const MODELS: Record<number, PulsarModel> = {
  1: { name: "Zaopin Z1 PRO", ...PAW3395 },
  2: { name: "Zaopin Z2", ...PAW3395 },
  11: { name: "Zaopin Z2", ...PAW3395 },
  3: { name: "Zaopin Z2 mini", ...PAW3395 },
  4: { name: "Zaopin Z1 PRO MAX", ...PAW3950 },
  5: { name: "Zaopin Z2 MAX", ...PAW3950 },
  6: { name: "Zaopin Z2 mini MAX", ...PAW3950 },
};

export const zaopinModel = (cid: number, mid: number): PulsarModel | null =>
  cid === CID ? (MODELS[mid] ?? null) : null;
