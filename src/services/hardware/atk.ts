import type { BrowserHidDevice } from "../browser";
import { atkFf04, atkFf04Receivers } from "./atkDevices";
import sensors from "./atkSensors.json";

/**
 * ATK / VXE mice, "ff04" family (VXE R1 / MAD R / Dragonfly / ATK A9, X1,
 * U2, Y9, F1 … — see atkDevices.ts).
 *
 * Sources, read 2026-11-29:
 *  - madr (github.com/dkbednarczyk/madr, aafa864, Apache-2.0): VXE MAD R,
 *    reverse engineered against the official web hub; packet bytes for
 *    polling, DPI stages, debounce, sleep, sensor mode and battery.
 *  - libatk-rs (github.com/cyberphantom52/libatk-rs, 9a119ec, GPL-3.0):
 *    command ids, packet layout, checksum and the memory address map.
 *  - OpenATK (github.com/SunnybeeXD/OpenATK, f39989b, MIT) and atkctl
 *    (github.com/cobanov/atkctl, 1755d85, MIT), read 2026-12-06: the DPI
 *    encoding depends on the sensor, and which model has which
 *    (atkSensors.json, from OpenATK's copy of ATK's registry).
 * Not copied; implemented from those descriptions. NOT checked on a
 * physical ATK/VXE mouse by BROKE.
 *
 * DPI formats:
 *   "B" 4-byte stages, DPI = 50 × (code + 1) — what madr measured;
 *   "A" (PAW3950 Ultra) same bytes, 10-DPI steps up to 10,000, then 50;
 *   "M" (PAW3955) 6-byte rows at 0x1B00: [x LE16, y LE16, flags, check],
 *       code = DPI − 1.
 * A model whose format is unknown gets no DPI reading and no DPI writes.
 *
 * Packet (report 0x08, 16 bytes after the id):
 *   [cmd, status, addr hi, addr lo, length, data × 10, checksum]
 *   checksum = 0x55 − (0x08 + Σ of the fifteen bytes before it)
 * Commands: 0x04 battery, 0x07 write memory, 0x08 read memory,
 * 0x03 whether a receiver has its mouse, 0x10 company and model id (both
 * asked only through a receiver).
 * Values are stored as pairs [value, 0x55 − value]; a DPI stage as
 * [x lo, y lo, high bits, 0x55 − the three].
 * Reads go out as an output report, writes as a feature report (madr);
 * replies arrive as input report 0x08.
 *
 * Unlike madr, which writes whole blocks with fixed values (its debounce
 * write also turns motion sync on, its sleep write resets the sensor
 * mode), BROKE reads a block, changes one value, writes the block once and
 * reads it back.
 */
export interface AtkHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (event: Event) => void): void;
  removeEventListener(
    type: "inputreport",
    listener: (event: Event) => void,
  ): void;
}
type Ids = { vendorId: number | null; productId: number | null };
const known = (list: readonly (readonly [number, number, string])[], d: Ids) =>
  list.find(([v, p]) => v === d.vendorId && p === d.productId);
const isReceiver = (d: Ids) => !!known(atkFf04Receivers, d);
/** A mouse BROKE can drive (ff04 family), or its receiver. */
export const isAtkMouse = (d: Ids) => !!known(atkFf04, d) || isReceiver(d);
export const atkModelName = (d: Ids) =>
  (known(atkFf04, d) ?? known(atkFf04Receivers, d))?.[2] ?? null;
/** The settings interface: usage page 0xFF04, usage 2. */
export const atkInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff04 && c.usage === 2);

const REPORT = 0x08;
export const atkPacket = (cmd: number, address = 0, data: number[] = []) => {
  const p = new Uint8Array(16);
  p[0] = cmd;
  p[2] = address >> 8;
  p[3] = address & 0xff;
  p[4] = data.length;
  p.set(data, 5);
  // Over the bytes as sent: an address above 255 counts as its two bytes.
  const sum = p.reduce((total, b) => total + b, REPORT);
  p[15] = (0x55 - sum) & 0xff;
  return p;
};
const pairOk = (v: number, c: number) => ((v + c) & 0xff) === 0x55;
const pair = (v: number) => [v, (0x55 - v) & 0xff];

