import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Dareu A950 PRO Mg through its TM265 2.4 GHz receiver (260D:1114).
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/dareu/index.ts, src/drivers/dareu/hid.ts and docs/dareu-a950-pro-mg.md.
 * There the receiver path was read and DPI, polling, the DPI indicator and
 * sleep were written and read back on a retail unit. Only the wire facts are
 * used; BROKE itself has not checked the mouse.
 *
 * Wire: collection 0xFF02 / 0x02, report 8, 16-byte bodies both ways. The
 * last byte is a checksum over report id + body. Command 3 asks whether the
 * mouse is linked, 4 is battery, 18/29 firmware, 8 reads up to ten memory
 * bytes (`08 00 hi lo len`), 7 writes up to ten (`07 00 hi lo len data`).
 * Each stored value is followed by its own checksum byte.
 *
 * Not sent: buttons, profiles, macros, firmware, reset and pairing (not
 * checked on hardware). The cable id 0x1117 is not claimed for the same reason.
 */
export interface DareuHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", l: (e: Report) => void): void;
  removeEventListener(type: "inputreport", l: (e: Report) => void): void;
}
type Report = { reportId: number; data: DataView };

type Ids = { vendorId: number | null; productId: number | null };
export const isDareu = (d: Ids) =>
  d.vendorId === 0x260d && d.productId === 0x1114;
export const dareuInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff02 && c.usage === 0x02);

const REPORT = 8;
const ADDR = {
  polling: 0,
  dpiHeader: 2,
  dpiStages: 12,
  led: 76,
  ledEnabled: 82,
  ledSleep: 173,
  sleepEnabled: 181,
  sleep: 183,
};
const RATES: [number, number][] = [
  [125, 8],
  [250, 4],
  [500, 2],
  [1000, 1],
  [2000, 16],
  [4000, 32],
];
export const DAREU_RATES = RATES.map(([hz]) => hz);
export const DAREU_DPI = { min: 100, max: 26000, step: 50 };
/** Seconds; 0 is never. Shared by mouse sleep and the DPI indicator. */
export const DAREU_SLEEP = [60, 180, 300, 600, 1200, 1800, 2400, 0];
export const DAREU_LED_MODES = ["Off", "Steady", "Breathing"] as const;

export const validDareuDpi = (v: number) =>
  Number.isInteger(v) &&
  v >= DAREU_DPI.min &&
  v <= DAREU_DPI.max &&
  (v - DAREU_DPI.min) % DAREU_DPI.step === 0;

/** The Jm checksum over every byte except the last slot. */
export function dareuChecksum(bytes: number[] | Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length - 1; i++) sum += bytes[i];
  return (sum < 55 ? 85 - sum : 341 - sum) & 255;
}
const sealed = (b: Uint8Array) => b[b.length - 1] === dareuChecksum(b);
const value = (v: number) => {
  const b = [v, 0];
  b[1] = dareuChecksum(b);
  return b;
};

/** The 16-byte body for report 8, checksum included. */
export function dareuFrame(cmd: number, rest: number[] = []): Uint8Array {
  const full = new Uint8Array(17);
  full[0] = REPORT;
  full[1] = cmd;
  full.set(rest, 2);
  full[16] = dareuChecksum(full);
  return full.slice(1);
}

export function dareuDpiId(dpi: number): number | null {
  if (!validDareuDpi(dpi)) return null;
  const i = dpi / 50 - 1;
  return i < 256 ? i : i < 512 ? (i - 256) | 0x4400 : (i - 512) | 0x8800;
}
export function dareuDpiFromId(id: number): number | null {
  const high = id >> 8;
  const i =
    high === 0
      ? id
      : high === 0x44
        ? 256 + (id & 255)
        : high === 0x88
          ? 512 + (id & 255)
          : -1;
  const dpi = 50 * (i + 1);
  return validDareuDpi(dpi) ? dpi : null;
}

export type DareuLed = { mode: 0 | 1 | 2; brightness: number; speed: number };
export type DareuState = {
  battery: number | null;
  charging: boolean;
  firmware: string | null;
  hertz: number;
  stages: number[];
  /** From 1. */
  active: number;
  led: DareuLed | null;
  ledSleep: number | null;
  sleep: number | null;
};
export type DareuChange =
  | { kind: "hertz"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "led"; value: DareuLed }
  | { kind: "ledSleep"; value: number }
  | { kind: "sleep"; value: number };

