import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Glorious Model I (original, wired, USB 22d4:1503).
 *
 * Source, read 2026-12-07 as text: the OpenMouse protocol library
 * (github.com/OpenMouse-Project/mouse-protocol, 7b3b657, AGPL-3.0),
 * docs/glorious-model-i.md, src/glorious-model-i/index.ts and
 * src/drivers/glorious/model-i-hid.ts. There every setting used here was
 * written, read back and restored on a physical Model I (December 2026).
 * Only the wire facts are used; the code is BROKE's own, and BROKE has not
 * checked the mouse itself.
 *
 * Collection 0xFF01 / 0x02, two numbered feature reports:
 * 0xA1 (64 bytes with the id) for commands and short answers, 0xA0 (1041)
 * for a stored profile and the combined performance write. Every SET is
 * followed by a GET for its answer; byte 1 is the status (1 done, 3/4 busy).
 * Polling, debounce, lift-off and the DPI table go out together, as Glorious
 * CORE sends them; the one-setting commands are acknowledged but not stored,
 * so they are never sent. About one write in thirty leaves the mouse
 * answering with an empty settings block until the same write is sent again:
 * a write is sent at most three times. Buttons, macros, lighting and the
 * Layer Shift layer are not touched.
 */
export interface GloriousHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

type Ids = { vendorId: number | null; productId: number | null };
export const isGloriousModelI = (d: Ids) =>
  d.vendorId === 0x22d4 && d.productId === 0x1503;
export const gloriousInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xff01 && c.usage === 0x02);

const CMD = 0xa1;
const BULK = 0xa0;
const CMD_LEN = 64;
const BULK_LEN = 1041;
export const GLORIOUS_RATES: Record<number, number> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
};
export const GLORIOUS_DEBOUNCE = [0, 2, 4, 6, 8, 10, 12, 14, 16];
export const GLORIOUS_LOD = [1, 2];
export const GLORIOUS_DPI = { min: 100, max: 19000, step: 50 };
const STORED_MIN = 50;

export type GloriousState = {
  profile: number;
  hertz: number;
  debounce: number;
  lod: number;
  stages: { x: number; y: number }[];
  /** From 1; null when the mouse does not report it. */
  active: number | null;
};
export type GloriousChange =
  | { kind: "hertz"; value: number }
  | { kind: "debounce"; value: number }
  | { kind: "lod"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "active"; value: number }
  | { kind: "profile"; value: number };

class Stale extends Error {}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Decode a stored profile; refuse a layout BROKE does not know. */
export function decodeGlorious(r: Uint8Array, profile: number): GloriousState {
  const hertz = Object.entries(GLORIOUS_RATES).find(([, v]) => v === r[17]);
  const count = r[21],
    active = r[22];
  if (
    r[16] !== profile ||
    !hertz ||
    !GLORIOUS_DEBOUNCE.includes(r[18]) ||
    r[19] > 1 ||
    r[20] > 1 ||
    count < 1 ||
    count > 6 ||
    active > count
  )
    throw new Error(
      "The mouse reported settings BROKE does not recognise. Nothing was changed.",
    );
  const stages = Array.from({ length: count }, (_, i) => ({
    x: r[23 + i * 4] | (r[24 + i * 4] << 8),
    y: r[25 + i * 4] | (r[26 + i * 4] << 8),
  }));
  if (stages.some((s) => [s.x, s.y].some((v) => v < STORED_MIN || v > 19000)))
    throw new Error("The mouse reported a DPI BROKE does not recognise.");
  return {
    profile,
    hertz: Number(hertz[0]),
    debounce: r[18],
    lod: r[20] + 1,
    stages,
    active: active || null,
  };
}

/** The combined performance frame for a stored profile with one change. */
export function performanceFrame(stored: Uint8Array, s: GloriousState) {
  const next = stored.slice(0, BULK_LEN);
  next[17] = GLORIOUS_RATES[s.hertz];
  next[18] = s.debounce;
  next[20] = s.lod - 1;
  next[21] = s.stages.length;
  next[22] = s.active!;
  s.stages.forEach((st, i) =>
    next.set([st.x & 255, st.x >> 8, st.y & 255, st.y >> 8], 23 + i * 4),
  );
  const frame = new Uint8Array(BULK_LEN);
  frame.set([BULK, 0x0d, 0x1f, 0, 0, s.profile]);
  frame.set(next.subarray(17, 47), 16);
  // Six stage colour records: RGB, 1, stage number (kept as stored).
  for (let i = 0; i < 6; i++) {
    frame.set(next.subarray(48 + i * 3, 51 + i * 3), 50 + i * 5);
    frame.set([1, i + 1], 53 + i * 5);
  }
  return { frame, expected: next };
}

async function withGlorious<T>(
  device: GloriousHid,
  run: (io: {
    send: (frame: Uint8Array) => Promise<void>;
    receive: (id: number, length: number) => Promise<Uint8Array>;
  }) => Promise<T>,
  wait: number,
): Promise<T> {
  if (!isGloriousModelI(device) || !gloriousInterface(device))
    throw new Error(
      "The mouse settings interface is unavailable. Connect it again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Glorious CORE and try again.",
    );
  const send = async (frame: Uint8Array) => {
    await device.sendFeatureReport(frame[0], frame.slice(1));
    await pause(wait);
  };
  /** An answer with its marker first; a busy one is read again, never resent. */
  const receive = async (id: number, length: number) => {
    let out: Uint8Array = new Uint8Array(0);
    for (let i = 0; i < 4; i++) {
      if (i) await pause(wait);
      const v = await device.receiveFeatureReport(id);
      const raw = Uint8Array.from(
        new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
      );
      const marked =
        raw.length >= length && (raw[0] === BULK || raw[0] === CMD);
      out = marked ? raw.subarray(0, length) : Uint8Array.from([BULK, ...raw]);
      if (out[1] !== 3 && out[1] !== 4) break;
    }
    if (out.length < length) throw new Error("The mouse sent a short reply.");
    return out;
  };
  await device.open();
  try {
    return await run({ send, receive });
  } finally {
    await device.close().catch(() => {});
  }
}

