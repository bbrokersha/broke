import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * VAXEE wireless mice (E1, NP-01S, XE, AX, Sora and their receivers).
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * docs/vaxee-testing.md, src/vaxee/index.ts and src/drivers/vaxee/hid.ts,
 * which follow the public VAXEE Control Center 3.6. Only the wire facts are
 * used; the code here is BROKE's own. OpenMouse checked an E1 Wireless on
 * cable and on the 4K receiver; BROKE has not been checked on any VAXEE.
 *
 * Feature report 0x0E on the FF05:0001 collection, 63 bytes:
 * [0xA5, command, 1 read | 2 write, length, data…]. The reply to a read is
 * [0xA5, command, 1, length, data…]; some platforms put the report id first.
 * The vendor page waits 100 ms between sending and reading.
 *
 * Not sent: profiles, buttons, the extra 3954 DPI and 8 kHz options.
 */
export interface VaxeeHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

const VENDOR = 0x3057;
const REPORT = 0x0e;
const SIZE = 63;
const PRODUCTS = new Set([
  0x0005, 0x1001, 0x1002, 0x1003, 0x1004, 0x1005, 0x1006, 0x1007, 0x1008,
  0x1009, 0x1010, 0x1011, 0x1012, 0x1013, 0x1014, 0x1015, 0x2001, 0x2002,
]);
const RECEIVERS = new Set([0x0005, 0x1001, 0x1002, 0x2001, 0x2002]);
/** Receivers that carry 2000 and 4000 Hz. */
const FAST = new Set([0x1002, 0x2001, 0x2002]);
/** Mode and motion sync in two bytes instead of one combined code. */
const TWO_BYTE_TRACKING = new Set([0x2002, 0x1014, 0x1015]);
/** The mouse model, as the mouse (not the receiver) reports it. */
const NAMES: Record<number, string> = {
  0x1003: "XE Wireless",
  0x1004: "NP-01S Wireless",
  0x1005: "AX Wireless",
  0x1006: "NP-01 Wireless",
  0x1007: "XE-S Wireless",
  0x1008: "XE-S-L Wireless",
  0x1009: "x Ninjutso Sora",
  0x1010: "E1 Wireless",
  0x1011: "NP-01S V2 Wireless",
  0x1012: "XE V2 Wireless",
  0x1013: "NP-01S Ergo Wireless",
  0x1014: "NP-01S V3 Wireless",
  0x1015: "NP-01 Ergo Wireless",
};

const CMD = {
  firmware: 0x01,
  stage: 0x02,
  dpi: 0x04,
  clickLatency: 0x05,
  polling: 0x07,
  tracking: 0x08,
  lod: 0x09,
  mouse: 0x0a,
  battery: 0x0b,
  charging: 0x10,
  trajectory: 0x13,
} as const;

type Ids = { vendorId: number | null; productId: number | null };
export const isVaxee = (d: Ids) =>
  d.vendorId === VENDOR && d.productId !== null && PRODUCTS.has(d.productId);
export const vaxeeReceiver = (d: Ids) =>
  d.productId !== null && RECEIVERS.has(d.productId);
export const vaxeeInterface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xff05 &&
      c.usage === 1 &&
      (!c.featureReports ||
        c.featureReports.some((r) => r.reportId === REPORT)),
  );

export const VAXEE_STAGES = 4;
export const validVaxeeDpi = (v: number) =>
  Number.isInteger(v) && v >= 100 && v <= 26000 && v % 50 === 0;
/** Click latency in ms, in the order of the mouse's codes 1–5. */
const CLICK_CODES = [2, 3, 4, 8, 0];
export const VAXEE_CLICK = [...CLICK_CODES].sort((a, b) => a - b);
const RATE_CODES = [0, 500, 1000, 2000, 4000, 8000];
export const vaxeeRates = (d: Ids) =>
  d.productId !== null && FAST.has(d.productId)
    ? [500, 1000, 2000, 4000]
    : [500, 1000];

export type VaxeeState = {
  name: string;
  receiver: boolean;
  firmware: string;
  battery: number | null;
  charging: boolean;
  /** Zero-based. */
  active: number;
  stages: number[];
  hertz: number;
  rates: number[];
  lod: "low" | "high";
  clickMs: number | null;
  /** Competitive (true) or Standard tracking; null when unreadable. */
  competitive: boolean | null;
  motionSync: boolean | null;
  /** Stable (true) or Smooth trajectory; null when unreadable. */
  stable: boolean | null;
};
export type VaxeeChange =
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "stage" | "hertz" | "clickMs"; value: number }
  | { kind: "lod"; value: "low" | "high" }
  | { kind: "competitive" | "motionSync" | "stable"; value: boolean };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Link = {
  read: (command: number, length: number, args?: number[]) => Promise<number[]>;
  write: (command: number, args: number[]) => Promise<void>;
};

