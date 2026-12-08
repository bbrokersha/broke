import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * 8BitDo Retro R8 Mouse through its 2.4 GHz receiver (2DC8:5206).
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/8bitdo/index.ts, src/drivers/8bitdo/hid.ts and docs/8bitdo-retro-r8.md.
 * There every read below was sent to an R8 N Edition, and polling, lift-off,
 * the active stage and a stage value were written, read back and restored.
 * Only the wire facts are used; BROKE itself has not checked the mouse.
 *
 * Wire: collection 0xFF00 / 0x01, unnumbered 64-byte output and input
 * reports. Mouse reads `01 06 <cmd> 01 [args]`; the receiver first answers
 * `21 06 <cmd> …` while it forwards the request, then the mouse answers
 * `01 06 <cmd> 11 <payload>` (only the acknowledgement comes while the mouse
 * sleeps). Writes are `01 06 <cmd> 04 <payload>`, confirmed by `… 14`. The
 * receiver's own link query is `06 03 0A 01` → `26 03 0A 11 [linked]`.
 *
 * Never sent: mouse ids 0x1E and 0x20 (they drop the mouse off the receiver)
 * and receiver classes other than the link read (06 04 erases flash, 06 07
 * resets it). Battery is not available through the receiver. Buttons,
 * macros, wheel and the stage count are not touched.
 */
export interface EightBitDoHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", l: (e: Report) => void): void;
  removeEventListener(type: "inputreport", l: (e: Report) => void): void;
}
type Report = { reportId: number; data: DataView };

type Ids = { vendorId: number | null; productId: number | null };
export const isEightBitDo = (d: Ids) =>
  d.vendorId === 0x2dc8 && d.productId === 0x5206;
export const eightBitDoInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff00 && c.usage === 0x01);

const CMD = {
  polling: 0x0d,
  active: 0x12,
  edition: 0x25,
  lod: 0x26,
  table: 0x28,
};
const EDITIONS: Record<number, string> = {
  0: "Xbox Edition",
  1: "N Edition",
  3: "C64 Edition",
  7: "Forest Edition",
  8: "GoW Edition",
};
export const EIGHTBITDO_DPI = { min: 50, max: 26000, step: 50 };
export const validEightBitDoDpi = (v: number) =>
  Number.isInteger(v) &&
  v >= EIGHTBITDO_DPI.min &&
  v <= EIGHTBITDO_DPI.max &&
  v % EIGHTBITDO_DPI.step === 0;

export type EightBitDoState = {
  edition: string | null;
  rates: number[];
  hertz: number;
  /** Enabled stages only. */
  stages: number[];
  /** From 1, among the enabled stages; null when the active slot is not one. */
  active: number | null;
  /** 1 lower, 2 higher; the heights are not documented. */
  lod: 1 | 2 | null;
};
export type EightBitDoChange =
  | { kind: "hertz"; value: number }
  | { kind: "active"; value: number }
  | { kind: "lod"; value: 1 | 2 }
  | { kind: "dpi"; stage: number; value: number };

const pause = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const le16 = (v: number) => [v & 255, v >> 8];

type Io = {
  /** The reply payload, or null when only silence or the acknowledgement came. */
  ask: (head: number[], body?: number[]) => Promise<Uint8Array | null>;
  retry: (
    pauseMs: number,
  ) => <T>(f: () => Promise<T | null>) => Promise<T | null>;
};

async function withEightBitDo<T>(
  device: EightBitDoHid,
  run: (io: Io) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isEightBitDo(device) || !eightBitDoInterface(device))
    throw new Error(
      "The receiver's settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The receiver is busy. Close 8BitDo Ultimate Software and try again.",
    );
  const ask = (head: number[], body: number[] = []) =>
    new Promise<Uint8Array | null>((resolve) => {
      const packet = new Uint8Array(64);
      packet.set([...head, ...body]);
      const want = head[0] === 0x06 ? 0x26 : head[0];
      const finish = (v: Uint8Array | null) => {
        clearTimeout(timer);
        device.removeEventListener("inputreport", listener);
        resolve(v);
      };
      const listener = (e: Report) => {
        const r = new Uint8Array(
          e.data.buffer,
          e.data.byteOffset,
          e.data.byteLength,
        );
        // The receiver's "forwarded" note (0x21) is not the answer.
        if (e.reportId !== 0 || r[0] === 0x21) return;
        if (r[0] !== want || r[1] !== head[1] || r[2] !== head[2]) return;
        if (!(r[3] & head[3])) return;
        finish(r.slice(4));
      };
      const timer = setTimeout(() => finish(null), timeout);
      device.addEventListener("inputreport", listener);
      device.sendReport(0, packet).catch(() => finish(null));
    });
  const retry =
    (pauseMs: number) =>
    async <R>(f: () => Promise<R | null>) => {
      for (let i = 0; i < 3; i++) {
        if (i) await pause(pauseMs);
        const v = await f();
        if (v !== null) return v;
      }
      return null;
    };
  await device.open();
  try {
    return await run({ ask, retry });
  } finally {
    await device.close().catch(() => {});
  }
}

const read = (io: Io, cmd: number, args: number[] = []) =>
  io.ask([0x01, 0x06, cmd, 0x01], args);
