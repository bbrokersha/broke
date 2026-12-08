import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import type { AtkHid } from "./atk";
import { atkFf05, atkFf05Receivers } from "./atkDevices";

/**
 * Newer ATK / VXE mice on the 0xFF05 interface ("NK" / Nearlink models).
 *
 * Sources, read 2026-12-05:
 *  - atkctl (github.com/cobanov/atkctl, 1755d85, MIT): protocol notes read
 *    from ATK Hub 3.2.27, with replies recorded from an ATK A9 Plus NK and
 *    its NK NANO dongle; model ids and receiver ids.
 *  - OpenATK (github.com/SunnybeeXD/OpenATK, f39989b, MIT): the same frame,
 *    command ids and DPI table, recovered from ATK's web configurator.
 * Implemented from those descriptions. NOT checked on a physical mouse by
 * BROKE.
 *
 * Request: output report 8, 63 bytes after the id:
 *   [checksum, 0x72, param length, 0, target, command, length, payload…]
 *   checksum = low byte of the sum of bytes 1…62; target 1 = the mouse
 *   behind a receiver.
 * Reply: input report 8 without the checksum byte:
 *   [0x72, status (0xFF = error), sequence, target, command, length, value…]
 *
 * Pairing, factory reset and firmware commands are never sent.
 */
export const ATK_NK_RATE_CODES: Record<number, number> = {
  1000: 0,
  500: 1,
  250: 2,
  125: 3,
  8000: 4,
  4000: 5,
  2000: 6,
};
/** Connection type reply → link and the highest rate it carries. */
const LINKS: [wired: boolean, maxHz: number][] = [
  [false, 1000],
  [false, 4000],
  [true, 1000],
  [true, 8000],
  [false, 2000],
  [false, 8000],
  [true, 2000],
  [true, 4000],
];
export const ATK_NK_SLEEP = [30, 60, 120, 180, 300, 1200, 1500, 1800];
export const ATK_NK_DEBOUNCE = [0, 1, 2, 4, 8, 15, 20];
/**
 * Lift-off level 4–11 is 1.0–1.7 mm. Levels 1–3 mean 0.7–0.9 mm on sensors
 * with the continuous range, but 1 mm / 2 mm / 0.7 mm on the others, and the
 * mouse does not report its sensor. So BROKE changes the distance only when
 * the stored level is 4 or more, and only within 4–11.
 */
export const ATK_NK_LIFT = [4, 5, 6, 7, 8, 9, 10, 11];
export const liftMm = (level: number) => (level + 6) / 10;
export const validNkDpi = (v: number) =>
  Number.isInteger(v) && v >= 50 && v <= 26000 && v % 50 === 0;

/** [command, param length, payload length], as ATK Hub sends them. */
const COMMANDS = {
  rate: [0x01, 3, 1],
  dpi: [0x02, 12, 10],
  lift: [0x03, 4, 2],
  battery: [0x07, 2, 1],
  config: [0x09, 19, 17],
  angleSnap: [0x0b, 3, 1],
  ripple: [0x0c, 3, 1],
  motionSync: [0x0d, 3, 1],
  charging: [0x0f, 2, 1],
  sleep: [0x15, 5, 2],
  debounce: [0x16, 3, 1],
  memory: [0x17, 10, 13],
  connection: [0x1a, 2, 1],
  firmware: [0x1c, 5, 3],
  link: [0x81, 3, 1],
  receiverFirmware: [0x88, 5, 3],
  mouseIdViaReceiver: [0x89, 8, 6],
} as const;
export type NkCommand = keyof typeof COMMANDS;
/** Answered by the receiver itself, so addressed to target 0. */
const RECEIVER_COMMANDS: NkCommand[] = [
  "connection",
  "link",
  "receiverFirmware",
];

