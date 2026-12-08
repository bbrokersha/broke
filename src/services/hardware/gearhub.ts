import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * GearHub-V5 mice (VID 0x3151): AJAZZ AJ179 PRO and AJ159 Apex, Lingbao M5
 * Pro, Attack Shark R2, R3 and X3 Pro.
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * src/gearhub/index.ts, src/drivers/gearhub/hid.ts, docs/ajazz-aj179-pro.md
 * and docs/ajazz-aj159-apex.md. Only the wire facts are used; the code is
 * BROKE's own, and BROKE has not checked these mice itself.
 *
 * VID 0x3151 belongs to an ODM, so the product id only says how the mouse is
 * reached (receiver or cable). The model is the device id the mouse answers to
 * GET_USB_VERSION. Writes are allowed only for the ids OpenMouse wrote and
 * read back on a physical mouse (AJ179 PRO, AJ159 Apex, M5 Pro, R2); the R3
 * and X3 Pro were only read and stay read-only here. Any other id is refused.
 *
 * Wire: collection 0xFFFF / 0x02, one unnumbered 64-byte feature report.
 * Commands carry a checksum in byte 7 (255 minus the sum of bytes 0..6);
 * without it the mouse answers 64 zeros. Over the receiver every command is
 * relayed: select the mouse (F6 05), wait until the receiver can send (F7),
 * send, wait until it can read, ask for the answer (FC), read. The cable
 * skips the relay. Settings sit in two 64-byte blocks that are written back
 * whole: options (D3/53: polling, debounce, ripple, sleep, lift-off, angle
 * snapping) and the DPI table (D4/54). Buttons are one slot at a time (D0/50).
 *
 * Model quirks kept here: AJAZZ mice report all eight DPI slots and mark the
 * unused ones with zero, so only the filled ones are shown while every slot
 * and colour is written back; AJAZZ swaps Back and Forward in the button
 * table; the PAW3395 offers two lift-off heights and the PAW3950 three.
 * Bluetooth (0x402C), macros, keyboard keys, stage colours and profiles are
 * not touched.
 */
export interface GearhubHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

const VENDOR = 0x3151;
/** Receivers (relay) and the cable (direct, 1000 Hz at most). */
const LINKS: Record<number, "receiver" | "cable"> = {
  0x402d: "receiver",
  0x5007: "receiver",
  0x4026: "cable",
};
type Ids = { vendorId: number | null; productId: number | null };
export const isGearhub = (d: Ids) =>
  d.vendorId === VENDOR && d.productId !== null && d.productId in LINKS;
export const gearhubInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xffff && c.usage === 0x02);

export type GearhubModel = {
  name: string;
  sensor: "PAW3395" | "PAW3950";
  max: number;
  /** Written and read back on a physical mouse in the source. */
  writes: boolean;
  /** AJAZZ: Back in slot 4, Forward in slot 3. */
  swapSide?: boolean;
  /** AJAZZ: all eight DPI slots come back, unused ones as zero. */
  capacity?: boolean;
};
const MODELS: Record<number, GearhubModel> = {
  1851: {
    name: "AJAZZ AJ179 PRO",
    sensor: "PAW3395",
    max: 26000,
    writes: true,
    swapSide: true,
    capacity: true,
  },
  1755: {
    name: "AJAZZ AJ159 Apex",
    sensor: "PAW3950",
    max: 42000,
    writes: true,
    swapSide: true,
    capacity: true,
  },
  2285: { name: "Lingbao M5 Pro", sensor: "PAW3395", max: 26000, writes: true },
  1893: {
    name: "Attack Shark R2",
    sensor: "PAW3950",
    max: 42000,
    writes: true,
  },
  1643: {
    name: "Attack Shark R3",
    sensor: "PAW3395",
    max: 26000,
    writes: false,
  },
  1660: {
    name: "Attack Shark X3 Pro",
    sensor: "PAW3395",
    max: 26000,
    writes: false,
  },
};
export const gearhubModel = (id: number) => MODELS[id] ?? null;

export const GEARHUB_RATES: Record<number, number> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 132,
  4000: 130,
  8000: 129,
};
/** Lift-off heights in millimetres, in the order of the stored index. */
export const gearhubLod = (m: GearhubModel) =>
  m.sensor === "PAW3950" ? [0.7, 1, 2] : [1, 2];
export const GEARHUB_DEBOUNCE = Array.from({ length: 11 }, (_, i) => i);
/** Seconds; 0 never sleeps. */
export const GEARHUB_SLEEP = [0, 15, 30, 60, 120, 300];
export const GEARHUB_DPI_STEP = 50;

