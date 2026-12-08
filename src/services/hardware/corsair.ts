import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Corsair mice on the "Bragi" protocol (ckb-next's name; OpenRGB: Corsair
 * Peripheral V2): SCIMITAR RGB ELITE by cable, IRONCLAW RGB WIRELESS by cable
 * or through its SLIPSTREAM receiver.
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/corsair/bragi.ts and src/drivers/corsair/bragi-hid.ts. There the
 * SCIMITAR RGB ELITE writes (DPI, angle snapping, lift-off, brightness) were
 * checked on a physical mouse with iCUE closed; the IRONCLAW's were not, so
 * BROKE only reads it. Only the wire facts are used; the code is BROKE's own,
 * and BROKE has not checked either mouse itself.
 *
 * Vendor collection 0xFF42 with output reports. Requests go out as output
 * report 0, padded to the mouse's report size (64, or 128 on the SCIMITAR):
 *   request [0x08 | slot, command, property, 0, value LE…]
 *   reply   [slot, command, status, value u32 LE]
 * Command 1 sets, 2 gets. Status 0 is ok, 1 invalid value, 3 failed,
 * 5 not supported. Slot 0 is the device on the cable; a receiver relays
 * slot 1–7 to its paired mouse. BROKE never changes the hardware/software
 * mode, the onboard files, lighting layers or the polling rate (a rate
 * write makes the mouse re-enumerate).
 */
export interface CorsairHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}

export const CORSAIR_VID = 0x1b1c;
type CorsairMouse = {
  name: string;
  dpiMin: number;
  dpiMax: number;
  /** Report size from the vendor collection's descriptor. */
  packet: number;
  /** Lift-off, angle snapping and brightness answer on this mouse. */
  extras: boolean;
  /** Writes were checked on a physical mouse (OpenMouse). */
  writes: boolean;
};
const MICE: Record<number, CorsairMouse> = {
  0x1be3: {
    name: "SCIMITAR RGB ELITE",
    dpiMin: 100,
    dpiMax: 18000,
    packet: 128,
    extras: true,
    writes: true,
  },
  0x1b4c: {
    name: "IRONCLAW RGB WIRELESS",
    dpiMin: 100,
    dpiMax: 18000,
    packet: 64,
    extras: false,
    writes: false,
  },
};
const RECEIVERS: Record<number, string> = {
  0x1b66: "IRONCLAW RGB WIRELESS receiver",
  0x1bdc: "SLIPSTREAM receiver",
};

type Ids = { vendorId: number | null; productId: number | null };
export const isCorsairBragi = (d: Ids) =>
  d.vendorId === CORSAIR_VID &&
  d.productId !== null &&
  (d.productId in MICE || d.productId in RECEIVERS);
export const corsairName = (d: Ids) =>
  d.productId === null
    ? null
    : (MICE[d.productId]?.name ?? RECEIVERS[d.productId] ?? null);
/** The command collection; the receiver's other 0xFF42 one is input-only. */
export const corsairInterface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) => c.usagePage === 0xff42 && (c.outputReports?.length ?? 0) > 0,
  );

const PROP = {
  polling: 0x01,
  brightness: 0x02,
  mode: 0x03,
  lod: 0x06,
  angleSnap: 0x07,
  battery: 0x0f,
  charge: 0x10,
  productId: 0x12,
  firmware: 0x13,
  dpiX: 0x21,
  dpiY: 0x22,
  slots: 0x36,
} as const;
export const CORSAIR_RATES: Record<number, number> = {
  1: 125,
  2: 250,
  3: 500,
  4: 1000,
  5: 2000,
  6: 4000,
  7: 8000,
};
export const CORSAIR_LOD = ["Low", "Medium", "High"] as const;
export type CorsairLod = (typeof CORSAIR_LOD)[number];
/** iCUE's brightness steps, in percent. */
export const CORSAIR_BRIGHTNESS = [0, 33, 66, 100];