/** ATK Hub's company and model ids → mouse product id (atkctl Catalog). */
const NK_MOUSE_IDS: Record<string, number> = {
  "1:1": 0x1154,
  "2:1": 0x11db,
  "1:2": 0x1211,
  "2:5": 0x1213,
  "2:6": 0x1214,
  "2:7": 0x1215,
  "2:2": 0x1222,
  "2:3": 0x1223,
  "2:4": 0x1224,
  "1:3": 0x123a,
  "2:8": 0x124c,
  "2:9": 0x124d,
  "1:4": 0x1251,
  "2:13": 0x1263,
  "2:14": 0x1264,
  "1:16": 0x1268,
  "2:15": 0x127b,
  "1:9": 0x1287,
  "1:6": 0x1288,
  "1:7": 0x128f,
  "2:16": 0x1299,
  "2:17": 0x129a,
  "8:1": 0x129e,
  "2:19": 0x12b1,
  "1:10": 0x12ce,
  "2:20": 0x12d0,
  "2:21": 0x12d2,
  "1:12": 0x12d9,
  "2:22": 0x12dc,
  "1:13": 0x12de,
  "2:23": 0x12e1,
  "2:25": 0x12e3,
  "1:14": 0x12ec,
  "1:15": 0x12f1,
  "2:26": 0x1300,
  "2:27": 0x1301,
  "1:17": 0x1304,
  "2:29": 0x1305,
  "2:30": 0x1306,
  "1:19": 0x1307,
  "1:18": 0x1308,
  "2:33": 0x130e,
  "2:32": 0x130f,
  "2:31": 0x1310,
  "2:28": 0x1311,
  "1:21": 0x1312,
  "1:22": 0x1314,
  "2:34": 0x1337,
  "2:35": 0x1338,
};

type Ids = { vendorId: number | null; productId: number | null };
const find = (list: readonly (readonly [number, number, string])[], d: Ids) =>
  list.find(([v, p]) => v === d.vendorId && p === d.productId);
export const isAtkNkReceiver = (d: Ids) => !!find(atkFf05Receivers, d);
/** A 0xFF05 mouse or one of its receivers. */
export const isAtkNk = (d: Ids) => !!find(atkFf05, d) || isAtkNkReceiver(d);
export const atkNkName = (d: Ids) =>
  (find(atkFf05, d) ?? find(atkFf05Receivers, d))?.[2] ?? null;
export const atkNkInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff05 && c.usage === 1);

export function nkPacket(
  command: NkCommand,
  target: 0 | 1,
  payload: number[] = [],
) {
  const [id, param, length] = COMMANDS[command];
  const p = new Uint8Array(63);
  p.set([0, 0x72, param, 0, target, id, length]);
  p.set(payload, 7);
  p[0] = p.reduce((sum, b) => sum + b, 0) & 0xff;
  return p;
}

export type NkStage = { x: number; y: number; rgb: [number, number, number] };
export type NkState = {
  /** From the mouse's own id through a receiver, else from the product id. */
  model: string;
  viaReceiver: boolean;
  firmware: string;
  receiverFirmware: string | null;
  link: { wired: boolean; maxHz: number } | null;
  battery: { percent: number; charging: boolean };
  profile: number;
  hertz: number | null;
  lift: number;
  motionSync: boolean;
  angleSnap: boolean;
  ripple: boolean;
  sleep: number;
  debounce: number;
  stages: NkStage[];
  /** Active stage, from 0. */
  active: number;
};
export type NkChange =
  | { kind: "hertz"; value: number }
  | { kind: "lift"; value: number }
  | { kind: "motionSync" | "angleSnap" | "ripple"; value: boolean }
  | { kind: "sleep"; value: number }
  | { kind: "debounce"; value: number }
  | { kind: "active"; value: number }
  | { kind: "dpi"; stage: number; x: number; y: number };

type Ask = (command: NkCommand, payload?: number[]) => Promise<number[]>;