/** Button rows in the table, and the actions BROKE offers for them. */
const BUTTONS = ["Left", "Right", "Middle", "Back", "Forward", "DPI"];
export const GEARHUB_ACTIONS: [string, number[]][] = [
  ["Left click", [1, 0, 0xf0, 0]],
  ["Right click", [1, 0, 0xf1, 0]],
  ["Middle click", [1, 0, 0xf2, 0]],
  ["Back", [1, 0, 0xf3, 0]],
  ["Forward", [1, 0, 0xf4, 0]],
  ["DPI cycle", [20, 0, 0, 0]],
  ["DPI +", [20, 0, 1, 0]],
  ["DPI −", [0, 2, 0, 20]],
  ["Disabled", [0, 0, 0, 0]],
];
/** A key, combination or macro set in the vendor app. */
export const GEARHUB_CUSTOM = "Custom";
const slotOf = (m: GearhubModel, i: number) =>
  m.swapSide && i === 3 ? 4 : m.swapSide && i === 4 ? 3 : i;

export type GearhubState = {
  model: GearhubModel;
  link: "receiver" | "cable";
  firmware: string | null;
  battery: number | null;
  rates: number[];
  hertz: number | null;
  /** The filled stages only. */
  stages: { x: number; y: number }[];
  /** From 1, among the filled stages; null when the active slot is empty. */
  active: number | null;
  lod: number | null;
  debounce: number | null;
  angleSnap: boolean;
  ripple: boolean;
  sleep: number;
  buttons: { name: string; action: string }[] | null;
};
export type GearhubChange =
  | { kind: "hertz" | "lod" | "debounce" | "sleep"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "angleSnap" | "ripple"; value: boolean }
  | { kind: "button"; index: number; action: string };

const pause = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

const CMD = {
  firmware: 0x80,
  deviceId: 0x8f,
  getOptions: 0xd3,
  setOptions: 0x53,
  getDpi: 0xd4,
  setDpi: 0x54,
  getKeys: 0xd0,
  setKey: 0x50,
};
const O = {
  rate: 9,
  debounce: 10,
  flags: 12,
  sleepBt: 40,
  sleep: 44,
  lod: 52,
  snap: 53,
};
const RIPPLE = 1 << 2;

/** Checksum into byte 7: 255 minus the sum of bytes 0..6. */
export function gearhubFrame(bytes: ArrayLike<number>) {
  const out = new Uint8Array(64);
  out.set(Array.from(bytes).slice(0, 64));
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += out[i];
  out[7] = (255 - (sum & 255)) & 255;
  return out;
}

type Io = {
  ask: (bytes: number[], echoes?: boolean) => Promise<Uint8Array>;
  write: (frame: Uint8Array) => Promise<void>;
  status: () => Promise<Uint8Array>;
  link: "receiver" | "cable";
};

async function withGearhub<T>(
  device: GearhubHid,
  run: (io: Io) => Promise<T>,
  scale: number,
): Promise<T> {
  if (!isGearhub(device) || !gearhubInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close the vendor app and try again.",
    );
  const link = LINKS[device.productId!];
  const wait = (ms: number) => pause(ms * scale);
  const send = (bytes: ArrayLike<number>) => {
    const buf = new Uint8Array(64);
    buf.set(Array.from(bytes).slice(0, 64));
    return device.sendFeatureReport(0, buf);
  };
  const read = async () => {
    const v = await device.receiveFeatureReport(0);
    const raw = Uint8Array.from(
      new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
    );
    // Some hosts put the (zero) report id in front.
    return raw.length > 64 && raw[0] === 0 ? raw.subarray(1, 65) : raw;
  };
  const status = async () => {
    await send([0xf7]);
    await wait(10);
    return read();
  };
  let selected = false;
  const ready = async (dir: "send" | "read") => {
    if (!selected) {
      await send([0xf6, 0x05]);
      await wait(50);
      selected = true;
    }
    for (let i = 0; i < 8; i++) {
      await wait(100);
      const r = await status();
      if (dir === "send" ? r[5] === 1 : r[0] === 1) return;
    }
    throw new Error(
      `The receiver never became ready to ${dir}. Move the mouse and read again.`,
    );
  };
  const ask = async (bytes: number[], echoes = true) => {
    const frame = gearhubFrame(bytes);
    if (link === "receiver") {
      await ready("send");
      await send(frame);
      await ready("read");
      await send([0xfc]);
    } else await send(frame);
    await wait(10);
    const r = await read();
    if (r.length < 64) throw new Error("The mouse sent a short reply.");
    if (r.every((b) => b === 0))
      throw new Error("The mouse did not answer. Move it and read again.");
    if (echoes && r[0] !== bytes[0])
      throw new Error("The mouse answered another request. Read again.");
    return r;
  };
  const write = async (frame: Uint8Array) => {
    if (link === "receiver") await ready("send");
    await send(gearhubFrame(frame));
    await wait(link === "receiver" ? 120 : 60);
  };
  await device.open();
  try {
    return await run({ ask, write, status, link });
  } finally {
    await device.close().catch(() => {});
  }
}

