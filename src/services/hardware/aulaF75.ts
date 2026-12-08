import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * AULA F75 by cable (SinoWealth "BYCOMBO4" platform, 258A:010C).
 *
 * Sources, read 2026-12-08 as text:
 * - livvaa/AulaToolkit (GPL-3.0, db2f419) src/main/protocols/g5kb.ts,
 *   g5kbDriver.ts and models/f75.ts: framing, the LED page and the effect
 *   table (from the vendor KB.ini LedOpt list).
 * - Dahuum/aula-studio (MIT, f27dd54) docs/TESTING.md and HARDWARE_SAFETY.md:
 *   on a wired F75 the identity read returned 03 00 00 00 00 CD, and a
 *   brightness write 6 → 5 → 6 on this page was read back exactly.
 * Code here is BROKE's own; BROKE has not been run on an F75.
 *
 * Feature report 6, 520 bytes with the id: 06 cmd sub 00 total index lenLo
 * lenHi, then up to 512 bytes. A read sends the header with cmd | 0x80 and
 * then reads the same report, which must echo cmd | 0x80. The firmware wants
 * about 20 ms between transfers.
 *
 * Quirks kept from the sources:
 * - Every keyboard of this family shares 258A:010C; a six-byte "password"
 *   (INFO, sub 1) names the model. Only the two F75 values are accepted.
 * - The LED page carries 5A A5 at 0x7E; a page without it is never written.
 * - Each effect has its own brightness (0–9) and speed (0–4) slot, in the
 *   order of the vendor table, not by effect number.
 * - Debounce and sleep bytes on the same page are left alone: another
 *   project (cloudglides) found them wrong and disabled them.
 * The 2.4 GHz receiver (3554:FA09) is left out: nobody has read it back.
 */
export interface AulaF75Hid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

const VENDOR = 0x258a;
const PRODUCT = 0x010c;
const REPORT = 6;
const SIZE = 0x207; // without the id
const INFO = 0x02;
const LED = 0x04;
const READ = 0x80;
const PAGE = 0x80;
const SIGNATURE = 0x7e;

/** Vendor order: index = slot on the LED page; hw = the effect byte. */
export const AULA_F75_EFFECTS: { name: string; hw: number }[] = [
  { name: "Fixed on", hw: 1 },
  { name: "Respire", hw: 3 },
  { name: "Rainbow", hw: 2 },
  { name: "Flash away", hw: 19 },
  { name: "Raindrops", hw: 15 },
  { name: "Rainbow wheel", hw: 13 },
  { name: "Ripples shining", hw: 20 },
  { name: "Stars twinkle", hw: 16 },
  { name: "Shadow disappear", hw: 18 },
  { name: "Retro snake", hw: 5 },
  { name: "Neon stream", hw: 7 },
  { name: "Reaction", hw: 17 },
  { name: "Sine wave", hw: 12 },
  { name: "Retinue scanning", hw: 8 },
  { name: "Rotating windmill", hw: 28 },
  { name: "Colorful waterfall", hw: 30 },
  { name: "Blossoming", hw: 14 },
  { name: "Rotating storm", hw: 29 },
  { name: "Off", hw: 0 },
];
export const AULA_F75_BRIGHTNESS = 9;
export const AULA_F75_SPEED = 4;
const IDENTITIES: Record<string, string> = {
  "03 00 00 00 00 cd": "AULA F75",
  "03 00 00 00 00 e1": "AULA F75 (wired edition)",
};

type Ids = { vendorId: number | null; productId: number | null };
export const isAulaF75 = (d: Ids) =>
  d.vendorId === VENDOR && d.productId === PRODUCT;
/** The 0xFF00 collection with feature report 6. */
export const aulaF75Interface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xff00 &&
      (c.featureReports ?? []).some((r) => r.reportId === REPORT),
  );

export type AulaF75State = {
  name: string;
  /** Slot in AULA_F75_EFFECTS. */
  effect: number;
  /** 0–9, of the current effect. */
  brightness: number;
  /** 0–4, of the current effect. */
  speed: number;
};
export type AulaF75Change =
  | { kind: "effect"; value: number }
  | { kind: "brightness"; value: number }
  | { kind: "speed"; value: number };