const asleep = () =>
  new Error("The mouse did not answer. Move it to wake it and read again.");

type Table = { axis: number; mask: number; slots: number[] };
type Raw = {
  state: EightBitDoState;
  tables: [Table, Table];
  enabled: number[];
  activeSlot: number;
  polling: { count: number; slots: number[]; rates: number[] };
};

async function readAll(io: Io, pauseMs: number): Promise<Raw> {
  const link = await io.ask([0x06, 0x03, 0x0a, 0x01]);
  if (!link)
    throw new Error(
      "The receiver did not answer. Unplug it, plug it back in and read again.",
    );
  if (link[0] !== 1)
    throw new Error(
      "The receiver is connected but the mouse is asleep or off. Move it and read again.",
    );
  const again = io.retry(pauseMs);
  const active = await again(async () => {
    const p = await read(io, CMD.active);
    return p && p[0] && p[1] < p[0] && u16(p, 2) ? p : null;
  });
  const table = (axis: number) =>
    again(async () => {
      const p = await read(io, CMD.table, [axis]);
      return p && p.length >= 14 && p[0] === axis
        ? {
            axis,
            mask: p[1],
            slots: Array.from({ length: 6 }, (_, i) => u16(p, 2 + i * 2)),
          }
        : null;
    });
  const x = await table(0);
  const y = await table(1);
  const polling = await again(async () => {
    const p = await read(io, CMD.polling);
    if (!p) return null;
    const slots = Array.from({ length: 6 }, (_, i) => u16(p, 4 + i * 2));
    const rates = slots.slice(0, p[0]).filter((v) => v > 0);
    return rates[p[1]] ? { count: p[0], index: p[1], slots, rates } : null;
  });
  if (!active || !x || !y || !polling) throw asleep();
  const lodRaw = await again(async () => {
    const p = await read(io, CMD.lod);
    return p && (p[0] === 1 || p[0] === 2) ? (p[0] as 1 | 2) : null;
  });
  const edition = await read(io, CMD.edition);
  const enabled = x.slots
    .map((v, i) => (v > 0 && x.mask & (1 << i) ? i : -1))
    .filter((i) => i >= 0);
  return {
    state: {
      edition: edition ? (EDITIONS[edition[3]] ?? null) : null,
      rates: polling.rates,
      hertz: polling.rates[polling.index],
      stages: enabled.map((i) => x.slots[i]),
      active: enabled.includes(active[1])
        ? enabled.indexOf(active[1]) + 1
        : null,
      lod: lodRaw,
    },
    tables: [x, y],
    enabled,
    activeSlot: active[1],
    polling,
  };
}

export const readEightBitDo = (
  device: EightBitDoHid,
  timeout = 1000,
  pauseMs = 100,
) =>
  withEightBitDo(
    device,
    async (io) => (await readAll(io, pauseMs)).state,
    timeout,
  );

function check(change: EightBitDoChange, s: EightBitDoState) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  if (change.kind === "hertz" && !s.rates.includes(change.value))
    fail(`The mouse offers ${s.rates.join(", ")} Hz.`);
  if (change.kind === "lod" && change.value !== 1 && change.value !== 2)
    fail("Lift-off is level 1 or 2.");
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!s.stages[stage - 1])
      fail(`The mouse has ${s.stages.length} DPI stages.`);
  }
  if (change.kind === "dpi" && !validEightBitDoDpi(change.value))
    fail("DPI is 50 to 26000 in steps of 50.");
}

/** Fresh read, the vendor tool's write(s), full read back. */
export const applyEightBitDo = (
  device: EightBitDoHid,
  change: EightBitDoChange,
  timeout = 1000,
  pauseMs = 100,
): Promise<EightBitDoState> =>
  withEightBitDo(
    device,
    async (io) => {
      const raw = await readAll(io, pauseMs);
      check(change, raw.state);
      const write = async (cmd: number, body: number[]) => {
        if (!(await io.ask([0x01, 0x06, cmd, 0x04], body)))
          throw new Error(
            "The mouse did not confirm the change. Read again before retrying.",
          );
      };
      if (change.kind === "hertz") {
        const p = raw.polling;
        await write(CMD.polling, [
          p.count,
          p.rates.indexOf(change.value),
          0,
          0,
          0,
          0,
          ...p.slots.flatMap(le16),
        ]);
      } else if (change.kind === "lod") await write(CMD.lod, [change.value]);
      else if (change.kind === "active") {
        const slot = raw.enabled[change.value - 1];
        await write(CMD.active, [6, slot, ...le16(raw.tables[0].slots[slot])]);
      } else {
        const slot = raw.enabled[change.stage - 1];
        // X then Y, as the vendor tool writes them.
        for (const t of raw.tables) {
          const slots = [...t.slots];
          slots[slot] = change.value;
          await write(CMD.table, [
            t.axis,
            t.mask & 0x3f,
            ...slots.flatMap(le16),
          ]);
        }
        if (raw.activeSlot === slot)
          await write(CMD.active, [6, slot, ...le16(change.value)]);
      }
      const after = (await readAll(io, pauseMs)).state;
      const held =
        change.kind === "dpi"
          ? after.stages[change.stage - 1] === change.value
          : after[change.kind] === change.value;
      if (!held) throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