async function withNk<T>(
  device: AtkHid,
  run: (ask: Ask, viaReceiver: boolean) => Promise<T>,
  timeout: number,
): Promise<T> {
  if (!isAtkNk(device) || !atkNkInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again by cable or its 2.4 GHz receiver (not Bluetooth).",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close ATK Hub and other tools, then try again.",
    );
  const viaReceiver = isAtkNkReceiver(device);
  let waiting: { id: number; done: (data: number[] | null) => void } | null =
    null;
  const listener = (event: Event) => {
    const { reportId, data } = event as unknown as {
      reportId: number;
      data: DataView;
    };
    if (reportId !== 8 || !waiting) return;
    const bytes = Array.from(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
    // 0x72 marks a reply; the mouse's own notices start with a checksum.
    if (bytes[0] === 0x72 && bytes[4] === waiting.id) waiting.done(bytes);
  };
  const ask: Ask = async (command, payload = []) => {
    const target = viaReceiver && !RECEIVER_COMMANDS.includes(command) ? 1 : 0;
    const packet = nkPacket(command, target, payload);
    for (let attempt = 0; attempt < 3; attempt++) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const reply = new Promise<number[] | null>((resolve) => {
        waiting = { id: COMMANDS[command][0], done: resolve };
        timer = setTimeout(() => resolve(null), timeout);
      });
      try {
        await device.sendReport(8, packet);
        const bytes = await reply;
        if (!bytes) continue;
        if (bytes[1] === 0xff)
          throw new Error("The mouse rejected the request.");
        return bytes.slice(6);
      } finally {
        clearTimeout(timer);
        waiting = null;
      }
    }
    throw new Error(
      viaReceiver
        ? "The mouse did not answer through the receiver. Wake it and try again."
        : "The mouse did not answer.",
    );
  };
  await device.open();
  device.addEventListener("inputreport", listener);
  try {
    if (viaReceiver && (await ask("link"))[0] !== 1)
      throw new Error(
        "The receiver has no mouse connected (asleep, off or not paired). Wake the mouse and try again.",
      );
    return await run(ask, viaReceiver);
  } finally {
    device.removeEventListener("inputreport", listener);
    await device.close().catch(() => {});
  }
}

const u16 = (b: number[], at: number) => b[at] | (b[at + 1] << 8);

/** 70 bytes of settings memory from address 1: active, count, 8 slots. */
async function readStages(ask: Ask) {
  const bytes: number[] = [];
  for (let block = 0; block < 7; block++) {
    const address = 1 + block * 10;
    const r = await ask("memory", [address & 0xff, address >> 8, 10]);
    if (u16(r, 0) !== address)
      throw new Error("The mouse answered for another address.");
    bytes.push(...r.slice(3, 13));
  }
  const stages: NkStage[] = [];
  for (let i = 0; i < Math.min(bytes[1], 8); i++) {
    const at = 2 + i * 8;
    if (!u16(bytes, at)) break;
    stages.push({
      x: u16(bytes, at),
      y: u16(bytes, at + 2),
      rgb: [bytes[at + 6], bytes[at + 5], bytes[at + 4]],
    });
  }
  if (!stages.length || bytes[0] >= stages.length)
    throw new Error("The mouse returned an unexpected DPI table.");
  return { stages, active: bytes[0] };
}

async function readState(
  device: AtkHid,
  ask: Ask,
  viaReceiver: boolean,
): Promise<NkState> {
  const version = (r: number[]) => `${r[0]}.${r[1]}.${r[2]}`;
  let model = atkNkName(device) ?? "ATK / VXE mouse";
  if (viaReceiver) {
    // The receiver has its own product id; the mouse names itself.
    const r = await ask("mouseIdViaReceiver", [0]);
    const mid = (r[2] | (r[3] << 8) | (r[4] << 16) | (r[5] << 24)) >>> 0;
    model =
      atkNkName({
        vendorId: 0x373b,
        productId: NK_MOUSE_IDS[`${r[1]}:${mid}`] ?? null,
      }) ?? "ATK / VXE mouse (model not in the list)";
  }
  const c = await ask("config");
  const percent = (await ask("battery"))[0];
  const charging = (await ask("charging"))[0] === 1;
  const firmware = version(await ask("firmware"));
  const receiverFirmware = viaReceiver
    ? version(await ask("receiverFirmware"))
    : null;
  // Only limits the rate choices, so a mouse that refuses it still works.
  const type = await ask("connection").then(
    (r) => LINKS[r[0]],
    () => undefined,
  );
  const rate = Object.entries(ATK_NK_RATE_CODES).find(([, v]) => v === c[2]);
  const lift = c[5] + 1;
  if (lift > 11 || percent > 100)
    throw new Error("The mouse returned an unexpected configuration.");
  return {
    model,
    viaReceiver,
    firmware,
    receiverFirmware,
    link: type ? { wired: type[0], maxHz: type[1] } : null,
    battery: { percent, charging },
    profile: c[0],
    hertz: rate ? Number(rate[0]) : null,
    lift,
    motionSync: c[6] !== 0,
    angleSnap: c[7] !== 0,
    ripple: c[8] !== 0,
    sleep: u16(c, 9),
    debounce: c[11],
    ...(await readStages(ask)),
  };
}