export type CorsairState = {
  name: string;
  /** Read through a receiver slot. */
  receiver: boolean;
  firmware: string | null;
  /** "software" while iCUE drives the mouse; nothing is written then. */
  mode: "hardware" | "software" | null;
  hertz: number | null;
  battery: {
    percent: number;
    state: "Charging" | "Discharging" | "Full" | null;
  } | null;
  dpi: { x: number; y: number } | null;
  lod: CorsairLod | null;
  angleSnap: boolean | null;
  brightness: number | null;
  /** Writes are offered: a checked model in hardware mode. */
  writable: boolean;
  dpiMin: number;
  dpiMax: number;
};
export type CorsairChange =
  | { kind: "dpi"; x: number; y: number }
  | { kind: "lod"; value: CorsairLod }
  | { kind: "angleSnap"; value: boolean }
  | { kind: "brightness"; value: number };

class Refused extends Error {}
type Session = {
  get: (slot: number, property: number) => Promise<number[]>;
  set: (slot: number, property: number, value: number) => Promise<void>;
};

async function withCorsair<T>(
  device: CorsairHid,
  run: (s: Session) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isCorsairBragi(device) || !corsairInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close iCUE and other tools, then try again.",
    );
  const size = MICE[device.productId]?.packet ?? 64;
  let inbox: number[][] = [];
  const listen = (event: Event) => {
    const { data } = event as Event & { data: DataView };
    inbox.push(
      Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
    );
  };
  const exchange = async (packet: number[]) => {
    inbox = [];
    const out = new Uint8Array(size);
    out.set(packet);
    await device.sendReport(0, out);
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const r = inbox.find(
        (x) =>
          x.length >= 7 && (x[0] & 7) === (packet[0] & 7) && x[1] === packet[1],
      );
      if (r) {
        if (r[2] === 5 || r[2] === 1)
          throw new Refused(
            r[2] === 5
              ? "The mouse does not support this setting."
              : "The mouse refused that value.",
          );
        if (r[2] !== 0) throw new Error("The mouse reported an error.");
        return r;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(
      "The mouse did not answer. Wake it (wireless), close iCUE, then read again.",
    );
  };
  const session: Session = {
    get: (slot, property) => exchange([0x08 | slot, 0x02, property, 0]),
    set: async (slot, property, value) => {
      await exchange([0x08 | slot, 0x01, property, 0, value & 255, value >> 8]);
    },
  };
  await device.open();
  device.addEventListener("inputreport", listen);
  try {
    return await run(session);
  } finally {
    device.removeEventListener("inputreport", listen);
    await device.close().catch(() => {});
  }
}

const u32 = (r: number[]) =>
  (r[3] | (r[4] << 8) | (r[5] << 16) | (r[6] << 24)) >>> 0;

/** Which slot to talk to, and the mouse there. */
async function locate(s: Session, device: CorsairHid) {
  if (!(device.productId in RECEIVERS))
    return { slot: 0, mouse: MICE[device.productId], receiver: false };
  const bits = u32(await s.get(0, PROP.slots));
  const slot = [1, 2, 3, 4, 5, 6, 7].find((n) => bits & (1 << n));
  if (!slot)
    throw new Error(
      "The receiver has no mouse connected. Wake the mouse (move or click it), then read again.",
    );
  const pid = u32(await s.get(slot, PROP.productId)) & 0xffff;
  const mouse = MICE[pid];
  if (!mouse)
    throw new Error(
      "The receiver's mouse is not one BROKE knows. Nothing was read.",
    );
  return { slot, mouse, receiver: true };
}

