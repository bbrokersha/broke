import { released } from "./release";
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
  /** A command and its whole reply, from the command byte. */
  ask: (cmd: number, data?: number[]) => Promise<number[]>;
  /** A command sent the way writes go, with no reply expected. */
  send: (cmd: number, data: number[]) => Promise<void>;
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
  if (!(await released(device)))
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
    const askData = async (cmd: number, data: number[] = []) => {
      const r = await ask(atkPacket(cmd, 0, data));
      return Array.from(new Uint8Array(r.buffer, r.byteOffset, r.byteLength));
    };
    const send = async (cmd: number, data: number[]) => {
      if (signal.aborted) throw new Error("Mouse operation cancelled.");
      await command(atkPacket(cmd, 0, data));
      await new Promise((r) => setTimeout(r, 100));
    };
    return await run({ format, read, write, battery, ask: askData, send });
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

/*
 * Buttons, macros and onboard profiles.
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/atk/index.ts, src/drivers/atk/hid.ts and docs/atk-testing.md, which
 * follow ATK HUB 3.2.29. OpenMouse wrote and read these back on a wired
 * VXE R1 (all four banks, button records, a macro slot). BROKE was not
 * checked on any ATK mouse, and other models may lay their memory out
 * differently, so:
 *  - the button editor opens only when all six records sum to 0x55 and
 *    carry a known class; anything else stays untouched;
 *  - profiles are offered only when the mouse answers GetCurrentConfig
 *    (0x0E) with a bank 0–3;
 *  - every write is read back; a macro slot that fails is put back.
 *
 * Button records at 0x60, 0x64 … 0x74: [class, value 1, value 2, check].
 * Macro slots at 0x300 + 384 × slot (12 slots): a 31-byte header, the action
 * count, five-byte actions [state | type, value, 0, delay BE16], a checksum.
 * Shortcut slots, lighting, fire and report-rate classes are not written.
 */
export const ATK_BUTTONS = [
  "Left",
  "Right",
  "Middle",
  "Back",
  "Forward",
  "DPI / bottom",
] as const;
export type AtkAction = { klass: number; v1: number; v2: number };
/** The standard actions ATK HUB offers, and how each is stored. */
export const ATK_ACTIONS: { id: string; label: string; action: AtkAction }[] = [
  ["disabled", "Disabled", 0x00, 0x00],
  ["left", "Left click", 0x01, 0x01],
  ["right", "Right click", 0x01, 0x02],
  ["middle", "Middle click", 0x01, 0x04],
  ["back", "Back", 0x01, 0x08],
  ["forward", "Forward", 0x01, 0x10],
  ["dpi-cycle", "DPI cycle", 0x02, 0x01],
  ["dpi-up", "DPI up", 0x02, 0x02],
  ["dpi-down", "DPI down", 0x02, 0x03],
  ["scroll-left", "Scroll left", 0x03, 0x01],
  ["scroll-right", "Scroll right", 0x03, 0x02],
  ["wheel-up", "Wheel up", 0x0b, 0x01],
  ["wheel-down", "Wheel down", 0x0b, 0x02],
].map(([id, label, klass, v1]) => ({
  id: id as string,
  label: label as string,
  action: { klass: klass as number, v1: v1 as number, v2: 0 },
}));
const MACRO_CLASS = 0x06;
/** Classes BROKE can show; others (shortcut, fire, lighting…) are kept. */
const KNOWN_CLASSES = [0x00, 0x01, 0x02, 0x03, 0x06, 0x0b];
/** How a macro button plays, stored in the record's value 2. */
export const ATK_MACRO_MODES = [
  { value: 0, label: "Once" },
  { value: 254, label: "While held" },
  { value: 253, label: "Until pressed again" },
  { value: 255, label: "Until any key" },
] as const;
export const ATK_MACRO_SLOTS = 12;
export const ATK_MACRO_MAX = 70;

export type MacroStep = {
  kind:
    | "key-down"
    | "key-up"
    | "mouse-down"
    | "mouse-up"
    | "wheel-up"
    | "wheel-down";
  /** HID keyboard usage, or the mouse button mask 1/2/4/8/16. */
  code: number;
  /** Delay after the step, ms. */
  delay: number;
};
export const MACRO_MOUSE = [
  { code: 1, label: "Left" },
  { code: 2, label: "Right" },
  { code: 4, label: "Middle" },
  { code: 8, label: "Back" },
  { code: 16, label: "Forward" },
];

export function atkActionLabel(a: AtkAction) {
  if (a.klass === MACRO_CLASS)
    return `Macro ${a.v1 + 1} (${
      ATK_MACRO_MODES.find((m) => m.value === a.v2)?.label ?? `mode ${a.v2}`
    })`;
  return (
    ATK_ACTIONS.find(
      (x) =>
        x.action.klass === a.klass &&
        x.action.v1 === a.v1 &&
        x.action.v2 === a.v2,
    )?.label ?? `Other (class ${a.klass})`
  );
}

