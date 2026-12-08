import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * AULA MINI 60 HE PRO by cable: a magnetic (Hall effect) keyboard on a Sonix
 * MCU with the vendor's "HFD" firmware, not QMK or VIA. 0C45:80A2 or 80B2.
 *
 * Source, read 2026-12-08 as text: cvanelteren/OpenAula (GPL-3.0, fc3a920)
 * docs/PROTOCOL.md, STATUS.md, HE_ALGORITHM.md, tools/aula.py and
 * webapp/app.js, rebuilt from the vendor's web SDK and its firmware. There
 * every read below and the lighting write ran on the keyboard; the polling
 * and actuation writes are decoded from the SDK and the firmware's command
 * table. So BROKE accepts a write only when the block read back afterwards
 * holds it. Code here is BROKE's own; BROKE has not been run on this board.
 *
 * Output report 0, 32 bytes: AA cmd length addrLo addrHi 0 last 0, then 24
 * bytes. The answer is an input report 55 cmd …, data from byte 8. Blocks
 * longer than 24 bytes go in chunks, the address moving by 24; every chunk
 * is answered. No answer in 500 ms: send again, three times at most.
 *
 * Magnetic quirks kept from the source:
 * - The actuation block (1008 bytes) is 126 slots × 8 bytes: axis type,
 *   flags (bit 1 rapid trigger), actuation, press and release sensitivity,
 *   each a little-endian u16 in 0.01 mm. 0 means the firmware default; the
 *   firmware treats actuation 0 as 1.50 mm.
 * - The block is written whole, so it is read first and only the 61 slots
 *   of real keys are changed; a slot with axis type 0 gets 1, as the source
 *   does. The firmware clamps very small sensitivities (0.10 mm, or
 *   0.06 mm in its fast mode).
 * - Ranges are the source's: 0.10–4.00 mm in 0.05 mm steps.
 * The 2.4 GHz receiver (0C45:FEFE) is a generic id and is left out, as are
 * the flash (79) and factory reset (15) commands.
 */
export interface AulaHeHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}

const VENDOR = 0x0c45;
const PRODUCTS = [0x80a2, 0x80b2];
const CMD = {
  info: 16,
  gameMode: 17,
  led: 19,
  rt: 23,
  setGameMode: 33,
  setLed: 35,
  setRt: 39,
} as const;
const SIZE = { info: 56, gameMode: 64, led: 16, rt: 1008 } as const;
const CHUNK = 24;
const SLOT = 8;

/** Rate codes 1–7 of the game-mode block. */
export const AULA_HE_RATES = [125, 250, 500, 1000, 2000, 4000, 8000];
/** Effects the source names; the colour is the effect's main colour. */
export const AULA_HE_EFFECTS: { mode: number; name: string }[] = [
  { mode: 1, name: "Static" },
  { mode: 12, name: "Breathing" },
];
/** 0.01 mm. */
export const AULA_HE_TRAVEL = { min: 10, max: 400, step: 5 };
export const AULA_HE_DEFAULT_ACTUATION = 150;
/** Slots of the 61 keys, from the source's KEYMAP.md layout. */
export const AULA_HE_KEYS = [
  0, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 92, 32, 33, 34, 35, 36, 37,
  38, 39, 40, 41, 42, 43, 44, 60, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58,
  59, 76, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 80, 81, 82, 83, 84,
  85, 86, 87,
];

type Ids = { vendorId: number | null; productId: number | null };
export const isAulaHe = (d: Ids) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  PRODUCTS.includes(d.productId);
/** The 0xFF68 vendor collection. */
export const aulaHeInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff68);

export type AulaHeState = {
  firmware: string;
  hertz: number | null;
  effect: number;
  color: [number, number, number];
  /** 0.01 mm; 0 = firmware default; null when the keys differ. */
  actuation: number | null;
  rapidTrigger: boolean | null;
  press: number | null;
  release: number | null;
};
export type AulaHeChange =
  | { kind: "hertz"; value: number }
  | { kind: "lighting"; effect: number; color: [number, number, number] }
  | { kind: "actuation"; value: number }
  | { kind: "rapidTrigger"; on: boolean; press: number; release: number }
  | { kind: "default" };

type Request = (
  cmd: number,
  size: number,
  data?: Uint8Array,
) => Promise<Uint8Array>;

async function withHe<T>(
  device: AulaHeHid,
  run: (request: Request) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isAulaHe(device) || !aulaHeInterface(device))
    throw new Error(
      "The AULA settings interface is unavailable. Connect the keyboard by cable.",
    );
  if (!(await released(device)))
    throw new Error(
      "The keyboard connection is busy. Close the AULA web driver and try again.",
    );
  let waiting: { cmd: number; done: (r: Uint8Array) => void } | null = null;
  const input = (e: Event) => {
    const view = (e as Event & { data: DataView }).data;
    const r = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    if (waiting && r[0] === 0x55 && r[1] === waiting.cmd) {
      const w = waiting;
      waiting = null;
      w.done(r.slice());
    }
  };
  const once = (cmd: number, packet: Uint8Array) =>
    new Promise<Uint8Array | null>((resolve) => {
      const timer = setTimeout(() => {
        waiting = null;
        resolve(null);
      }, timeout);
      waiting = {
        cmd,
        done: (r) => {
          clearTimeout(timer);
          resolve(r);
        },
      };
      device.sendReport(0, packet).catch(() => {
        clearTimeout(timer);
        waiting = null;
        resolve(null);
      });
    });
  const request: Request = async (cmd, size, data) => {
    const out = new Uint8Array(size);
    const chunks = Math.ceil(size / CHUNK);
    for (let i = 0; i < chunks; i++) {
      const addr = i * CHUNK;
      const last = i === chunks - 1;
      const packet = new Uint8Array(32);
      packet.set([
        0xaa,
        cmd,
        last ? size - addr : CHUNK,
        addr & 0xff,
        addr >> 8,
        0,
        last ? 1 : 0,
      ]);
      if (data) packet.set(data.subarray(addr, addr + CHUNK), 8);
      let r: Uint8Array | null = null;
      for (let attempt = 0; attempt < 3 && !r; attempt++)
        r = await once(cmd, packet);
      if (!r)
        throw new Error(
          "The keyboard did not answer. Connect it by cable and try again.",
        );
      out.set(r.subarray(8, 8 + Math.min(CHUNK, size - addr)), addr);
    }
    return out;
  };
  await device.open();
  device.addEventListener("inputreport", input);
  try {
    return await run(request);
  } finally {
    device.removeEventListener("inputreport", input);
    await device.close().catch(() => {});
  }
}

