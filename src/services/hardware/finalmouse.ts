import type { BrowserHidDevice } from "../browser";

/**
 * Finalmouse Ultralight X and Starlight X.
 *
 * Source, read 2026-12-06: OpenATK (github.com/SunnybeeXD/OpenATK, f39989b,
 * MIT), docs/finalmouse-protocol.md and its fm/ page, written from the public
 * Xpanel web app. NOT checked on a physical mouse, there or by BROKE.
 *
 * Output report, 63 bytes: [2 + n, 0x80 | command, n, args…]; the reply is an
 * input report in the same layout. No arguments reads, arguments write.
 * Profiles, click and trigger modes, dongle lights, pairing and firmware are
 * never sent.
 */
export type FinalmouseModel = {
  name: string;
  family: "ulx" | "slx";
  receiver: boolean;
};
const MODELS: Record<number, FinalmouseModel> = {
  0x100: { name: "Ultralight X", family: "ulx", receiver: true },
  0x300: { name: "Starlight X", family: "slx", receiver: true },
  0x301: { name: "Starlight X", family: "slx", receiver: true },
  0x310: { name: "Starlight X", family: "slx", receiver: false },
  0x311: { name: "Starlight X", family: "slx", receiver: false },
};
type Ids = { vendorId: number | null; productId: number | null };
export const finalmouseModelFor = (d: Ids): FinalmouseModel | null =>
  d.vendorId === 0x361d && d.productId !== null
    ? (MODELS[d.productId] ?? null)
    : null;
export const finalmouseInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff00);

export const FM_RATES = [500, 1000, 2000, 4000, 8000];
export const FM_LOD = [1, 2];
export const validFmDpi = (v: number) =>
  Number.isInteger(v) && v >= 400 && v <= 12800 && v % 100 === 0;

const CMD = {
  ulxDpi: 3,
  ulxRate: 4,
  dpi: 16,
  rate: 17,
  motion: 18,
  lod: 21,
  battery: 38,
  firmware: 12,
} as const;

export type FinalmouseState = {
  model: FinalmouseModel;
  firmware: string | null;
  battery: number | null;
  dpi: number;
  /** null: the Starlight X handles polling itself, or no known value. */
  hertz: number | null;
  motionSync: boolean | null;
  /** Ultralight X only; null also when a custom height is set. */
  lod: number | null;
};
export type FinalmouseChange =
  | { kind: "dpi" | "hertz" | "lod"; value: number }
  | { kind: "motionSync"; value: boolean };

export interface FinalmouseHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (e: Report) => void): void;
  removeEventListener(type: "inputreport", listener: (e: Report) => void): void;
}
type Report = { reportId: number; data: DataView };
type Link = {
  /** The reply payload, or null when the mouse stays silent. */
  ask: (command: number) => Promise<number[] | null>;
  write: (command: number, args: number[]) => Promise<void>;
};

async function withFinalmouse<T>(
  device: FinalmouseHid,
  run: (link: Link, model: FinalmouseModel) => Promise<T>,
  timeout: number,
): Promise<T> {
  const model = finalmouseModelFor(device);
  if (!model || !finalmouseInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its dongle.",
    );
  if (device.opened)
    throw new Error(
      "The mouse connection is busy. Close Xpanel and other configurators and try again.",
    );
  const ulx = model.family === "ulx";
  const [outId, inId] = ulx ? [4, 5] : [1, 2];
  const send = async (command: number, args: number[]) => {
    const frame = new Uint8Array(63);
    frame.set([2 + args.length, 0x80 | command, args.length, ...args]);
    await device.sendReport(outId, frame);
  };
  const link: Link = {
    ask: (command) => {
      // The Ultralight X reads DPI and polling with their own commands.
      const sent =
        ulx && command === CMD.dpi
          ? CMD.ulxDpi
          : ulx && command === CMD.rate
            ? CMD.ulxRate
            : command;
      return new Promise((resolve, reject) => {
        const finish = (value: number[] | null) => {
          clearTimeout(timer);
          device.removeEventListener("inputreport", listener);
          resolve(value);
        };
        const listener = (e: Report) => {
          if (e.reportId !== inId) return;
          const d = Array.from(
            new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
          );
          const got = d[1] & 127;
          if ((got !== command && got !== sent) || d.length < 3 + d[2]) return;
          finish(d.slice(3, 3 + d[2]));
        };
        const timer = setTimeout(() => finish(null), timeout);
        device.addEventListener("inputreport", listener);
        send(sent, []).catch((error) => {
          finish(null);
          reject(error);
        });
      });
    },
    write: send,
  };
  await device.open();
  try {
    return await run(link, model);
  } finally {
    await device.close().catch(() => {});
  }
}

const u16 = (p: number[]) => p[0] | (p[1] << 8);

async function readState(
  link: Link,
  model: FinalmouseModel,
): Promise<FinalmouseState> {
  const ulx = model.family === "ulx";
  const dpi = await link.ask(CMD.dpi);
  if (!dpi || dpi.length < 2 || !u16(dpi))
    throw new Error(
      "The mouse did not answer. Move it to wake it, then read again.",
    );
  const rate = ulx ? await link.ask(CMD.rate) : null;
  const motion = ulx ? await link.ask(CMD.motion) : null;
  const lod = ulx ? await link.ask(CMD.lod) : null;
  const battery = await link.ask(CMD.battery);
  const firmware = await link.ask(CMD.firmware);
  const hertz = rate && rate.length >= 2 ? u16(rate) : 0;
  return {
    model,
    firmware: firmware
      ? String.fromCharCode(...firmware).replace(/\0[\s\S]*$/, "")
      : null,
    battery: battery && battery[0] <= 100 ? battery[0] : null,
    dpi: u16(dpi),
    hertz: FM_RATES.includes(hertz) ? hertz : null,
    motionSync: motion?.length ? motion[0] !== 0 : null,
    lod: lod && FM_LOD.includes(lod[0]) ? lod[0] : null,
  };
}

export const readFinalmouse = (device: FinalmouseHid, timeout = 700) =>
  withFinalmouse(device, readState, timeout);

/** Fresh read, one command, full read back. */
export const applyFinalmouse = (
  device: FinalmouseHid,
  change: FinalmouseChange,
  timeout = 700,
  settle = 120,
): Promise<FinalmouseState> =>
  withFinalmouse(
    device,
    async (link, model) => {
      const before = await readState(link, model);
      if (change.kind === "dpi" && !validFmDpi(change.value))
        throw new Error("DPI is 400 to 12800 in steps of 100.");
      if (change.kind !== "dpi" && before[change.kind] === null)
        throw new Error("The mouse does not report this setting.");
      if (change.kind === "hertz" && !FM_RATES.includes(change.value))
        throw new Error("Choose a listed polling rate.");
      if (change.kind === "lod" && !FM_LOD.includes(change.value))
        throw new Error("Choose a listed lift-off distance.");
      const value = Number(change.value);
      if (change.kind === "dpi")
        await link.write(CMD.dpi, [value & 255, value >> 8]);
      else if (change.kind === "hertz")
        await link.write(CMD.rate, [value & 255, value >> 8]);
      else if (change.kind === "lod") await link.write(CMD.lod, [value]);
      else await link.write(CMD.motion, [value]);
      await new Promise((resolve) => setTimeout(resolve, settle));
      const after = await readState(link, model);
      if (after[change.kind] !== change.value)
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