function frame(
  command: number,
  length: number,
  args: number[],
  write: boolean,
) {
  const f = new Uint8Array(SIZE);
  f.set([0xa5, command, write ? 2 : 1, length, ...args]);
  return f;
}

/** The data of a read reply, with or without a leading report id. */
export function vaxeeData(view: DataView, command: number, need: number) {
  const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const o = b[0] === REPORT && b[1] === 0xa5 ? 1 : 0;
  if (b[o] !== 0xa5 || b[o + 1] !== command || b[o + 2] !== 1)
    throw new Error("The mouse answered another request.");
  const n = b[o + 3];
  if (n < need || b.length < o + 4 + n)
    throw new Error("The mouse sent a short reply.");
  return Array.from(b.subarray(o + 4, o + 4 + n));
}

async function withVaxee<T>(
  device: VaxeeHid,
  run: (link: Link) => Promise<T>,
  pause: number,
): Promise<T> {
  if (!isVaxee(device) || !vaxeeInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its receiver.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close VAXEE Control Center and try again.",
    );
  const link: Link = {
    async read(command, length, args = []) {
      let last: unknown;
      // A receiver can answer the previous request when another app polls it.
      for (let attempt = 0; attempt < 3; attempt++) {
        await device.sendFeatureReport(
          REPORT,
          frame(command, length, args, false),
        );
        await wait(pause);
        try {
          const data = vaxeeData(
            await device.receiveFeatureReport(REPORT),
            command,
            length,
          );
          if (args.length && data[0] !== args[0])
            throw new Error("The mouse answered for another stage.");
          return data;
        } catch (e) {
          last = e;
          await wait(pause);
        }
      }
      throw last instanceof Error
        ? last
        : new Error("The mouse did not answer.");
    },
    async write(command, args) {
      await device.sendFeatureReport(
        REPORT,
        frame(command, args.length, args, true),
      );
      await wait(pause);
      // The acknowledgement is optional; every write is read back.
      await device.receiveFeatureReport(REPORT).catch(() => null);
    },
  };
  await device.open();
  try {
    return await run(link);
  } finally {
    await device.close().catch(() => {});
  }
}

async function readTracking(link: Link, two: boolean) {
  if (two) {
    const [mode, sync] = await link.read(CMD.tracking, 2);
    if (mode > 1 || sync > 1) throw new Error("Unknown tracking mode.");
    return { competitive: mode === 1, motionSync: sync === 1 };
  }
  const [code] = await link.read(CMD.tracking, 1);
  if (code < 1 || code > 4) throw new Error("Unknown tracking mode.");
  return {
    competitive: code === 1 || code === 3,
    motionSync: code === 3 || code === 4,
  };
}
const writeTracking = (
  link: Link,
  two: boolean,
  competitive: boolean,
  motionSync: boolean,
) =>
  two
    ? link.write(CMD.tracking, [Number(competitive), Number(motionSync)])
    : link.write(CMD.tracking, [(competitive ? 1 : 2) + (motionSync ? 2 : 0)]);