const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const same = <V>(values: V[]) =>
  values.every((v) => v === values[0]) ? values[0] : null;

async function readState(request: Request): Promise<AulaHeState> {
  const info = await request(CMD.info, SIZE.info);
  const game = await request(CMD.gameMode, SIZE.gameMode);
  const led = await request(CMD.led, SIZE.led);
  const rt = await request(CMD.rt, SIZE.rt);
  const keys = AULA_HE_KEYS.map((k) => k * SLOT);
  return {
    firmware: (
      ((info[8] & 0x0f) + (info[8] >> 4) * 10 + info[9] * 100) /
      100
    ).toFixed(2),
    hertz: AULA_HE_RATES[game[5] - 1] ?? null,
    effect: led[0],
    color: [led[1], led[2], led[3]],
    actuation: same(keys.map((o) => u16(rt, o + 2))),
    rapidTrigger: same(keys.map((o) => (rt[o + 1] & 2) !== 0)),
    press: same(keys.map((o) => u16(rt, o + 4))),
    release: same(keys.map((o) => u16(rt, o + 6))),
  };
}

export const readAulaHe = (device: AulaHeHid, timeout = 500) =>
  withHe(device, readState, timeout);

const travel = (v: number) =>
  Number.isInteger(v) &&
  v >= AULA_HE_TRAVEL.min &&
  v <= AULA_HE_TRAVEL.max &&
  v % AULA_HE_TRAVEL.step === 0;

function check(change: AulaHeChange) {
  if (change.kind === "hertz" && !AULA_HE_RATES.includes(change.value))
    throw new Error("This polling rate is not offered.");
  if (change.kind === "lighting") {
    if (!AULA_HE_EFFECTS.some((e) => e.mode === change.effect))
      throw new Error("This effect is not offered.");
    if (change.color.some((c) => !Number.isInteger(c) || c < 0 || c > 255))
      throw new Error("A colour channel is 0 to 255.");
  }
  if (change.kind === "actuation" && !travel(change.value))
    throw new Error("Actuation is 0.10 to 4.00 mm in 0.05 mm steps.");
  if (
    change.kind === "rapidTrigger" &&
    (!travel(change.press) || !travel(change.release))
  )
    throw new Error("Sensitivity is 0.10 to 4.00 mm in 0.05 mm steps.");
}

const put16 = (b: Uint8Array, at: number, v: number) => {
  b[at] = v & 0xff;
  b[at + 1] = v >> 8;
};

/** One change, the block written whole, then read again: same bytes. */
export const applyAulaHe = (
  device: AulaHeHid,
  change: AulaHeChange,
  timeout = 500,
) =>
  withHe(
    device,
    async (request) => {
      check(change);
      if (change.kind === "hertz") {
        // Only the rate byte is compared: the rest of this block is status.
        const block = await request(CMD.gameMode, SIZE.gameMode);
        const code = AULA_HE_RATES.indexOf(change.value) + 1;
        block[5] = code;
        await request(CMD.setGameMode, SIZE.gameMode, block);
        if ((await request(CMD.gameMode, SIZE.gameMode))[5] !== code)
          throw new Error(
            "The keyboard did not confirm the change. Read it again before retrying.",
          );
      } else if (change.kind === "lighting") {
        const block = await request(CMD.led, SIZE.led);
        block.set([change.effect, ...change.color], 0);
        await request(CMD.setLed, SIZE.led, block);
        const after = await request(CMD.led, SIZE.led);
        if (after.subarray(0, 4).some((v, i) => v !== block[i]))
          throw new Error(
            "The keyboard did not confirm the change. Read it again before retrying.",
          );
      } else {
        const block =
          change.kind === "default"
            ? new Uint8Array(SIZE.rt)
            : await request(CMD.rt, SIZE.rt);
        if (change.kind !== "default")
          for (const k of AULA_HE_KEYS) {
            const o = k * SLOT;
            if (!block[o]) block[o] = 1;
            if (change.kind === "actuation") put16(block, o + 2, change.value);
            else {
              block[o + 1] = (block[o + 1] & ~2) | (change.on ? 2 : 0);
              put16(block, o + 4, change.press);
              put16(block, o + 6, change.release);
            }
          }
        await request(CMD.setRt, SIZE.rt, block);
        const after = await request(CMD.rt, SIZE.rt);
        if (after.some((v, i) => v !== block[i]))
          throw new Error(
            "The keyboard did not confirm the change. Read it again before retrying.",
          );
      }
      return readState(request);
    },
    timeout,
  );