export const pollingCodes: Record<number, number> = {
  125: 0x08,
  250: 0x04,
  500: 0x02,
  1000: 0x01,
  2000: 0x10,
  4000: 0x20,
  8000: 0x40,
};
export const debounceSteps = [0, 1, 2, 4, 8, 15, 20];
/** Sleep in tens of seconds, as the configurator offers it (madr). */
export const sleepSteps = [3, 6, 12, 18, 30, 120, 150, 180];
export const sensorModes = ["Basic", "Competitive", "Max"] as const;

export type AtkDpiFormat = "A" | "B" | "M" | null;
const asFormat = (group: string | undefined): AtkDpiFormat =>
  group === "A" || group === "B" || group === "M" ? group : null;

export type AtkSettings = {
  dpiFormat: AtkDpiFormat;
  hertz: number;
  /** Number of DPI stages in use (1–8). */
  stages: number;
  /** Active stage, 1-based. */
  active: number;
  dpi: { x: number; y: number }[];
  debounce: number;
  motionSync: boolean;
  angleSnap: boolean;
  ripple: boolean;
  /** Sleep, tens of seconds. */
  sleep: number;
  sensor: number;
};
export type AtkReading = AtkSettings & {
  battery: { percent: number; charging: boolean } | null;
};
export type AtkChange =
  | { kind: "hertz"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; x: number; y: number }
  | { kind: "debounce"; value: number }
  | { kind: "motionSync" | "angleSnap" | "ripple"; value: boolean }
  | { kind: "sleep"; value: number }
  | { kind: "sensor"; value: number };

export const validAtkDpi = (v: number) =>
  Number.isInteger(v) && v >= 50 && v <= 30000 && v % 50 === 0;

type Block = { address: number; data: number[] };
type Session = {
  format: () => Promise<AtkDpiFormat>;
  read: (address: number, length: number) => Promise<number[]>;
  write: (block: Block) => Promise<void>;
  battery: () => Promise<{ percent: number; charging: boolean } | null>;
};