type Io = { ask: (body: Uint8Array) => Promise<Uint8Array> };

async function withDareu<T>(
  device: DareuHid,
  run: (io: Io) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isDareu(device) || !dareuInterface(device))
    throw new Error(
      "The receiver's settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The receiver is busy. Close the Dareu software and try again.",
    );
  const ask = (body: Uint8Array) =>
    new Promise<Uint8Array>((resolve, reject) => {
      const finish = (v: Uint8Array | null) => {
        clearTimeout(timer);
        device.removeEventListener("inputreport", listener);
        if (v) resolve(v);
        else reject(new Error("The receiver did not answer. Read again."));
      };
      const listener = (e: Report) => {
        if (e.reportId !== REPORT) return;
        const r = new Uint8Array(
          e.data.buffer.slice(
            e.data.byteOffset,
            e.data.byteOffset + e.data.byteLength,
          ),
        );
        // 10 is an unsolicited event; reads must echo address and length.
        if (r.length !== 16 || r[0] === 10 || r[0] !== body[0]) return;
        if (
          body[0] === 8 &&
          (r[2] !== body[2] || r[3] !== body[3] || r[4] !== body[4])
        )
          return;
        finish(r);
      };
      const timer = setTimeout(() => finish(null), timeout);
      device.addEventListener("inputreport", listener);
      device.sendReport(REPORT, body).catch(() => finish(null));
    });
  await device.open();
  try {
    return await run({ ask });
  } finally {
    await device.close().catch(() => {});
  }
}

async function readMemory(io: Io, address: number, length: number) {
  const out = new Uint8Array(length);
  for (let off = 0; off < length; off += 10) {
    const n = Math.min(10, length - off);
    const a = address + off;
    const r = await io.ask(dareuFrame(8, [0, a >> 8, a & 255, n]));
    out.set(r.slice(5, 5 + n), off);
  }
  return out;
}
async function writeMemory(io: Io, address: number, data: number[]) {
  // Each command 7 is acknowledged before the next goes out.
  for (let off = 0; off < data.length; off += 10) {
    const chunk = data.slice(off, off + 10);
    const a = address + off;
    await io.ask(dareuFrame(7, [0, a >> 8, a & 255, chunk.length, ...chunk]));
  }
}
const one = async (io: Io, address: number) => {
  const b = await readMemory(io, address, 2);
  return sealed(b) ? b[0] : null;
};

async function readAll(io: Io): Promise<DareuState> {
  const link = await io.ask(dareuFrame(3));
  if (link[5] !== 1)
    throw new Error(
      "The mouse is asleep or not paired to this receiver. Move it and read again.",
    );
  const rateId = await one(io, ADDR.polling);
  const hertz = RATES.find(([, id]) => id === rateId)?.[0];
  const header = await readMemory(io, ADDR.dpiHeader, 4);
  if (!hertz || !sealed(header.slice(0, 2)) || !sealed(header.slice(2, 4)))
    throw new Error("The mouse sent settings BROKE cannot read.");
  const [count, , activeSlot] = header;
  if (count < 1 || count > 5 || activeSlot >= count)
    throw new Error("The mouse sent settings BROKE cannot read.");
  const raw = await readMemory(io, ADDR.dpiStages, count * 4);
  const stages: number[] = [];
  for (let s = 0; s < count; s++) {
    const r = raw.slice(s * 4, s * 4 + 4);
    const dpi = sealed(r) ? dareuDpiFromId(r[0] | (r[2] << 8)) : null;
    if (dpi === null)
      throw new Error("The mouse sent settings BROKE cannot read.");
    stages.push(dpi);
  }

  const battery = await io
    .ask(dareuFrame(4))
    .then((r) => (r[5] <= 100 ? r : null))
    .catch(() => null);
  const fw = await io.ask(dareuFrame(18)).catch(() => null);
  const led = await readMemory(io, ADDR.led, 8)
    .then((b): DareuLed | null => {
      for (let o = 0; o < 8; o += 2)
        if (!sealed(b.slice(o, o + 2))) return null;
      const mode = b[6] === 0 ? 0 : b[0] === 1 || b[0] === 2 ? b[0] : null;
      const brightness = Math.round((b[2] * 10) / 255);
      if (mode === null || brightness < 1 || brightness > 10) return null;
      if (b[4] < 1 || b[4] > 5) return null;
      return { mode: mode as 0 | 1 | 2, brightness, speed: b[4] };
    })
    .catch(() => null);
  const seconds = (v: number | null) =>
    v !== null && DAREU_SLEEP.includes(v * 10) ? v * 10 : null;
  const ledSleep = await one(io, ADDR.ledSleep)
    .then(seconds)
    .catch(() => null);
  const sleep = await one(io, ADDR.sleepEnabled)
    .then(async (on) =>
      on === 0
        ? 0
        : on === 1
          ? seconds(await one(io, ADDR.sleep)) || null
          : null,
    )
    .catch(() => null);
  return {
    battery: battery ? battery[5] : null,
    charging: !!battery && (battery[6] === 1 || battery[6] === 2),
    firmware: fw
      ? `${fw[5].toString(16).toUpperCase()}.${fw[6].toString(16).padStart(2, "0").toUpperCase()}`
      : null,
    hertz,
    stages,
    active: activeSlot + 1,
    led,
    ledSleep,
    sleep,
  };
}