const BUTTON_BASE = 0x60;
const MACRO_BASE = 0x300;
const MACRO_SLOT = 384;
const MACRO_HEADER = [8, ...Array(8).fill(2), ...Array(22).fill(255)];

/** Pack a macro into its slot bytes (header, count, actions, checksum). */
export function packAtkMacro(steps: MacroStep[]): number[] {
  const records: number[] = [];
  const delay = (ms: number) => [(ms >> 8) & 255, ms & 255];
  steps.forEach((step, i) => {
    if (!Number.isInteger(step.delay) || step.delay < 0 || step.delay > 0xffff)
      throw new Error("A macro delay is 0 to 65535 ms.");
    // The firmware drops a step whose gap is under 20 ms (OpenMouse).
    const d = delay(
      i === steps.length - 1 ? step.delay : Math.max(20, step.delay),
    );
    if (step.kind === "wheel-up" || step.kind === "wheel-down")
      records.push(
        6,
        step.kind === "wheel-down" ? 255 : 1,
        0,
        ...d,
        6,
        0,
        0,
        ...d,
      );
    else if (step.kind === "mouse-down" || step.kind === "mouse-up") {
      if (!MACRO_MOUSE.some((m) => m.code === step.code))
        throw new Error("A macro mouse step needs a listed button.");
      records.push(
        (step.kind === "mouse-up" ? 0x40 : 0x80) | 4,
        step.code,
        0,
        ...d,
      );
    } else {
      if (!Number.isInteger(step.code) || step.code < 1 || step.code > 255)
        throw new Error("A macro key step needs a key.");
      records.push(
        (step.kind === "key-up" ? 0x40 : 0x80) | 1,
        step.code,
        0,
        ...d,
      );
    }
  });
  const count = records.length / 5;
  if (count > ATK_MACRO_MAX)
    throw new Error(`A macro holds at most ${ATK_MACRO_MAX} actions.`);
  const payload = [count, ...records];
  payload.push((0x55 - payload.reduce((a, b) => a + b, 0)) & 0xff);
  return [...MACRO_HEADER, ...payload];
}

/** Decode a slot's actions; anything BROKE cannot edit is refused. */
export function unpackAtkMacro(count: number, records: number[]): MacroStep[] {
  const steps: MacroStep[] = [];
  for (let i = 0; i < count; i++) {
    const [status, value, v2, hi, lo] = records.slice(i * 5, i * 5 + 5);
    const type = status & 7,
      down = (status & 0x80) !== 0,
      up = (status & 0x40) !== 0,
      delay = (hi << 8) | lo;
    if (v2 !== 0) throw new Error("This macro has steps BROKE cannot edit.");
    if ((type === 1 || type === 4) && down !== up) {
      steps.push({
        kind: `${type === 1 ? "key" : "mouse"}-${down ? "down" : "up"}`,
        code: value,
        delay,
      });
      continue;
    }
    if (type === 6 && !down && !up && (value === 1 || value === 255)) {
      const [s2, v, , h2, l2] = records.slice(i * 5 + 5, i * 5 + 10);
      if (s2 !== 6 || v !== 0 || ((h2 << 8) | l2) !== delay)
        throw new Error("This macro has a wheel step without its release.");
      steps.push({
        kind: value === 1 ? "wheel-up" : "wheel-down",
        code: 0,
        delay,
      });
      i++;
      continue;
    }
    throw new Error("This macro has steps BROKE cannot edit.");
  }
  return steps;
}

export type AtkExtras = {
  /** The six button records, or null when they do not check out. */
  buttons: AtkAction[] | null;
  /** Active onboard profile 1–4, or null when the mouse does not say. */
  profile: number | null;
};

async function readButtons(s: Session): Promise<AtkAction[] | null> {
  const bytes: number[] = [];
  for (let at = 0; at < 24; at += 8)
    bytes.push(...(await s.read(BUTTON_BASE + at, 8)));
  const records = Array.from({ length: 6 }, (_, i) =>
    bytes.slice(i * 4, i * 4 + 4),
  );
  if (!records.every((r) => checks(r) && KNOWN_CLASSES.includes(r[0])))
    return null;
  return records.map(([klass, v1, v2]) => ({ klass, v1, v2 }));
}
async function readProfile(s: Session): Promise<number | null> {
  try {
    const d = await s.ask(0x0e);
    return d[0] === 0x0e && d[1] === 0 && d[4] >= 1 && d[5] < 4
      ? d[5] + 1
      : null;
  } catch {
    return null;
  }
}

/** Buttons and the active profile; nothing is written. */
export const readAtkExtras = (device: AtkHid, signal: AbortSignal) =>
  withAtk(device, signal, async (s): Promise<AtkExtras> => ({
    profile: await readProfile(s),
    buttons: await readButtons(s),
  }));