async function withAtk<T>(
  device: AtkHid,
  signal: AbortSignal,
  run: (s: Session) => Promise<T>,
  timeout = 1500,
): Promise<T> {
  if (!isAtkMouse(device) || !atkInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its 2.4 GHz receiver (not Bluetooth).",
    );
  if (device.opened)
    throw new Error(
      "The mouse connection is busy. Close the ATK hub and other tools, then try again.",
    );
  if (signal.aborted) throw new Error("Mouse operation cancelled.");
  const col = device.collections.find(
    (c) => c.usagePage === 0xff04 && c.usage === 2,
  )!;
  const hasOutput = !!col.outputReports?.some((r) => r.reportId === REPORT);
  const hasFeature = !!col.featureReports?.some((r) => r.reportId === REPORT);
  const request = (p: Uint8Array) =>
    hasOutput || !hasFeature
      ? device.sendReport(REPORT, p)
      : device.sendFeatureReport(REPORT, p);
  const command = (p: Uint8Array) =>
    hasFeature || !hasOutput
      ? device.sendFeatureReport(REPORT, p)
      : device.sendReport(REPORT, p);
  let pending: { cmd: number; resolve: (d: DataView) => void } | null = null;
  const listen = (event: Event) => {
    const { reportId, data } = event as Event & {
      reportId: number;
      data: DataView;
    };
    if (reportId === REPORT && pending && data.getUint8(0) === pending.cmd)
      pending.resolve(data);
  };
  const ask = (packet: Uint8Array) =>
    new Promise<DataView>((resolve, reject) => {
      const fail = (message: string) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        pending = null;
        reject(new Error(message));
      };
      const timer = setTimeout(
        () =>
          fail(
            "The mouse did not answer. Move it to wake it (wireless), then read again.",
          ),
        timeout,
      );
      const abort = () => fail("Mouse operation cancelled.");
      signal.addEventListener("abort", abort, { once: true });
      pending = {
        cmd: packet[0],
        resolve: (data) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          pending = null;
          resolve(data);
        },
      };
      request(packet).catch((e) => fail(String(e?.message ?? e)));
    });
  const read = async (address: number, length: number) => {
    const reply = await ask(
      atkPacket(0x08, address, new Array(length).fill(0)),
    );
    const bytes = Array.from(
      new Uint8Array(reply.buffer, reply.byteOffset, reply.byteLength),
    );
    if (
      bytes.length < 16 ||
      ((bytes[2] << 8) | bytes[3]) !== address ||
      bytes[4] !== length
    )
      throw new Error("The mouse sent an unexpected reply.");
    return bytes.slice(5, 5 + length);
  };
  const write = async ({ address, data }: Block) => {
    if (signal.aborted) throw new Error("Mouse operation cancelled.");
    await command(atkPacket(0x07, address, data));
    await new Promise((r) => setTimeout(r, 60));
  };
  const battery = async () => {
    try {
      const reply = await ask(atkPacket(0x04));
      const percent = reply.getUint8(5);
      return percent <= 100
        ? { percent, charging: reply.getUint8(6) === 0x01 }
        : null;
    } catch {
      return null; // wired-only models may not report a battery
    }
  };
  /** By product id; behind a receiver, by the mouse's own id. */
  const format = async (): Promise<AtkDpiFormat> => {
    const pid = device.productId.toString(16).padStart(4, "0");
    const wired = (sensors.pid as Record<string, string>)[pid];
    if (wired) return asFormat(wired);
    try {
      const reply = await ask(atkPacket(0x10));
      const id = `${reply.getUint8(5)},${reply.getUint8(6)}`;
      return asFormat((sensors.cid as Record<string, string>)[id]);
    } catch (e) {
      if (signal.aborted) throw e;
      return null;
    }
  };
  await device.open();
  device.addEventListener("inputreport", listen);
  try {
    if (isReceiver(device) && (await ask(atkPacket(0x03))).getUint8(5) !== 1)
      throw new Error(
        "The receiver has no mouse connected (asleep, off or not paired). Wake the mouse and read again.",
      );
    return await run({ format, read, write, battery });
  } finally {
    device.removeEventListener("inputreport", listen);
    await device.close().catch(() => {});
  }
}

const bad = () =>
  new Error(
    "The mouse reported values BROKE does not recognise. Nothing was changed.",
  );
/** Decode the blocks; every stored pair must check out. */
function decode(
  perf: number[],
  dpiFormat: AtkDpiFormat,
  dpi: { x: number; y: number }[],
  timing: number[],
  sensorBlock: number[],
): AtkSettings {
  for (let i = 0; i < 6; i += 2) if (!pairOk(perf[i], perf[i + 1])) throw bad();
  for (let i = 0; i < 10; i += 2)
    if (!pairOk(timing[i], timing[i + 1])) throw bad();
  for (let i = 0; i < 6; i += 2)
    if (!pairOk(sensorBlock[i], sensorBlock[i + 1])) throw bad();
  const hertz = Number(
    Object.entries(pollingCodes).find(([, c]) => c === perf[0])?.[0],
  );
  const stages = perf[2],
    active = perf[4] + 1;
  if (!hertz || stages < 1 || stages > 8 || active > stages) throw bad();
  const [debounce, , motion, , sleep, , linear, , ripple] = timing;
  const sensor = sensorBlock[4];
  if (
    !debounceSteps.includes(debounce) ||
    motion > 1 ||
    linear > 1 ||
    ripple > 1 ||
    sensor > 2
  )
    throw bad();
  return {
    hertz,
    stages,
    active,
    dpiFormat,
    dpi: dpi.slice(0, stages),
    debounce,
    motionSync: motion === 1,
    angleSnap: linear === 1,
    ripple: ripple === 1,
    sleep,
    sensor,
  };
}
/** One axis of a packed stage: low byte and its 4-bit nibble. */
function axisDpi(format: "A" | "B", low: number, nibble: number) {
  const code = (((nibble >> 2) & 3) << 8) | low;
  const doubled = nibble & 1 ? 2 : 1;
  if (format === "B") return 50 * (code + 1) * doubled;
  return (nibble & 2 ? 10050 + code * 50 : (code + 1) * 10) * doubled;
}
function axisBytes(format: "A" | "B", dpi: number) {
  const high = format === "A" && dpi > 10000;
  const code = high ? (dpi - 10050) / 50 : dpi / (format === "A" ? 10 : 50) - 1;
  return { low: code & 0xff, nibble: ((code >> 8) << 2) | (high ? 2 : 0) };
}
const checksummed = (bytes: number[]) => [
  ...bytes,
  (0x55 - bytes.reduce((sum, b) => sum + b, 0)) & 0xff,
];
const checks = (bytes: number[]) =>
  (bytes.reduce((sum, b) => sum + b, 0) & 0xff) === 0x55;

