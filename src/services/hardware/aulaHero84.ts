import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * AULA HERO84 HE (magnetic, ByteTech platform, VID 0x372E) by cable.
 *
 * Source, read 2026-12-08 as text: shizunavn/OpenAula (Apache-2.0, 87446a8)
 * docs/hero84-verification.md, src/keyboard/registry/models/hero84.board.ts,
 * src/protocol/hero68/codec.ts, commands.ts, webhid.ts and
 * src/app/hooks/useDeviceSettings.ts. The commands come from AULA's own web
 * driver ("HERO 84 HE"); that project ran none of them on a HERO84, and
 * neither has BROKE. So every write is read back and must match.
 *
 * Report 9 on the 0xFF60 / 0x61 collection (the same usage VIA uses), 63
 * bytes without the id: cmd zone 0 total sequence length data… checksum.
 * The checksum is 0xFF minus the low byte of 9 plus bytes 0–61. The answer
 * is input report 9 with the same command and zone, data from byte 6; an
 * answer with a wrong checksum is ignored.
 *
 * Quirks kept from the source:
 * - The model is told by its six-byte UUID (82 / zone 1), not by the
 *   product id: only 11 00 00 00 00 05 and 12 00 00 00 00 15 are taken.
 * - Windows key lock (21), Mac mode (17), magnetic debounce (24) and
 *   automatic calibration (25): read with 84, written with 04, one byte.
 * - Polling (84 / 0x17, levels 0–6 = 125…8000 Hz) is read only: AULA's
 *   driver has no write for this board.
 * Actuation and rapid trigger are left out: the travel unit is unproven.
 */
export interface AulaHero84Hid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}

const VENDOR = 0x372e;
const PRODUCTS = [0x103e, 0x1000, 0x106c];
const REPORT = 9;
const UUIDS = ["11 00 00 00 00 05", "12 00 00 00 00 15"];
const RATES = [125, 250, 500, 1000, 2000, 4000, 8000];
const ZONE = { mac: 17, winLock: 21, debounce: 24, autoCalibration: 25 };
export type AulaHero84Toggle = keyof typeof ZONE;

type Ids = { vendorId: number | null; productId: number | null };
export const isAulaHero84 = (d: Ids) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  PRODUCTS.includes(d.productId);
export const aulaHero84Interface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff60 && c.usage === 0x61);

export type AulaHero84State = {
  hertz: number | null;
} & Record<AulaHero84Toggle, boolean>;
export type AulaHero84Change = { kind: AulaHero84Toggle; value: boolean };

const sum = (b: Uint8Array) =>
  (0xff - ((REPORT + b.reduce((a, v) => a + v, 0)) & 0xff)) & 0xff;

type Request = (
  cmd: number,
  zone: number,
  data?: number[],
) => Promise<Uint8Array>;

async function withHero84<T>(
  device: AulaHero84Hid,
  run: (request: Request) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isAulaHero84(device) || !aulaHero84Interface(device))
    throw new Error(
      "The AULA settings interface is unavailable. Connect the HERO84 by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The keyboard connection is busy. Close the AULA web driver and try again.",
    );
  let waiting: {
    cmd: number;
    zone: number;
    done: (r: Uint8Array) => void;
  } | null = null;
  const input = (e: Event) => {
    const ev = e as Event & { reportId: number; data: DataView };
    const r = new Uint8Array(
      ev.data.buffer,
      ev.data.byteOffset,
      ev.data.byteLength,
    );
    if (
      ev.reportId !== REPORT ||
      r.length !== 63 ||
      r[62] !== sum(r.subarray(0, 62)) ||
      !waiting ||
      r[0] !== waiting.cmd ||
      r[1] !== waiting.zone
    )
      return;
    const w = waiting;
    waiting = null;
    w.done(r.slice());
  };
  const request: Request = (cmd, zone, data = []) =>
    new Promise((resolve, reject) => {
      const packet = new Uint8Array(63);
      packet.set([cmd, zone, 0, 1, 0, data.length, ...data]);
      packet[62] = sum(packet.subarray(0, 62));
      const timer = setTimeout(() => {
        waiting = null;
        reject(
          new Error(
            "The keyboard did not answer. Connect it by cable and try again.",
          ),
        );
      }, timeout);
      waiting = {
        cmd,
        zone,
        done: (r) => {
          clearTimeout(timer);
          resolve(r.subarray(6));
        },
      };
      device.sendReport(REPORT, packet).catch((e) => {
        clearTimeout(timer);
        waiting = null;
        reject(e);
      });
    });
  await device.open();
  device.addEventListener("inputreport", input);
  try {
    const uuid = Array.from((await request(0x82, 1)).subarray(0, 6))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join(" ");
    if (!UUIDS.includes(uuid))
      throw new Error(
        "This keyboard is not a HERO84 BROKE knows. Nothing was changed.",
      );
    return await run(request);
  } finally {
    device.removeEventListener("inputreport", input);
    await device.close().catch(() => {});
  }
}

async function readState(request: Request): Promise<AulaHero84State> {
  const level = (await request(0x84, 0x17, [0]))[0];
  const flag = async (zone: number) =>
    (await request(0x84, zone, [0]))[0] !== 0;
  return {
    hertz: RATES[level] ?? null,
    mac: await flag(ZONE.mac),
    winLock: await flag(ZONE.winLock),
    debounce: await flag(ZONE.debounce),
    autoCalibration: await flag(ZONE.autoCalibration),
  };
}

export const readAulaHero84 = (device: AulaHero84Hid, timeout = 1200) =>
  withHero84(device, readState, timeout);

/** One switch, then everything is read again; the switch must show it. */
export const applyAulaHero84 = (
  device: AulaHero84Hid,
  change: AulaHero84Change,
  timeout = 1200,
) =>
  withHero84(
    device,
    async (request) => {
      if (!(change.kind in ZONE))
        throw new Error("This setting is not offered.");
      await readState(request);
      await request(0x04, ZONE[change.kind], [change.value ? 1 : 0]);
      const after = await readState(request);
      if (after[change.kind] !== change.value)
        throw new Error(
          "The keyboard did not confirm the change. Read it again before retrying.",
        );
      return after;
    },
    timeout,
  );