async function readState(link: Link, device: VaxeeHid): Promise<VaxeeState> {
  const optional = <T>(get: () => Promise<T>) =>
    get().catch(() => null as T | null);
  const [lo, hi] = await link.read(CMD.mouse, 2);
  const mouse = lo | (hi << 8);
  const [stage] = await link.read(CMD.stage, 1);
  if (stage < 1 || stage > VAXEE_STAGES)
    throw new Error("The mouse reported an unknown DPI stage.");
  const stages: number[] = [];
  for (let s = 1; s <= VAXEE_STAGES; s++) {
    const d = await link.read(CMD.dpi, 3, [s]);
    stages.push(d[1] | (d[2] << 8));
  }
  const hertz = RATE_CODES[(await link.read(CMD.polling, 1))[0]];
  if (!hertz) throw new Error("The mouse reported an unknown polling rate.");
  const [lod] = await link.read(CMD.lod, 1);
  if (lod !== 1 && lod !== 2)
    throw new Error("The mouse reported an unknown lift-off distance.");
  const [steps] = await link.read(CMD.battery, 1);
  const [charging] = await link.read(CMD.charging, 1);
  const click = await optional(
    async () => CLICK_CODES[(await link.read(CMD.clickLatency, 1))[0] - 1],
  );
  const tracking = await optional(() =>
    readTracking(link, TWO_BYTE_TRACKING.has(device.productId)),
  );
  const trajectory = await optional(
    async () => (await link.read(CMD.trajectory, 1))[0],
  );
  const fw = await link.read(CMD.firmware, 2);
  return {
    name: NAMES[mouse]
      ? `VAXEE ${NAMES[mouse]}`
      : device.productName.trim() || "VAXEE mouse",
    receiver: vaxeeReceiver(device),
    firmware: (fw[0] | (fw[1] << 8)).toString(16),
    battery: steps <= 20 ? steps * 5 : null,
    charging: charging !== 0,
    active: stage - 1,
    stages,
    hertz,
    rates: vaxeeRates(device),
    lod: lod === 1 ? "low" : "high",
    clickMs: click ?? null,
    competitive: tracking?.competitive ?? null,
    motionSync: tracking?.motionSync ?? null,
    stable: trajectory === 0 ? false : trajectory === 1 ? true : null,
  };
}

export const readVaxee = (device: VaxeeHid, pause = 100) =>
  withVaxee(device, (link) => readState(link, device), pause);

/** Fresh read, one change, full read back. */
export const applyVaxee = (
  device: VaxeeHid,
  change: VaxeeChange,
  pause = 100,
): Promise<VaxeeState> =>
  withVaxee(
    device,
    async (link) => {
      const before = await readState(link, device);
      const two = TWO_BYTE_TRACKING.has(device.productId);
      switch (change.kind) {
        case "dpi": {
          if (!validVaxeeDpi(change.value))
            throw new Error("DPI is 100 to 26000 in steps of 50.");
          if (change.stage < 0 || change.stage >= VAXEE_STAGES)
            throw new Error("Choose one of the four stages.");
          const v = change.value;
          await link.write(CMD.dpi, [change.stage + 1, v & 255, v >> 8]);
          // The sensor takes a new value when its stage is selected again.
          if (change.stage === before.active)
            await link.write(CMD.stage, [change.stage + 1]);
          break;
        }
        case "stage":
          if (change.value < 0 || change.value >= VAXEE_STAGES)
            throw new Error("Choose one of the four stages.");
          await link.write(CMD.stage, [change.value + 1]);
          break;
        case "hertz":
          if (!before.rates.includes(change.value))
            throw new Error("This connection does not carry that rate.");
          if (change.value > 1000 && before.competitive === false)
            throw new Error(
              "Standard tracking is limited to 1000 Hz. Switch to Competitive first.",
            );
          await link.write(CMD.polling, [RATE_CODES.indexOf(change.value)]);
          break;
        case "clickMs":
          if (before.clickMs === null || !CLICK_CODES.includes(change.value))
            throw new Error("Choose a listed click latency.");
          await link.write(CMD.clickLatency, [
            CLICK_CODES.indexOf(change.value) + 1,
          ]);
          break;
        case "lod":
          await link.write(CMD.lod, [change.value === "low" ? 1 : 2]);
          break;
        case "competitive":
        case "motionSync": {
          if (before.competitive === null || before.motionSync === null)
            throw new Error("The mouse does not report its tracking mode.");
          if (change.kind === "competitive" && !change.value) {
            if (!before.receiver)
              throw new Error(
                "Over the cable the mouse keeps Competitive tracking.",
              );
            if (before.hertz > 1000)
              throw new Error(
                "Standard tracking needs 1000 Hz or lower. Lower the polling rate first.",
              );
          }
          const competitive =
            change.kind === "competitive" ? change.value : before.competitive;
          const motionSync =
            change.kind === "motionSync" ? change.value : before.motionSync;
          await writeTracking(link, two, competitive, motionSync);
          break;
        }
        case "stable":
          if (before.stable === null)
            throw new Error("The mouse does not report its trajectory.");
          await link.write(CMD.trajectory, [Number(change.value)]);
          break;
      }
      const after = await readState(link, device);
      const ok =
        change.kind === "dpi"
          ? after.stages[change.stage] === change.value
          : change.kind === "stage"
            ? after.active === change.value
            : after[change.kind] === change.value;
      if (!ok) throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    pause,
  );
