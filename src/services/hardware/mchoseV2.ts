import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import type { HidReport } from "./keychron";

/**
 * MCHOSE mice of the A7 V2 generation: A7 V2 Pro, Pro+, Ultra, Ultra+ and
 * L7 Pro+, by cable or through their receivers. The newer generation (report
 * 0x4D) is mchose.ts; nothing here overlaps its product ids.
 *
 * Source, read 2026-12-08 as text: OpenMouse mouse-protocol (AGPL-3.0,
 * 7b3b657) docs/mchose-protocol.md, src/mchose/index.ts and
 * src/drivers/mchose/hid.ts. There this protocol was checked on an A7 V2
 * Ultra+ (cable and 2.4 GHz: polling, stage count, debounce, sleep, motion
 * sync, ripple, angle snapping, performance mode, lift-off), an L7 Pro+
 * (cable and receiver: polling, DPI, lift-off, motion sync) and an A7 V2 Pro
 * (lift-off numbering, stage values), each write read back. Code here is
 * BROKE's own; BROKE has not been run on any of these mice.
 *
 * Feature reports on the 0xFF01 / 0x0001 collection: 0x11 carries a command
 * and 19 arguments, 0x12 a command and 63. Every byte the command spells is
 * sent inverted (XOR 0xFF) and the reply comes back inverted, after the
 * report id. All commands share one reply buffer that fills late, so a read
 * is repeated until the command echo matches, the payload is plausible and
 * the same bytes arrive twice. Bytes past a command's own fields are stale
 * scratch and are never trusted.
 *
 * The configuration (read 0x67, written whole as 0x57 with the bytes read):
 *   0 profile · 1 wired link (rate index high nibble, stage low) · 2 wireless
 *   link (same) · 3 reserved · 4–15 six stages, u16 LE · 16 stages the DPI
 *   button cycles · 17 sensor bits: 0–1 lift-off, 2 ripple, 3 angle snapping,
 *   4 motion sync, 6–7 performance mode · 18 debounce ms · 19 sleep minutes.
 * Lift-off, the three toggles and the mode are written with 0x42 (toggles
 * 1 = on, 2 = off, 0 = leave), which applies slowly and is re-sent up to three
 * times. Sleep is written with 0x0A [on, minutes].
 *
 * Buttons, macros, profiles, angle tuning and Y-axis DPI are never changed.
 */
export interface MchoseV2Hid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

export type MchoseV2Model = {
  pid: number;
  name: string;
  max: number;
  /** Lift-off steps in mm, in firmware order. */
  lift: number[];
  /** Firmware index of the first lift-off step. */
  liftBase: number;
};
const MODELS: MchoseV2Model[] = [
  // The A7 V2 Pro and L7 Pro+ count lift-off from 1 and ignore a write of 0.
  { pid: 0x4018, name: "A7 V2 Pro", max: 26000, lift: [1, 2], liftBase: 1 },
  { pid: 0x4023, name: "A7 V2 Pro+", max: 26000, lift: [1, 2], liftBase: 0 },
  {
    pid: 0x4019,
    name: "A7 V2 Ultra",
    max: 42000,
    lift: [0.7, 1, 2],
    liftBase: 0,
  },
  {
    pid: 0x4021,
    name: "A7 V2 Ultra+",
    max: 42000,
    lift: [0.7, 1, 2],
    liftBase: 0,
  },
  { pid: 0x4015, name: "L7 Pro+", max: 26000, lift: [1, 2], liftBase: 1 },
].map((m) => ({ ...m, name: `MCHOSE ${m.name}` }));
/** Shared host ids: they name the link, not the mouse. */
const LINKS: Record<number, string> = {
  0x100b: "2.4 GHz receiver",
  0x100a: "Bluetooth",
  0x1020: "8K receiver",
};
const BLUETOOTH = 0x100a;
const VENDOR = 0x3837;

type Ids = { vendorId: number | null; productId: number | null };
export const isMchoseV2 = (d: Ids) =>
  d.vendorId === VENDOR &&
  d.productId !== null &&
  (d.productId in LINKS || MODELS.some((m) => m.pid === d.productId));
/** The model, when the host id names it (by cable). */
export const mchoseV2CableModel = (d: Ids) =>
  d.vendorId === VENDOR
    ? (MODELS.find((m) => m.pid === d.productId) ?? null)
    : null;
export const mchoseV2Link = (d: Ids) =>
  d.productId !== null && d.productId in LINKS ? LINKS[d.productId] : "Cable";