export const readDareu = (device: DareuHid, timeout = 800) =>
  withDareu(device, readAll, timeout);

function check(change: DareuChange, s: DareuState) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  if (change.kind === "hertz" && !DAREU_RATES.includes(change.value))
    fail(`The receiver offers ${DAREU_RATES.join(", ")} Hz.`);
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!Number.isInteger(stage) || stage < 1 || stage > s.stages.length)
      fail(`The mouse has ${s.stages.length} DPI stages.`);
  }
  if (change.kind === "dpi" && !validDareuDpi(change.value))
    fail("DPI is 100 to 26000 in steps of 50.");
  if (change.kind === "led") {
    const { mode, brightness, speed } = change.value;
    if (s.led === null) fail("The mouse did not report its DPI indicator.");
    if (![0, 1, 2].includes(mode)) fail("Unknown indicator mode.");
    if (!Number.isInteger(brightness) || brightness < 1 || brightness > 10)
      fail("Brightness is 1 to 10.");
    if (!Number.isInteger(speed) || speed < 1 || speed > 5)
      fail("Speed is 1 to 5.");
  }
  if (change.kind === "ledSleep" || change.kind === "sleep") {
    if (s[change.kind] === null) fail("The mouse did not report this timer.");
    if (!DAREU_SLEEP.includes(change.value)) fail("Unknown timeout.");
  }
}

/** Fresh read, the vendor panel's writes, full read back. */
export const applyDareu = (
  device: DareuHid,
  change: DareuChange,
  timeout = 800,
): Promise<DareuState> =>
  withDareu(
    device,
    async (io) => {
      const before = await readAll(io);
      check(change, before);
      if (change.kind === "hertz") {
        const id = RATES.find(([hz]) => hz === change.value)![1];
        await writeMemory(io, ADDR.polling, value(id));
      } else if (change.kind === "active") {
        await writeMemory(io, ADDR.dpiHeader + 2, value(change.value - 1));
      } else if (change.kind === "dpi") {
        const id = dareuDpiId(change.value)!;
        const rec = [id & 255, id & 255, id >> 8, 0];
        rec[3] = dareuChecksum(rec);
        await writeMemory(io, ADDR.dpiStages + (change.stage - 1) * 4, rec);
      } else if (change.kind === "led") {
        const { mode, brightness, speed } = change.value;
        // Enable must land before the effect, as in the vendor panel.
        await writeMemory(io, ADDR.ledEnabled, value(mode ? 1 : 0));
        if (mode) {
          await writeMemory(io, ADDR.led, value(mode));
          await writeMemory(
            io,
            ADDR.led + 2,
            value(Math.floor((255 * brightness) / 10)),
          );
          await writeMemory(io, ADDR.led + 4, value(speed));
        }
      } else if (change.kind === "ledSleep") {
        await writeMemory(io, ADDR.ledSleep, value(change.value / 10));
      } else {
        await writeMemory(io, ADDR.sleepEnabled, value(change.value ? 1 : 0));
        if (change.value)
          await writeMemory(io, ADDR.sleep, value(change.value / 10));
      }
      const after = await readAll(io);
      const held =
        change.kind === "dpi"
          ? after.stages[change.stage - 1] === change.value
          : change.kind === "led"
            ? !!after.led &&
              after.led.mode === change.value.mode &&
              (change.value.mode === 0 ||
                (after.led.brightness === change.value.brightness &&
                  after.led.speed === change.value.speed))
            : after[change.kind] === change.value;
      if (!held) throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