async function writeButton(s: Session, index: number, a: AtkAction) {
  const at = BUTTON_BASE + Math.floor(index / 2) * 8;
  const block = await s.read(at, 8);
  const record = checksummed([a.klass, a.v1, a.v2]);
  block.splice((index % 2) * 4, 4, ...record);
  await s.write({ address: at, data: block });
  const back = await readButtons(s);
  const got = back?.[index];
  if (!got || got.klass !== a.klass || got.v1 !== a.v1 || got.v2 !== a.v2)
    throw new Error("The mouse did not confirm the new button.");
  return back!;
}

/** Give one button a standard action; read back. */
export function setAtkButton(
  device: AtkHid,
  index: number,
  action: AtkAction,
  signal: AbortSignal,
) {
  if (
    !ATK_ACTIONS.some(
      (x) => x.action.klass === action.klass && x.action.v1 === action.v1,
    )
  )
    return Promise.reject(new Error("Choose a listed action."));
  if (index < 0 || index >= ATK_BUTTONS.length)
    return Promise.reject(new Error("Choose one of the six buttons."));
  return withAtk(
    device,
    signal,
    async (s) => {
      if (!(await readButtons(s)))
        throw new Error(
          "The button table did not check out. Nothing was changed.",
        );
      return writeButton(s, index, action);
    },
    2500,
  );
}

async function readSlot(s: Session, slot: number, length: number) {
  const base = MACRO_BASE + slot * MACRO_SLOT;
  const out: number[] = [];
  for (let at = 0; at < length; at += 10)
    out.push(...(await s.read(base + at, Math.min(10, length - at))));
  return out;
}
async function writeSlot(s: Session, slot: number, bytes: number[]) {
  const base = MACRO_BASE + slot * MACRO_SLOT;
  for (let at = 0; at < bytes.length; at += 10)
    await s.write({ address: base + at, data: bytes.slice(at, at + 10) });
}

/** One macro slot's steps (empty when the slot is empty). */
export function readAtkMacro(
  device: AtkHid,
  slot: number,
  signal: AbortSignal,
) {
  if (slot < 0 || slot >= ATK_MACRO_SLOTS)
    return Promise.reject(new Error("Choose one of the 12 macro slots."));
  return withAtk(device, signal, async (s) => {
    const base = MACRO_BASE + slot * MACRO_SLOT;
    const [count] = await s.read(base + 31, 1);
    if (count === 0) return [] as MacroStep[];
    if (count > ATK_MACRO_MAX)
      throw new Error("This macro slot reads as damaged.");
    const rest = await readSlot(s, slot, 32 + count * 5 + 1);
    const body = rest.slice(31);
    if ((body.reduce((a, b) => a + b, 0) & 0xff) !== 0x55)
      throw new Error("This macro slot failed its checksum.");
    return unpackAtkMacro(count, body.slice(1, 1 + count * 5));
  });
}

/**
 * Store a macro in a slot and bind it to a button: the slot is captured,
 * written, read back (put back if it does not match), then the button
 * record is written and read back.
 */
export function setAtkMacro(
  device: AtkHid,
  button: number,
  slot: number,
  mode: number,
  steps: MacroStep[],
  signal: AbortSignal,
) {
  let table: number[];
  try {
    if (!steps.length) throw new Error("Record at least one step.");
    if (button < 0 || button >= ATK_BUTTONS.length)
      throw new Error("Choose one of the six buttons.");
    if (slot < 0 || slot >= ATK_MACRO_SLOTS)
      throw new Error("Choose one of the 12 macro slots.");
    if (!ATK_MACRO_MODES.some((m) => m.value === mode))
      throw new Error("Choose a listed play mode.");
    table = packAtkMacro(steps);
  } catch (e) {
    return Promise.reject(e);
  }
  return withAtk(
    device,
    signal,
    async (s) => {
      const buttons = await readButtons(s);
      if (!buttons)
        throw new Error(
          "The button table did not check out. Nothing was changed.",
        );
      const before = await readSlot(s, slot, table.length);
      try {
        await writeSlot(s, slot, table);
        // The vendor may rewrite the header; the actions must match.
        const back = await readSlot(s, slot, table.length);
        if (back.slice(31).some((b, i) => b !== table[31 + i]))
          throw new Error("The macro did not read back.");
      } catch {
        await writeSlot(s, slot, before).catch(() => {});
        throw new Error(
          "The macro could not be confirmed; the slot was put back. Read again before retrying.",
        );
      }
      return writeButton(s, button, { klass: MACRO_CLASS, v1: slot, v2: mode });
    },
    3000,
  );
}

/** Switch the onboard profile (bank 1–4) and confirm it. */
export function setAtkProfile(
  device: AtkHid,
  profile: number,
  signal: AbortSignal,
) {
  if (!Number.isInteger(profile) || profile < 1 || profile > 4)
    return Promise.reject(new Error("Choose profile 1 to 4."));
  return withAtk(
    device,
    signal,
    async (s) => {
      if ((await readProfile(s)) === null)
        throw new Error("The mouse does not report onboard profiles.");
      await s.send(0x0f, [profile - 1]);
      if ((await readProfile(s)) !== profile)
        throw new Error("The mouse did not confirm the profile.");
      return profile;
    },
    2500,
  );
}