export const mchoseV2Interface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xff01 &&
      c.usage === 1 &&
      [SHORT, LONG].every((id) =>
        c.featureReports?.some((r) => r.reportId === id),
      ),
  );

const SHORT = 0x11;
const LONG = 0x12;
const CMD = {
  version: 0x04,
  battery: 0x06,
  config: 0x67,
  write: 0x57,
  sleep: 0x0a,
  performance: 0x42,
};
export const MCHOSE_V2_RATES = [125, 500, 1000, 2000, 4000, 8000];
export const MCHOSE_V2_MODES = ["Performance", "eSports", "Ultra"];
export const MCHOSE_V2_SLEEP = [0, 1, 2, 3, 5, 10, 30];
export const MCHOSE_V2_DEBOUNCE = { min: 0, max: 20 };
export const MCHOSE_V2_DPI = { min: 50, step: 50 };
export const MCHOSE_V2_STAGES = 6;

export const mchoseV2Rates = (d: Ids) =>
  d.productId === BLUETOOTH ? MCHOSE_V2_RATES.slice(0, 3) : MCHOSE_V2_RATES;

export type MchoseV2State = {
  model: MchoseV2Model;
  wired: boolean;
  link: string;
  firmware: string | null;
  battery: { percent: number; charging: boolean } | null;
  profile: number;
  rates: number[];
  hertz: number | null;
  /** 0-based stage in use on this link. */
  stage: number;
  stages: number[];
  /** Stages the DPI button cycles (1–6). */
  count: number;
  /** In mm; null when the step is not one this model lists. */
  lift: number | null;
  ripple: boolean;
  angleSnap: boolean;
  motionSync: boolean;
  /** 1 Performance, 2 eSports, 3 Ultra. */
  mode: number;
  debounce: number;
  /** Minutes; 0 is off. */
  sleep: number;
};
export type MchoseV2Change =
  | { kind: "hertz"; value: number }
  | { kind: "stage"; value: number }
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "count"; value: number }
  | { kind: "lift"; value: number }
  | { kind: "ripple" | "angleSnap" | "motionSync"; on: boolean }
  | { kind: "mode"; value: number }
  | { kind: "debounce"; value: number }
  | { kind: "sleep"; value: number };