type Raw = { state: GearhubState; dpi: Uint8Array; options: Uint8Array };

/** Wire slots of the stages shown; AJAZZ leaves unused ones at zero. */
const filledSlots = (m: GearhubModel, dpi: Uint8Array) =>
  Array.from({ length: Math.min(dpi[3], 8) }, (_, i) => i).filter(
    (i) =>
      !m.capacity ||
      dpi[8 + i * 2] ||
      dpi[9 + i * 2] ||
      dpi[24 + i * 2] ||
      dpi[25 + i * 2],
  );

async function readAll(io: Io): Promise<Raw> {
  let battery: number | null = null;
  if (io.link === "receiver") {
    const r = await io.status();
    if (r[4] !== 0)
      throw new Error(
        "The receiver has no mouse linked (asleep, off, or on another connection). Move the mouse and read again.",
      );
    battery = r[2] > 0 && r[2] <= 100 ? r[2] : null;
  }
  const id = await io.ask([CMD.deviceId]);
  const deviceId = (id[1] | (id[2] << 8) | (id[3] << 16) | (id[4] << 24)) >>> 0;
  const model = gearhubModel(deviceId);
  if (!model)
    throw new Error(
      `The mouse reports a model BROKE does not know (id ${deviceId}). Nothing was changed.`,
    );
  let firmware: string | null = null;
  try {
    const f = await io.ask([CMD.firmware]);
    if (f[1] || f[2]) firmware = `${f[2]}.${String(f[1]).padStart(2, "0")}`;
  } catch {
    // The version is shown when the mouse gives it; settings do not need it.
  }
  const dpi = await io.ask([CMD.getDpi, 0]);
  const slots = filledSlots(model, dpi);
  if (!slots.length) throw new Error("The mouse reported no DPI stages.");
  const stage = (i: number) => ({
    x: dpi[8 + i * 2] | (dpi[9 + i * 2] << 8),
    y: dpi[24 + i * 2] | (dpi[25 + i * 2] << 8),
  });
  const options = await io.ask([CMD.getOptions]);
  let keys: Uint8Array | null = null;
  for (let i = 0; i < 2 && !keys; i++) {
    try {
      const r = await io.ask([CMD.getKeys, 0], false);
      // A command id first means an earlier answer was still waiting.
      if (r[0] < 0x80) keys = r;
    } catch {
      // Asked once more; without it the buttons are not offered.
    }
  }
  const hertz = Object.entries(GEARHUB_RATES).find(
    ([, c]) => c === options[O.rate],
  );
  const cap = io.link === "cable" ? 1000 : 8000;
  const state: GearhubState = {
    model,
    link: io.link,
    firmware,
    battery,
    rates: Object.keys(GEARHUB_RATES)
      .map(Number)
      .filter((r) => r <= cap),
    hertz: hertz ? Number(hertz[0]) : null,
    stages: slots.map(stage),
    active: slots.includes(dpi[2]) ? slots.indexOf(dpi[2]) + 1 : null,
    lod: gearhubLod(model)[options[O.lod]] ?? null,
    debounce: options[O.debounce] <= 10 ? options[O.debounce] : null,
    angleSnap: options[O.snap] !== 0,
    ripple: (options[O.flags] & RIPPLE) !== 0,
    sleep: options[O.sleep] | (options[O.sleep + 1] << 8),
    buttons: keys
      ? BUTTONS.map((name, i) => {
          const o = slotOf(model, i) * 4;
          const v = [...keys.subarray(o, o + 4)];
          const hit = GEARHUB_ACTIONS.find(([, a]) =>
            a.every((b, j) => b === v[j]),
          );
          return { name, action: hit ? hit[0] : GEARHUB_CUSTOM };
        })
      : null,
  };
  return { state, dpi, options };
}

export const readGearhub = (device: GearhubHid, scale = 1) =>
  withGearhub(device, async (io) => (await readAll(io)).state, scale);

