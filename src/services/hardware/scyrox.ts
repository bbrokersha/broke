import type { PulsarModel } from "./pulsar";

/**
 * Scyrox V8 / V6 / V8S: the same CompX report-8 memory protocol as the Pulsar
 * mice, so pulsar.ts drives them with the table below.
 *
 * Source, read 2026-12-06 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 9ad3834, AGPL-3.0),
 * src/scyrox/index.ts, src/lamzu/atlantis.ts and docs/scyrox-v8*-testing.md.
 * That project reports reading these mice on hardware (and, on the V8,
 * writing the polling rate). Only the facts are used; BROKE itself has NOT
 * checked them on a physical mouse.
 */
const VENDOR = 0x3554;
const CID = 0x3e;
/** Cable and dongle product ids. */
const V8 = [0xf5f6, 0xf5f7];
const V8S = [0xf515, 0xf517];

export const isScyrox = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  [...V8, ...V8S].includes(d.productId);

/** The V8 and V6 share product ids; the model id tells them apart. */
export function scyroxModel(
  productId: number,
  cid: number,
  mid: number,
): PulsarModel | null {
  if (cid !== CID) return null;
  if (V8S.includes(productId))
    return mid === 5
      ? {
          name: "Scyrox V8S",
          sensor: "m",
          step: 50,
          lod: { 1: 0.7, 2: 0.9, 3: 1.2, 4: 1.4, 5: 1.6 },
        }
      : null;
  const name = [1, 10, 11].includes(mid)
    ? "Scyrox V8"
    : [2, 12, 13].includes(mid)
      ? "Scyrox V6"
      : null;
  return name && V8.includes(productId)
    ? { name, sensor: "5", step: 50, max: 30000, debounceMax: 30 }
    : null;
}