const pairAddresses = [0x0c, 0x14, 0x1c, 0x24];
const rowAddress = (stage: number) => 0x1b00 + stage * 6;
async function snapshot(s: Session) {
  const perf = await s.read(0x00, 6);
  const count = perf[2];
  const stages = Math.min(Math.max(count, 1), 8);
  let format = await s.format();
  const pairs: number[][] = [];
  const dpi: { x: number; y: number }[] = [];
  if (format === "A" || format === "B") {
    for (const address of pairAddresses.slice(0, Math.ceil(stages / 2)))
      pairs.push(await s.read(address, 8));
    for (const block of pairs)
      for (const at of [0, 4]) {
        const stage = block.slice(at, at + 4);
        if (!checks(stage)) throw bad();
        const [xl, yl, mode] = stage;
        dpi.push({
          x: axisDpi(format, xl, mode & 0x0f),
          y: axisDpi(format, yl, mode >> 4),
        });
      }
  } else if (format === "M") {
    for (let i = 0; i < stages; i++) {
      const row = await s.read(rowAddress(i), 6);
      // A row that does not check out leaves DPI untouched, not the panel.
      if (!checks(row)) {
        format = null;
        dpi.length = 0;
        break;
      }
      const [xl, xh, yl, yh, flags] = row;
      dpi.push({
        x: ((xl | (xh << 8)) + 1) * (flags & 1 ? 2 : 1),
        y: ((yl | (yh << 8)) + 1) * (flags & 16 ? 2 : 1),
      });
    }
  }
  const timing = await s.read(0xa9, 10);
  const sensorBlock = await s.read(0xb5, 6);
  return {
    raw: { perf, pairs, timing, sensorBlock },
    settings: decode(perf, format, dpi, timing, sensorBlock),
  };
}

export function readAtk(
  device: AtkHid,
  signal: AbortSignal,
): Promise<AtkReading> {
  return withAtk(device, signal, async (s) => {
    const battery = await s.battery();
    return { ...(await snapshot(s)).settings, battery };
  });
}

const settingsOf = (x: AtkSettings): AtkSettings => ({
  hertz: x.hertz,
  stages: x.stages,
  active: x.active,
  dpiFormat: x.dpiFormat,
  dpi: x.dpi.map(({ x: dx, y }) => ({ x: dx, y })),
  debounce: x.debounce,
  motionSync: x.motionSync,
  angleSnap: x.angleSnap,
  ripple: x.ripple,
  sleep: x.sleep,
  sensor: x.sensor,
});
const same = (a: AtkSettings, b: AtkSettings) =>
  JSON.stringify(settingsOf(a)) === JSON.stringify(settingsOf(b));

const dpiBytes = (format: "A" | "B", x: number, y: number) => {
  const a = axisBytes(format, x),
    b = axisBytes(format, y);
  return checksummed([a.low, b.low, (b.nibble << 4) | a.nibble]);
};
const rowBytes = (x: number, y: number) =>
  checksummed([(x - 1) & 0xff, (x - 1) >> 8, (y - 1) & 0xff, (y - 1) >> 8, 0]);

/**
 * Change one setting: a fresh read must match what was shown; the block
 * holding the value is written once with only that value changed; success
 * only when a read back shows the target and nothing else moved.
 */