async function readState(s: Session, device: CorsairHid) {
  const { slot, mouse, receiver } = await locate(s, device);
  /** A property the mouse may not have: refused means not there. */
  const maybe = async (property: number) => {
    try {
      return u32(await s.get(slot, property));
    } catch (e) {
      if (e instanceof Refused) return null;
      throw e;
    }
  };
  const fw = await s.get(slot, PROP.firmware).catch((e) => {
    if (e instanceof Refused) return null;
    throw e;
  });
  const mode = await maybe(PROP.mode);
  const polling = await maybe(PROP.polling);
  const level = await maybe(PROP.battery);
  const charge = level === null ? null : await maybe(PROP.charge);
  const x = await maybe(PROP.dpiX);
  const y = x === null ? null : await maybe(PROP.dpiY);
  const lod = mouse.extras ? await maybe(PROP.lod) : null;
  const angle = mouse.extras ? await maybe(PROP.angleSnap) : null;
  const bright = mouse.extras ? await maybe(PROP.brightness) : null;
  const modeName = mode === 1 ? "hardware" : mode === 2 ? "software" : null;
  const state: CorsairState = {
    name: mouse.name,
    receiver,
    firmware: fw ? `${fw[3]}.${fw[4]}.${fw[5] | (fw[6] << 8)}` : null,
    mode: modeName,
    hertz: polling === null ? null : (CORSAIR_RATES[polling] ?? null),
    battery:
      level !== null && level <= 1000
        ? {
            percent: Math.round(level / 10),
            state:
              charge === 1
                ? "Charging"
                : charge === 2
                  ? "Discharging"
                  : charge === 3
                    ? "Full"
                    : null,
          }
        : null,
    dpi: x !== null && y !== null ? { x, y } : null,
    lod: lod !== null && lod >= 2 && lod <= 4 ? CORSAIR_LOD[lod - 2] : null,
    angleSnap: angle === 0 ? false : angle === 1 ? true : null,
    brightness:
      bright !== null && bright <= 1000 ? Math.round(bright / 10) : null,
    writable: mouse.writes && !receiver && modeName === "hardware",
    dpiMin: mouse.dpiMin,
    dpiMax: mouse.dpiMax,
  };
  return { state, slot };
}

export const readCorsair = (device: CorsairHid, timeout = 1000) =>
  withCorsair(device, async (s) => (await readState(s, device)).state, timeout);

/** Fresh read, the change, full read back; only on a checked model. */
export const applyCorsair = (
  device: CorsairHid,
  change: CorsairChange,
  timeout = 1000,
): Promise<CorsairState> =>
  withCorsair(
    device,
    async (s) => {
      const { state: before, slot } = await readState(s, device);
      if (before.mode === "software")
        throw new Error(
          "iCUE has the mouse in software mode. Close iCUE before changing settings here.",
        );
      if (!before.writable)
        throw new Error(
          "BROKE only reads this mouse: its writes have not been checked on hardware.",
        );
      const dpiOk = (v: number) =>
        Number.isInteger(v) && v >= before.dpiMin && v <= before.dpiMax;
      if (change.kind === "dpi") {
        if (!dpiOk(change.x) || !dpiOk(change.y))
          throw new Error(
            `DPI is ${before.dpiMin} to ${before.dpiMax.toLocaleString("en-US")}.`,
          );
        await s.set(slot, PROP.dpiX, change.x);
        await s.set(slot, PROP.dpiY, change.y);
      } else if (change.kind === "lod") {
        if (before.lod === null)
          throw new Error("The mouse does not report lift-off.");
        await s.set(slot, PROP.lod, CORSAIR_LOD.indexOf(change.value) + 2);
      } else if (change.kind === "angleSnap") {
        if (before.angleSnap === null)
          throw new Error("The mouse does not report angle snapping.");
        await s.set(slot, PROP.angleSnap, change.value ? 1 : 0);
      } else {
        if (
          before.brightness === null ||
          !CORSAIR_BRIGHTNESS.includes(change.value)
        )
          throw new Error("Choose a listed brightness.");
        await s.set(slot, PROP.brightness, change.value * 10);
      }
      const { state: after } = await readState(s, device);
      const held =
        change.kind === "dpi"
          ? after.dpi?.x === change.x && after.dpi?.y === change.y
          : change.kind === "lod"
            ? after.lod === change.value
            : change.kind === "angleSnap"
              ? after.angleSnap === change.value
              : after.brightness === change.value;
      if (!held) throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