export function checkGearhub(change: GearhubChange, s: GearhubState) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  if (!s.model.writes)
    fail(
      `${s.model.name} was only read in the source notes, so BROKE does not write to it.`,
    );
  if (change.kind === "active" || change.kind === "dpi") {
    const stage = change.kind === "dpi" ? change.stage : change.value;
    if (!s.stages[stage - 1])
      fail(`The mouse has ${s.stages.length} DPI stages.`);
  }
  if (change.kind === "dpi") {
    const v = change.value;
    if (
      !Number.isInteger(v) ||
      v < GEARHUB_DPI_STEP ||
      v > s.model.max ||
      v % GEARHUB_DPI_STEP
    )
      fail(`DPI is 50 to ${s.model.max} in steps of 50.`);
  }
  if (change.kind === "hertz" && !s.rates.includes(change.value))
    fail("This connection does not offer that polling rate.");
  if (change.kind === "lod" && !gearhubLod(s.model).includes(change.value))
    fail("That lift-off distance is not offered for this sensor.");
  if (change.kind === "debounce" && !GEARHUB_DEBOUNCE.includes(change.value))
    fail("Debounce is 0–10 ms.");
  if (change.kind === "sleep" && !GEARHUB_SLEEP.includes(change.value))
    fail("Choose a listed sleep time.");
  if (change.kind === "button") {
    const buttons = s.buttons;
    if (!buttons?.[change.index]) fail("The mouse did not report its buttons.");
    if (!GEARHUB_ACTIONS.some(([n]) => n === change.action))
      fail("Choose a listed action.");
    const left = buttons!.some(
      (b, i) =>
        (i === change.index ? change.action : b.action) === "Left click",
    );
    if (!left) fail("Keep Left click on at least one button.");
  }
}

function holds(change: GearhubChange, s: GearhubState) {
  if (change.kind === "dpi") {
    const st = s.stages[change.stage - 1];
    return st?.x === change.value && st?.y === change.value;
  }
  if (change.kind === "button")
    return s.buttons?.[change.index]?.action === change.action;
  return s[change.kind] === change.value;
}

/** The DPI table frame with one change; every slot and colour kept. */
function dpiFrame(
  m: GearhubModel,
  dpi: Uint8Array,
  change: Extract<GearhubChange, { kind: "dpi" | "active" }>,
) {
  const slots = filledSlots(m, dpi);
  const frame = new Uint8Array(64);
  frame.set(dpi.subarray(8, 64), 8);
  frame.set([CMD.setDpi, 0, dpi[2], Math.min(dpi[3], 8)]);
  if (change.kind === "active") frame[2] = slots[change.value - 1];
  else {
    const slot = slots[change.stage - 1];
    const v = [change.value & 255, change.value >> 8];
    frame.set(v, 8 + slot * 2);
    frame.set(v, 24 + slot * 2);
  }
  return frame;
}

/** The options block with one change, stamped as the vendor app does. */
function optionsFrame(
  m: GearhubModel,
  options: Uint8Array,
  change: Exclude<GearhubChange, { kind: "dpi" | "active" | "button" }>,
) {
  const frame = new Uint8Array(64);
  frame.set(options.subarray(8, 64), 8);
  frame[0] = CMD.setOptions;
  frame[17] = 255;
  frame[18] = 8;
  if (change.kind === "hertz") frame[O.rate] = GEARHUB_RATES[change.value];
  if (change.kind === "debounce") frame[O.debounce] = change.value;
  if (change.kind === "lod") frame[O.lod] = gearhubLod(m).indexOf(change.value);
  if (change.kind === "angleSnap") frame[O.snap] = Number(change.value);
  if (change.kind === "ripple")
    frame[O.flags] = change.value
      ? frame[O.flags] | RIPPLE
      : frame[O.flags] & ~RIPPLE;
  if (change.kind === "sleep") {
    // Both link timers, as the vendor app keeps them.
    const v = [change.value & 255, change.value >> 8];
    frame.set(v, O.sleep);
    frame.set(v, O.sleepBt);
  }
  return frame;
}

/** Fresh read, one write, full read back. */
export const applyGearhub = (
  device: GearhubHid,
  change: GearhubChange,
  scale = 1,
): Promise<GearhubState> =>
  withGearhub(
    device,
    async (io) => {
      const { state: s, dpi, options } = await readAll(io);
      checkGearhub(change, s);
      if (change.kind === "dpi" || change.kind === "active")
        await io.write(dpiFrame(s.model, dpi, change));
      else if (change.kind === "button") {
        const frame = new Uint8Array(64);
        frame.set([CMD.setKey, 0, slotOf(s.model, change.index)]);
        frame.set(GEARHUB_ACTIONS.find(([n]) => n === change.action)![1], 8);
        await io.write(frame);
      } else await io.write(optionsFrame(s.model, options, change));
      const after = (await readAll(io)).state;
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    scale,
  );