export function applyAtk(
  device: AtkHid,
  expected: AtkSettings,
  change: AtkChange,
  signal: AbortSignal,
): Promise<AtkSettings> {
  const target = settingsOf(expected);
  if (change.kind === "hertz") {
    if (!(change.value in pollingCodes))
      return Promise.reject(new Error("Unsupported polling rate."));
    target.hertz = change.value;
  } else if (change.kind === "active") {
    if (
      !Number.isInteger(change.value) ||
      change.value < 1 ||
      change.value > expected.stages
    )
      return Promise.reject(new Error("Choose an existing DPI stage."));
    target.active = change.value;
  } else if (change.kind === "dpi") {
    if (!expected.dpiFormat)
      return Promise.reject(
        new Error("BROKE does not know this model's DPI format."),
      );
    if (
      change.stage < 1 ||
      change.stage > expected.stages ||
      !validAtkDpi(change.x) ||
      !validAtkDpi(change.y)
    )
      return Promise.reject(
        new Error(
          "DPI must be 50–30,000 in steps of 50, on an existing stage.",
        ),
      );
    target.dpi[change.stage - 1] = { x: change.x, y: change.y };
  } else if (change.kind === "debounce") {
    if (!debounceSteps.includes(change.value))
      return Promise.reject(new Error("Unsupported debounce time."));
    target.debounce = change.value;
  } else if (change.kind === "sleep") {
    if (!sleepSteps.includes(change.value))
      return Promise.reject(new Error("Unsupported sleep time."));
    target.sleep = change.value;
  } else if (change.kind === "sensor") {
    if (![0, 1, 2].includes(change.value))
      return Promise.reject(new Error("Unsupported sensor mode."));
    target.sensor = change.value;
  } else target[change.kind] = change.value;
  return withAtk(
    device,
    signal,
    async (s) => {
      const { raw, settings } = await snapshot(s);
      if (!same(settings, expected))
        throw new Error(
          "Mouse settings changed since the last reading. Read again before applying.",
        );
      if (same(settings, target)) return settings;
      const blocks: Block[] = [];
      if (change.kind === "hertz" || change.kind === "active") {
        const perf = [...raw.perf];
        if (change.kind === "hertz")
          perf.splice(0, 2, ...pair(pollingCodes[change.value]));
        else perf.splice(4, 2, ...pair(change.value - 1));
        blocks.push({ address: 0x00, data: perf });
      } else if (change.kind === "dpi" && settings.dpiFormat === "M") {
        blocks.push({
          address: rowAddress(change.stage - 1),
          data: rowBytes(change.x, change.y),
        });
      } else if (change.kind === "dpi") {
        const i = Math.floor((change.stage - 1) / 2);
        const block = [...raw.pairs[i]];
        block.splice(
          ((change.stage - 1) % 2) * 4,
          4,
          ...dpiBytes(settings.dpiFormat as "A" | "B", change.x, change.y),
        );
        blocks.push({ address: pairAddresses[i], data: block });
      } else if (change.kind === "sensor") {
        const block = [...raw.sensorBlock];
        block.splice(4, 2, ...pair(change.value));
        blocks.push({ address: 0xb5, data: block });
      } else {
        const timing = [...raw.timing];
        const at = {
          debounce: 0,
          motionSync: 2,
          sleep: 4,
          angleSnap: 6,
          ripple: 8,
        }[change.kind];
        const value =
          typeof change.value === "boolean"
            ? Number(change.value)
            : change.value;
        timing.splice(at, 2, ...pair(value));
        blocks.push({ address: 0xa9, data: timing });
        // Sleep is held in two places; madr (matching the hub) sets both.
        if (change.kind === "sleep") {
          const block = [...raw.sensorBlock];
          block.splice(2, 2, ...pair(change.value));
          blocks.push({ address: 0xb5, data: block });
        }
      }
      try {
        // Each block written exactly once. Never resend an uncertain change.
        for (const block of blocks) await s.write(block);
        const { settings: result } = await snapshot(s);
        if (!same(result, target)) throw new Error("Readback did not match.");
        return result;
      } catch {
        throw new Error(
          "The change could not be confirmed. The mouse may have changed; read again before retrying.",
        );
      }
    },
    2500,
  );
}
