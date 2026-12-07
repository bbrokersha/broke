import type { PulsarModel } from "./pulsar";

/**
 * Lamzu's CompX generation on vendor 0x3554: Atlantis OG V2, Atlantis Mini /
 * Mini Pro, Thorn, Maya and Paro. Same report-8 memory protocol as Pulsar, so
 * pulsar.ts drives them with the differences below. (Lamzu's newer mice on
 * 0x373e are xvi.ts; the Maya X battery is maya.ts.)
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/lamzu/atlantis.ts, src/drivers/lamzu-atlantis/hid.ts and
 * docs/lamzu-atlantis-testing.md, docs/lamzu-thorn-testing.md. On the cable
 * (0xf50f) an Atlantis Mini 4K had every setting used here written, read back
 * and restored. On the 4K receiver (0xf510) a Maya passed reads and writes,
 * but an Atlantis OG V2 and a Thorn lost the receiver for a moment after a
 * polling-rate write; so over the receiver the rate is shown and not changed.
 * Only the facts are used; BROKE itself has NOT checked them on a mouse.
 *
 * Differences from Pulsar:
 * - the cable answers no identity handshake and is not asked whether a mouse
 *   is online; it names itself by its product string ("LAMZU MAYA");
 * - on the cable 1000 Hz may be stored as 0x10 as well as 0x01, and the cable
 *   stops at 1000 Hz;
 * - lift-off is 1 mm (code 1) or 2 mm (code 2);
 * - sleep is written to 173 only; Lamzu does not keep a second timer at 183.
 * The 1K receiver 0xf50d was never tested and is left out.
 */
const VENDOR = 0x3554;
const CABLE = 0xf50f;
const RECEIVER = 0xf510;
const CID = 0x0b;

export const isLamzuAtlantis = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === VENDOR && (d.productId === CABLE || d.productId === RECEIVER);

/** Model ids from Lamzu's own configurator table. */
const MIDS: Record<number, string> = {
  1: "Atlantis OG V2",
  2: "Atlantis Mini",
  3: "Thorn",
  4: "Maya",
  5: "Paro",
  9: "Atlantis Nordic-R'lyeh",
};

const BASE = {
  sensor: "5",
  step: 50,
  max: 26000,
  lod: { 1: 1, 2: 2 },
  debounceMax: 15,
  sleepOnly: true,
} as const;

/**
 * The model for this connection. On the receiver the handshake (cid, mid)
 * names the mouse; null ids (no answer, the mouse asleep) keep the family name.
 */
export function lamzuModel(
  productId: number,
  productName: string,
  cid: number | null,
  mid: number | null,
): PulsarModel {
  if (productId === CABLE)
    return {
      ...BASE,
      name:
        productName.trim().toUpperCase() === "LAMZU MAYA"
          ? "Lamzu Maya"
          : "Lamzu Atlantis family",
      cable: true,
      rates: { 125: 0x08, 250: 0x04, 500: 0x02, 1000: 0x01 },
      rateAliases: { 0x10: 1000 },
    };
  const named = cid === CID && mid !== null ? MIDS[mid] : undefined;
  return {
    ...BASE,
    name: `Lamzu ${named ?? "Atlantis family"}`,
    rates: {
      125: 0x08,
      250: 0x04,
      500: 0x02,
      1000: 0x01,
      2000: 0x10,
      4000: 0x20,
    },
    fixedRate: true,
  };
}