type Io = {
  read(cmd: number, sub: number, size: number): Promise<Uint8Array>;
  write(cmd: number, sub: number, data: Uint8Array): Promise<void>;
};

async function withF75<T>(
  device: AulaF75Hid,
  run: (io: Io, name: string) => Promise<T>,
  pause: number,
): Promise<T> {
  if (!isAulaF75(device) || !aulaF75Interface(device))
    throw new Error(
      "The AULA settings interface is unavailable. Connect the F75 by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The keyboard connection is busy. Close the AULA software and try again.",
    );
  const wait = () => new Promise((r) => setTimeout(r, pause));
  const header = (cmd: number, sub: number, size: number) => {
    const b = new Uint8Array(SIZE);
    b.set([cmd, sub, 0, 1, 0, size & 0xff, size >> 8]);
    return b;
  };
  const io: Io = {
    async read(cmd, sub, size) {
      await wait();
      await device.sendFeatureReport(REPORT, header(cmd | READ, sub, size));
      await wait();
      const view = await device.receiveFeatureReport(REPORT);
      const r = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      // Some systems put the report id in front, others do not.
      const at = r[0] === REPORT && r[1] === (cmd | READ) ? 1 : 0;
      if (r[at] !== (cmd | READ) || r.length < at + 7 + size)
        throw new Error(
          "The keyboard answered something else. Nothing was changed.",
        );
      return r.slice(at + 7, at + 7 + size);
    },
    async write(cmd, sub, data) {
      const b = header(cmd, sub, data.length);
      b.set(data, 7);
      await wait();
      await device.sendFeatureReport(REPORT, b);
    },
  };
  await device.open();
  try {
    const id = Array.from(await io.read(INFO, 1, 6))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join(" ");
    const name = IDENTITIES[id];
    if (!name)
      throw new Error(
        "This 258A:010C keyboard is not an F75 BROKE knows. Nothing was changed.",
      );
    return await run(io, name);
  } finally {
    await device.close().catch(() => {});
  }
}

async function page(io: Io) {
  const p = await io.read(LED, 0, PAGE);
  if (p[SIGNATURE] !== 0x5a || p[SIGNATURE + 1] !== 0xa5)
    throw new Error(
      "The keyboard sent an unexpected lighting page. Nothing was changed.",
    );
  return p;
}

function decode(p: Uint8Array, name: string): AulaF75State {
  const effect = AULA_F75_EFFECTS.findIndex((e) => e.hw === p[10]);
  if (effect < 0)
    throw new Error(
      "The keyboard reported an effect BROKE does not recognise. Nothing was changed.",
    );
  return {
    name,
    effect,
    brightness: p[0x3a + effect * 2],
    speed: p[0x3b + effect * 2] >> 4,
  };
}

const PAUSE = 20;

export const readAulaF75 = (device: AulaF75Hid, pause = PAUSE) =>
  withF75(device, async (io, name) => decode(await page(io), name), pause);

const within = (v: number, max: number) =>
  Number.isInteger(v) && v >= 0 && v <= max;

/** Read the page, change one value, write it, read it again: same bytes. */
export const applyAulaF75 = (
  device: AulaF75Hid,
  change: AulaF75Change,
  pause = PAUSE,
) =>
  withF75(
    device,
    async (io, name) => {
      const before = await page(io);
      const now = decode(before, name);
      const next = Uint8Array.from(before);
      if (change.kind === "effect") {
        if (!within(change.value, AULA_F75_EFFECTS.length - 1))
          throw new Error("This effect is not offered.");
        next[10] = AULA_F75_EFFECTS[change.value].hw;
      } else if (change.kind === "brightness") {
        if (!within(change.value, AULA_F75_BRIGHTNESS))
          throw new Error("Brightness is 0 to 9.");
        next[0x3a + now.effect * 2] = change.value;
      } else {
        if (!within(change.value, AULA_F75_SPEED))
          throw new Error("Speed is 0 to 4.");
        const at = 0x3b + now.effect * 2;
        next[at] = (change.value << 4) | (before[at] & 0x0f);
      }
      await io.write(LED, 0, next);
      const after = await page(io);
      if (after.some((v, i) => v !== next[i]))
        throw new Error(
          "The keyboard did not confirm the change. Read it again before retrying.",
        );
      return decode(after, name);
    },
    pause,
  );