/** How long to wait; tests shorten these. */
export type MchoseV2Timing = {
  poll: number;
  attempts: number;
  settle: number;
  performance: number;
  sleep: number;
};
const TIMING: MchoseV2Timing = {
  poll: 90,
  attempts: 20,
  settle: 400,
  performance: 2000,
  sleep: 1500,
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const size = (r: HidReport) =>
  Math.ceil(r.items.reduce((n, i) => n + i.reportSize * i.reportCount, 0) / 8);
const u16 = (d: number[], at: number) => d[at] | (d[at + 1] << 8);

class Link {
  constructor(
    private device: MchoseV2Hid,
    private t: MchoseV2Timing,
  ) {}
  /** The short report is as long as its descriptor says (20), else 64. */
  private body(tokens: number[], reportId: number) {
    const declared = this.device.collections
      .flatMap((c) => c.featureReports ?? [])
      .find((r) => r.reportId === SHORT);
    const length =
      reportId === SHORT && declared && size(declared) === 20 ? 20 : 64;
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (tokens[i] ?? 0) ^ 0xff;
    return out;
  }
  async send(reportId: number, tokens: number[]) {
    await this.device.sendFeatureReport(reportId, this.body(tokens, reportId));
  }
  /** A read: echo, plausibility, then the same bytes twice. */
  async request(
    reportId: number,
    tokens: number[],
    accept: (p: number[]) => boolean,
    length: (p: number[]) => number,
  ): Promise<number[] | null> {
    const body = this.body(tokens, reportId);
    let previous: string | null = null;
    for (let i = 0; i < this.t.attempts; i++) {
      await this.device.sendFeatureReport(reportId, body);
      await wait(this.t.poll);
      let v: DataView;
      try {
        v = await this.device.receiveFeatureReport(reportId);
      } catch {
        continue;
      }
      let raw = Array.from(
        new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
      );
      if (raw[0] !== reportId) raw = [reportId, ...raw];
      if (raw.length < 3 || (raw[1] ^ 0xff) !== tokens[0]) continue;
      const payload = raw.slice(2).map((b) => b ^ 0xff);
      if (!accept(payload)) continue;
      const n = length(payload);
      if (n < 1 || payload.length < n) continue;
      const key = payload.slice(0, n).join(",");
      if (key === previous) return payload;
      previous = key;
    }
    return null;
  }
}

const CONFIG_BYTES = 20;
const looksLikeConfig = (p: number[]) => {
  const first = u16(p, 4);
  return p.length >= CONFIG_BYTES && first >= 50 && first <= 42000;
};

type Session = {
  link: Link;
  device: MchoseV2Hid;
  t: MchoseV2Timing;
};

async function withMchoseV2<T>(
  device: MchoseV2Hid,
  run: (s: Session) => Promise<T>,
  t: MchoseV2Timing,
): Promise<T> {
  if (!isMchoseV2(device) || !mchoseV2Interface(device))
    throw new Error(
      "The MCHOSE settings interface is unavailable. Connect the mouse again.",
    );
  if (!(await released(device)))
    throw new Error("The mouse connection is busy. Try again in a moment.");
  await device.open();
  try {
    return await run({ link: new Link(device, t), device, t });
  } finally {
    await device.close().catch(() => {});
  }
}

const readConfig = (link: Link) =>
  link.request(LONG, [CMD.config], looksLikeConfig, () => CONFIG_BYTES);

async function readState({ link, device }: Session): Promise<{
  state: MchoseV2State;
  config: number[];
}> {
  const wired = !(device.productId in LINKS);
  const version = await link
    .request(
      SHORT,
      [CMD.version],
      (p) => p[0] > 0 && p[0] < 19 && p.length > p[0],
      (p) => 1 + p[0],
    )
    .catch(() => null);
  const battery = await link
    .request(
      SHORT,
      [CMD.battery],
      (p) =>
        p.length >= 11 &&
        u16(p, 0) === VENDOR &&
        u16(p, 2) !== 0 &&
        p[9] <= 100,
      () => 11,
    )
    .catch(() => null);
  const model = wired
    ? mchoseV2CableModel(device)
    : battery
      ? (MODELS.find((m) => m.pid === u16(battery, 2)) ?? null)
      : null;
  if (!model)
    throw new Error(
      battery
        ? "This MCHOSE mouse is not one BROKE knows on this protocol. Nothing was changed."
        : "The mouse behind the receiver did not answer. Move it to wake it, then try again.",
    );
  const config = await readConfig(link);
  if (!config) throw new Error("The mouse did not return its settings.");
  const pair = config[wired ? 1 : 2];
  const rates = mchoseV2Rates(device);
  const sensor = config[17];
  const step = (sensor & 0x03) - model.liftBase;
  const stored = (sensor & 0xc0) >> 6;
  return {
    config,
    state: {
      model,
      wired,
      link: mchoseV2Link(device),
      firmware: version
        ? String.fromCharCode(...version.slice(1, 1 + version[0]))
        : null,
      battery: battery
        ? { percent: battery[9], charging: !!battery[10] }
        : null,
      profile: config[0] + 1,
      rates,
      hertz: rates[pair >> 4] ?? null,
      stage: pair & 0x0f,
      stages: Array.from({ length: MCHOSE_V2_STAGES }, (_, i) =>
        u16(config, 4 + i * 2),
      ),
      count: config[16],
      lift: model.lift[step] ?? null,
      ripple: !!(sensor & 0x04),
      angleSnap: !!(sensor & 0x08),
      motionSync: !!(sensor & 0x10),
      mode: stored === 0 ? 1 : stored,
      debounce: config[18],
      sleep: config[19],
    },
  };
}

export const readMchoseV2 = (device: MchoseV2Hid, t = TIMING) =>
  withMchoseV2(device, async (s) => (await readState(s)).state, t);

function check(c: MchoseV2Change, s: MchoseV2State) {
  const fail = (m: string): never => {
    throw new Error(m);
  };
  const stage = (v: number) =>
    Number.isInteger(v) && v >= 0 && v < MCHOSE_V2_STAGES
      ? v
      : fail("Choose one of the six stages.");
  if (c.kind === "hertz" && !s.rates.includes(c.value))
    fail(`Choose ${s.rates.join(", ")} Hz on this connection.`);
  if (c.kind === "stage" && stage(c.value) >= s.count)
    fail("That stage is outside the cycle. Raise the stage count first.");
  if (c.kind === "dpi") {
    stage(c.stage);
    if (
      !Number.isInteger(c.value) ||
      c.value < MCHOSE_V2_DPI.min ||
      c.value > s.model.max ||
      c.value % MCHOSE_V2_DPI.step
    )
      fail(
        `Choose ${MCHOSE_V2_DPI.min}–${s.model.max} DPI in steps of ${MCHOSE_V2_DPI.step}.`,
      );
  }
  if (c.kind === "count") {
    if (!Number.isInteger(c.value) || c.value < 1 || c.value > MCHOSE_V2_STAGES)
      fail("Choose 1–6 stages.");
    if (c.value <= s.stage)
      fail(
        "The stage in use would fall outside. Switch to a lower stage first.",
      );
  }
  if (c.kind === "lift" && !s.model.lift.includes(c.value))
    fail(`Choose ${s.model.lift.join(" or ")} mm.`);
  if (c.kind === "mode" && ![1, 2, 3].includes(c.value))
    fail("Choose one of the three modes.");
  if (
    c.kind === "debounce" &&
    !(
      Number.isInteger(c.value) &&
      c.value >= MCHOSE_V2_DEBOUNCE.min &&
      c.value <= MCHOSE_V2_DEBOUNCE.max
    )
  )
    fail("Debounce is 0–20 ms.");
  if (c.kind === "sleep" && !MCHOSE_V2_SLEEP.includes(c.value))
    fail("Choose one of the listed sleep times.");
}

const CONFIRM = "The mouse did not confirm the new value.";

const applied = (c: MchoseV2Change, s: MchoseV2State) =>
  c.kind === "hertz"
    ? s.hertz === c.value
    : c.kind === "stage"
      ? s.stage === c.value
      : c.kind === "dpi"
        ? s.stages[c.stage] === c.value
        : c.kind === "count"
          ? s.count === c.value
          : c.kind === "lift"
            ? s.lift === c.value
            : c.kind === "mode"
              ? s.mode === c.value
              : c.kind === "debounce"
                ? s.debounce === c.value
                : c.kind === "sleep"
                  ? s.sleep === c.value
                  : s[c.kind] === c.on;

export const applyMchoseV2 = (
  device: MchoseV2Hid,
  change: MchoseV2Change,
  t = TIMING,
) =>
  withMchoseV2(
    device,
    async (session) => {
      const { link } = session;
      const { state: s, config } = await readState(session);
      check(change, s);
      const after = async () => (await readState(session)).state;

      if (change.kind === "sleep") {
        await link.send(SHORT, [CMD.sleep, change.value ? 1 : 0, change.value]);
        await wait(t.sleep);
        const x = await after();
        if (!applied(change, x)) throw new Error(CONFIRM);
        return x;
      }
      if (
        change.kind === "lift" ||
        change.kind === "mode" ||
        change.kind === "ripple" ||
        change.kind === "angleSnap" ||
        change.kind === "motionSync"
      ) {
        // Lift-off is always sent: its index 0 is a real step on some models.
        const lift =
          change.kind === "lift"
            ? s.model.lift.indexOf(change.value) + s.model.liftBase
            : config[17] & 0x03;
        const toggle = (k: "ripple" | "angleSnap" | "motionSync") =>
          change.kind === k ? (change.on ? 1 : 2) : 0;
        const tokens = [
          CMD.performance,
          lift,
          toggle("ripple"),
          toggle("angleSnap"),
          toggle("motionSync"),
          0,
          0,
          change.kind === "mode" ? change.value : 0,
          0,
          0,
        ];
        for (let i = 0; i < 3; i++) {
          await link.send(SHORT, tokens);
          await wait(t.performance);
          const x = await after();
          if (applied(change, x)) return x;
        }
        throw new Error(CONFIRM);
      }

      // Everything else: echo the configuration with one field changed.
      const out = [CMD.write, ...config];
      const at = (offset: number) => 1 + offset;
      const linkByte = at(s.wired ? 1 : 2);
      const pair = config[s.wired ? 1 : 2];
      if (change.kind === "hertz")
        out[linkByte] = (s.rates.indexOf(change.value) << 4) | (pair & 0x0f);
      if (change.kind === "stage") out[linkByte] = (pair & 0xf0) | change.value;
      if (change.kind === "dpi") {
        out[at(4 + change.stage * 2)] = change.value & 0xff;
        out[at(5 + change.stage * 2)] = change.value >> 8;
      }
      if (change.kind === "count") out[at(16)] = change.value;
      if (change.kind === "debounce") out[at(18)] = change.value;
      await link.send(LONG, out);
      await wait(t.settle);
      const x = await after();
      if (!applied(change, x)) throw new Error(CONFIRM);
      return x;
    },
    t,
  );