export const readAtkNk = (device: AtkHid, timeout = 500) =>
  withNk(device, (ask, via) => readState(device, ask, via), timeout);

function check(change: NkChange, state: NkState) {
  if (change.kind === "hertz") {
    const max = state.link?.maxHz ?? 8000;
    if (!(change.value in ATK_NK_RATE_CODES) || change.value > max)
      throw new Error(`This connection carries at most ${max} Hz.`);
  }
  if (change.kind === "lift") {
    if (!ATK_NK_LIFT.includes(state.lift))
      throw new Error(
        "This mouse's lift-off levels depend on its sensor; change them in ATK Hub.",
      );
    if (!ATK_NK_LIFT.includes(change.value))
      throw new Error("Lift-off distance is 1.0 to 1.7 mm.");
  }
  if (change.kind === "sleep" && !ATK_NK_SLEEP.includes(change.value))
    throw new Error("Choose a listed sleep time.");
  if (change.kind === "debounce" && !ATK_NK_DEBOUNCE.includes(change.value))
    throw new Error("Choose a listed debounce time.");
  if (change.kind === "active" || change.kind === "dpi") {
    const index = change.kind === "dpi" ? change.stage : change.value;
    if (!state.stages[index])
      throw new Error(`The mouse has ${state.stages.length} DPI stages.`);
  }
  if (change.kind === "dpi" && !(validNkDpi(change.x) && validNkDpi(change.y)))
    throw new Error("DPI is 50 to 26000 in steps of 50.");
}

const holds = (change: NkChange, s: NkState) =>
  change.kind === "dpi"
    ? s.stages[change.stage]?.x === change.x &&
      s.stages[change.stage]?.y === change.y
    : s[change.kind] === change.value;

/** Fresh read, one command, full read back. */
export const applyAtkNk = (device: AtkHid, change: NkChange, timeout = 500) =>
  withNk(
    device,
    async (ask, via) => {
      const before = await readState(device, ask, via);
      check(change, before);
      /** ATK Hub sets the last byte only for the current stage. */
      const stage = (index: number, s: NkStage, active: boolean) =>
        ask("dpi", [
          index,
          s.x & 0xff,
          s.x >> 8,
          s.y & 0xff,
          s.y >> 8,
          s.rgb[2],
          s.rgb[1],
          s.rgb[0],
          0,
          active ? 1 : 0,
        ]);
      if (change.kind === "hertz")
        await ask("rate", [ATK_NK_RATE_CODES[change.value]]);
      else if (change.kind === "lift") await ask("lift", [0, change.value - 1]);
      else if (change.kind === "sleep")
        await ask("sleep", [change.value & 0xff, change.value >> 8]);
      else if (change.kind === "debounce")
        await ask("debounce", [change.value]);
      else if (change.kind === "active")
        await stage(change.value, before.stages[change.value], true);
      else if (change.kind === "dpi")
        await stage(
          change.stage,
          { ...before.stages[change.stage], x: change.x, y: change.y },
          change.stage === before.active,
        );
      else await ask(change.kind, [change.value ? 1 : 0]);
      const after = await readState(device, ask, via);
      if (!holds(change, after))
        throw new Error("The mouse did not confirm the new value.");
      return after;
    },
    timeout,
  );