type Io = Parameters<Parameters<typeof withGlorious>[1]>[0];
const command = (op: number, profile = 0, group = 0x0b) => {
  const f = new Uint8Array(CMD_LEN);
  f.set([CMD, group, op, 0, 0, profile]);
  return f;
};
async function activeProfile(io: Io) {
  await io.send(command(0x03));
  const r = await io.receive(CMD, CMD_LEN);
  if (r[1] !== 1 || r[16] < 1 || r[16] > 3) throw new Stale();
  return r[16];
}
/** The stored profile, or null while the mouse answers with a blank block. */
async function storedProfile(io: Io, profile: number) {
  await io.send(command(0x07, profile));
  const r = await io.receive(BULK, BULK_LEN);
  if (r[21] === 0) return null;
  if (r[1] !== 1 || r[16] !== profile) throw new Stale();
  return r;
}
/** Reads may be asked again when the answer belongs to another request. */
async function again<T>(work: () => Promise<T>, wait: number) {
  for (let i = 0; i < 3; i++) {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof Stale)) throw e;
      await pause(wait * 2);
    }
  }
  throw new Error("The mouse kept answering another request. Read again.");
}
async function readAll(io: Io, wait: number) {
  const profile = await again(() => activeProfile(io), wait);
  const stored = await again(() => storedProfile(io, profile), wait);
  if (!stored)
    throw new Error(
      "The mouse answers with an empty settings block. Reconnect it and read again.",
    );
  return { stored, state: decodeGlorious(stored, profile) };
}

export const readGlorious = (device: GloriousHid, wait = 80) =>
  withGlorious(device, async (io) => (await readAll(io, wait)).state, wait);

export function checkGlorious(change: GloriousChange, s: GloriousState) {
  const fail = (m: string) => {
    throw new Error(m);
  };
  if (change.kind === "hertz" && !(change.value in GLORIOUS_RATES))
    fail("Choose a listed polling rate.");
  if (change.kind === "debounce" && !GLORIOUS_DEBOUNCE.includes(change.value))
    fail("Choose a listed debounce time.");
  if (change.kind === "lod" && !GLORIOUS_LOD.includes(change.value))
    fail("Lift-off is 1 or 2 mm.");
  if (change.kind === "profile" && ![1, 2, 3].includes(change.value))
    fail("Choose profile 1 to 3.");
  if (change.kind === "active" && !s.stages[change.value - 1])
    fail(`The mouse has ${s.stages.length} DPI stages.`);
  if (change.kind === "dpi") {
    if (!s.stages[change.stage - 1])
      fail(`The mouse has ${s.stages.length} DPI stages.`);
    const v = change.value;
    if (
      !Number.isInteger(v) ||
      v < GLORIOUS_DPI.min ||
      v > GLORIOUS_DPI.max ||
      v % GLORIOUS_DPI.step
    )
      fail("DPI is 100 to 19,000 in steps of 50.");
  }
  // Writing the table selects a stage, so it must be known first.
  if (
    change.kind !== "profile" &&
    change.kind !== "active" &&
    s.active === null
  )
    fail("The mouse does not report its active DPI stage; choose one first.");
}

/** Fresh read, one write (sent again only as described above), read back. */
export const applyGlorious = (
  device: GloriousHid,
  change: GloriousChange,
  wait = 80,
): Promise<GloriousState> =>
  withGlorious(
    device,
    async (io) => {
      const { stored, state } = await readAll(io, wait);
      checkGlorious(change, state);
      if (change.kind === "profile") {
        await io.send(command(0x04, change.value));
        await io.receive(CMD, CMD_LEN);
        if ((await again(() => activeProfile(io), wait)) !== change.value)
          throw new Error("The mouse did not confirm the profile.");
        return (await readAll(io, wait)).state;
      }
      const next: GloriousState = {
        ...state,
        stages: state.stages.map((s) => ({ ...s })),
      };
      if (change.kind === "hertz") next.hertz = change.value;
      else if (change.kind === "debounce") next.debounce = change.value;
      else if (change.kind === "lod") next.lod = change.value;
      else if (change.kind === "active") next.active = change.value;
      else next.stages[change.stage - 1] = { x: change.value, y: change.value };
      const { frame, expected } = performanceFrame(stored, next);
      // Byte 69 takes the debounce value after some writes (OpenMouse).
      const same = (r: Uint8Array) =>
        r
          .subarray(16, 81)
          .every(
            (b, i) =>
              b === expected[16 + i] ||
              (16 + i === 69 && (b === stored[69] || b === next.debounce)),
          );
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await pause(wait * 6);
        await io.send(frame);
        await io.receive(BULK, BULK_LEN);
        let after = await again(() => storedProfile(io, state.profile), wait);
        // A single late answer clears on a second read; the stall does not.
        if (!after)
          after = await again(() => storedProfile(io, state.profile), wait);
        if (!after) continue;
        if (same(after)) return decodeGlorious(after, state.profile);
        throw new Error(
          "The mouse did not confirm the new value. Read again before retrying.",
        );
      }
      throw new Error(
        "The mouse stopped reporting its settings after the change (sent 3 times). Reconnect it and check its settings.",
      );
    },
    wait,
  );
