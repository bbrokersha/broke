import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Corsair RGB mice on the NXP protocol (before Bragi), in two groups.
 *
 * Stored profile (M65, M65 PRO, Sabre, Scimitar, Harpoon, Harpoon PRO,
 * Katar). Sources, read as text: ckb-next (GPL-2.0, e22eaf2) src/daemon/
 * dpi.c, nxp_proto.h, usb.h, usb.c, device.c, profile_mouse.c, devnode.c,
 * device_mouse.c, usb_mac.c; OpenRGB (GPL-2.0, master) Controllers/
 * CorsairPeripheralController/CorsairPeripheralControllerDetect.cpp and
 * CorsairPeripheralController.cpp. OpenRGB writes 64-byte output reports
 * without a report id and reads the answer as an input report, falling back
 * to feature reports. Byte 3 = 1 selects the profile stored in the mouse, as
 * ckb-next's hwload/hwsave do; DPI is little-endian both ways. The mouse is
 * recognised by byte 0x14 = 0xC1 of the firmware reply (OpenRGB).
 *
 * Live settings (NIGHTSWORD RGB, wired IRONCLAW RGB). Source: OpenMouse
 * mouse-protocol (AGPL-3.0, 9ad3834) src/corsair/index.ts and
 * captures/corsair-nightsword/PROTOCOL.md, corsair-ironclaw-rgb/README.md:
 * checked there on both mice, every write with a separate readback. On this
 * firmware the stored profile reads as zeros, so byte 3 = 0 (live settings,
 * lost on unplug); only feature reports answer; GET replies carry DPI
 * big-endian while SET takes it little-endian; a stage write to a slot whose
 * mask bit is off is ignored; the IRONCLAW keeps only four slots. The mouse
 * is recognised by the vendor and product id in the firmware reply.
 *
 * Both: commands are [0x07 set | 0x0E get, field, …], field 0x13 holds the
 * mouse settings, a get is answered with its own first four bytes, a set
 * gets no answer and is confirmed by reading again. Slot 0 is the sniper
 * stage. A stage write carries its indicator colour (bytes 9–11) and clears
 * it otherwise, so the colour read from the mouse is written back. Polling is
 * write-only and the mouse re-enumerates after it, so BROKE leaves it alone.
 *
 * Not claimed: models on ckb-next's USES_FILE_HWSAVE list whose live path is
 * unchecked (Glaive RGB, Scimitar PRO/Elite, M65 RGB Elite, Dark Core), and
 * the Glaive RGB PRO, which shares the NIGHTSWORD's firmware generation
 * (ckb-next IS_V3_OVERRIDE) without a check of its byte order.
 *
 * Code here is BROKE's own. BROKE has not been run on any of these mice.
 */
export interface NxpHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

export type NxpModel = {
  name: string;
  /** Top DPI (ckb-next mouse_dpi_list). */
  max: number;
  /** DPI slots that hold a value, sniper included. */
  slots: number;
  /** Live settings (byte 3 = 0) instead of the stored profile. */
  live: boolean;
};
const stored = (name: string, max: number): NxpModel => ({
  name,
  max,
  slots: 6,
  live: false,
});
const live = (name: string, slots: number): NxpModel => ({
  name,
  max: 18000,
  slots,
  live: true,
});
export const NXP_MICE: Record<number, NxpModel> = {
  0x1b12: stored("Corsair M65 RGB", 8200),
  0x1b2e: stored("Corsair M65 PRO RGB", 12000),
  0x1b14: stored("Corsair Sabre RGB (optical)", 6400),
  0x1b19: stored("Corsair Sabre RGB (laser)", 8200),
  0x1b2f: stored("Corsair Sabre RGB", 10000),
  0x1b32: stored("Corsair Sabre RGB (optical)", 6400),
  0x1b1e: stored("Corsair Scimitar RGB", 12000),
  0x1b3c: stored("Corsair Harpoon RGB", 6000),
  0x1b75: stored("Corsair Harpoon RGB PRO", 12000),
  0x1b22: stored("Corsair Katar", 8000),
  0x1b5c: live("Corsair NIGHTSWORD RGB", 6),
  // d4 and d5 answer and can be enabled but never keep a DPI value.
  0x1b5d: live("Corsair IRONCLAW RGB", 4),
};
type Ids = { vendorId: number | null; productId: number | null };
export const nxpModelFor = (d: Ids) =>
  d.vendorId === 0x1b1c && d.productId !== null
    ? (NXP_MICE[d.productId] ?? null)
    : null;
/**
 * The settings collection. The mouse interface carries a second FFC2
 * collection (usage 3, input only) that never answers (OpenMouse), so a
 * collection that can be written to is required.
 */
export const nxpInterface = (d: BrowserHidDevice) =>
  d.collections.some(
    (c) =>
      c.usagePage === 0xffc2 &&
      ((c.featureReports?.length ?? 0) > 0 ||
        (c.outputReports?.length ?? 0) > 0),
  );

export const NXP_DPI_MIN = 100;
export const NXP_DPI_STEP = 50;
export const NXP_LIFT = { min: 1, max: 5 };

const SET = 0x07;
const GET = 0x0e;
const FIELD = 0x13;
const SUB = { stage: 0x02, lift: 0x03, snap: 0x04, mask: 0x05, dpi: 0xd0 };
const SIZE = 64;

export type NxpStage = { dpi: number; y: number; color: number[] };
export type NxpState = {
  name: string;
  max: number;
  /** Live settings: lost on unplug, and iCUE may replace them. */
  live: boolean;
  /** "3.41"; only read on the live models. */
  firmware: string | null;
  /** 0 is the sniper stage. */
  stages: NxpStage[];
  /** Enabled stages, a bit per slot. */
  enabled: number;
  /** Current stage (live) or the one the stored profile starts at. */
  current: number;
  /** null when the mouse reports a value outside 1–5. */
  lift: number | null;
  snap: boolean;
};
export type NxpChange =
  | { kind: "dpi"; stage: number; value: number }
  | { kind: "enabled"; stage: number; on: boolean }
  | { kind: "current"; value: number }
  | { kind: "lift"; value: number }
  | { kind: "snap"; on: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = (bytes: number[]) => {
  const p = new Uint8Array(SIZE);
  p.set(bytes);
  return p;
};
const NO_ANSWER =
  "The mouse did not answer. Close Corsair iCUE and connect the mouse again.";

/** One request at a time; answers come as input reports or feature reports. */
class Link {
  private waiting: {
    head: number[];
    resolve: (d: number[]) => void;
  } | null = null;
  constructor(
    private device: NxpHid,
    private timeout: number,
    public feature: boolean,
  ) {}
  input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const w = this.waiting;
    if (!w) return;
    const d = Array.from(
      new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength),
    );
    if (w.head.every((b, i) => d[i] === b)) {
      this.waiting = null;
      w.resolve(d);
    }
  };
  /** null when nothing answers or the collection takes no output report. */
  private viaInput(bytes: number[], head: number[]) {
    return new Promise<number[] | null>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        resolve(null);
      }, this.timeout);
      this.waiting = {
        head,
        resolve: (d) => {
          clearTimeout(timer);
          resolve(d);
        },
      };
      this.device.sendReport(0, frame(bytes)).catch(() => {
        clearTimeout(timer);
        this.waiting = null;
        resolve(null);
      });
    });
  }
  /** About 20 ms between send and receive is enough (OpenMouse). */
  private async viaFeature(bytes: number[], head: number[]) {
    await this.device.sendFeatureReport(0, frame(bytes));
    await sleep(20);
    const v = await this.device.receiveFeatureReport(0);
    let d = Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    if (d.length > SIZE && d[0] === 0) d = d.slice(1);
    return head.every((b, i) => d[i] === b) ? d : null;
  }
  /** A get; a stale feature buffer is asked for once more. */
  async get(bytes: number[], head = bytes.slice(0, 4)) {
    let d = this.feature
      ? await this.viaFeature(bytes, head)
      : await this.viaInput(bytes, head);
    if (!d && this.feature) d = await this.viaFeature(bytes, head);
    if (!d) throw new Error(NO_ANSWER);
    return d;
  }
  /** The firmware query, choosing the input or feature path. */
  async identify(ask: number[]) {
    const head = ask.slice(0, 2);
    if (this.feature) {
      const once = () => this.viaFeature(ask, head).catch(() => null);
      return (await once()) ?? (await once());
    }
    let d = await this.viaInput(ask, head);
    if (!d) {
      d = await this.viaFeature(ask, head).catch(() => null);
      if (d) this.feature = true;
    }
    return d;
  }
  async set(bytes: number[]) {
    if (this.feature) await this.device.sendFeatureReport(0, frame(bytes));
    else await this.device.sendReport(0, frame(bytes));
    await sleep(20);
  }
}

type Session = { link: Link; model: NxpModel; firmware: string | null };

async function withNxp<T>(
  device: NxpHid,
  run: (s: Session) => Promise<T>,
  timeout: number,
): Promise<T> {
  const model = nxpModelFor(device);
  if (!model || !nxpInterface(device))
    throw new Error(
      "The Corsair settings interface is unavailable. Connect the mouse again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Corsair iCUE and try again.",
    );
  const link = new Link(device, timeout, model.live);
  await device.open();
  device.addEventListener("inputreport", link.input);
  try {
    const id = await link.identify(model.live ? [GET, 0x01, 0] : [GET, 0x01]);
    if (!id) throw new Error(NO_ANSWER);
    const word = (i: number) => id[i] | (id[i + 1] << 8);
    const ours = model.live
      ? word(12) === 0x1b1c && word(14) === device.productId
      : id[0x14] === 0xc1;
    if (!ours)
      throw new Error(
        "This device does not report itself as this Corsair mouse. Nothing was changed.",
      );
    const firmware = model.live
      ? `${id[9]}.${id[8].toString(16).padStart(2, "0")}`
      : null;
    return await run({ link, model, firmware });
  } finally {
    device.removeEventListener("inputreport", link.input);
    await device.close().catch(() => {});
  }
}

const profile = (m: NxpModel) => (m.live ? 0 : 1);

async function readState({
  link,
  model,
  firmware,
}: Session): Promise<NxpState> {
  const p = profile(model);
  const one = async (sub: number) => (await link.get([GET, FIELD, sub, p]))[4];
  const enabled = (await one(SUB.mask)) & ((1 << model.slots) - 1);
  const current = await one(SUB.stage);
  const lift = await one(SUB.lift);
  const snap = !!(await one(SUB.snap));
  const stages: NxpStage[] = [];
  for (let i = 0; i < model.slots; i++) {
    const d = await link.get([GET, FIELD, SUB.dpi | i, p]);
    // Live firmware answers big-endian; the stored profile little-endian.
    const u16 = (at: number) =>
      model.live ? (d[at] << 8) | d[at + 1] : d[at] | (d[at + 1] << 8);
    stages.push({ dpi: u16(5), y: u16(7), color: [d[9], d[10], d[11]] });
  }
  return {
    name: model.name,
    max: model.max,
    live: model.live,
    firmware,
    stages,
    enabled,
    current: current < model.slots ? current : 0,
    lift: lift >= NXP_LIFT.min && lift <= NXP_LIFT.max ? lift : null,
    snap,
  };
}

export const readCorsairNxp = (device: NxpHid, timeout = 1000) =>
  withNxp(device, readState, timeout);

function check(change: NxpChange, s: NxpState) {
  const fail = (m: string): never => {
    throw new Error(m);
  };
  const slots = s.stages.length;
  const stage = (v: number) =>
    Number.isInteger(v) && v >= 0 && v < slots
      ? v
      : fail("Choose one of the listed stages.");
  if (change.kind === "dpi") {
    stage(change.stage);
    const v = change.value;
    if (
      !Number.isInteger(v) ||
      v < NXP_DPI_MIN ||
      v > s.max ||
      v % NXP_DPI_STEP
    )
      fail(`Choose ${NXP_DPI_MIN}–${s.max} DPI in steps of ${NXP_DPI_STEP}.`);
    if (s.live && !(s.enabled & (1 << change.stage)))
      fail(
        "That stage is off, and the mouse ignores its DPI. Turn it on first.",
      );
  }
  if (change.kind === "enabled") {
    if (stage(change.stage) === 0) fail("The sniper stage is always on.");
    const mask = change.on
      ? s.enabled | (1 << change.stage)
      : s.enabled & ~(1 << change.stage);
    if (!(mask & ((1 << slots) - 2))) fail("Keep at least one stage on.");
    if (!change.on && change.stage === s.current)
      fail("Make another stage the current one first.");
  }
  if (change.kind === "current") {
    if (stage(change.value) === 0)
      fail("The mouse starts at a normal stage, not the sniper stage.");
    if (!(s.enabled & (1 << change.value)))
      fail("That stage is off. Turn it on first.");
  }
  if (
    change.kind === "lift" &&
    !(
      Number.isInteger(change.value) &&
      change.value >= NXP_LIFT.min &&
      change.value <= NXP_LIFT.max
    )
  )
    fail("Lift height is 1–5.");
}

const CONFIRM = "The mouse did not confirm the new value.";

export const applyCorsairNxp = (
  device: NxpHid,
  change: NxpChange,
  timeout = 1000,
) =>
  withNxp(
    device,
    async (session) => {
      const { link, model } = session;
      const p = profile(model);
      const s = await readState(session);
      check(change, s);
      if (change.kind === "dpi") {
        const v = change.value;
        const c = s.stages[change.stage].color;
        // Byte 4 = 0: X and Y are the same. Little-endian in both groups.
        await link.set([
          SET,
          FIELD,
          SUB.dpi | change.stage,
          p,
          0,
          v & 0xff,
          v >> 8,
          v & 0xff,
          v >> 8,
          ...c,
        ]);
      }
      if (change.kind === "enabled") {
        const mask = change.on
          ? s.enabled | (1 << change.stage)
          : s.enabled & ~(1 << change.stage);
        await link.set([SET, FIELD, SUB.mask, p, mask]);
      }
      if (change.kind === "current")
        await link.set([SET, FIELD, SUB.stage, p, change.value]);
      if (change.kind === "lift")
        await link.set([SET, FIELD, SUB.lift, p, change.value]);
      if (change.kind === "snap")
        await link.set([SET, FIELD, SUB.snap, p, change.on ? 1 : 0, 0x05]);
      const after = await readState(session);
      const ok =
        change.kind === "dpi"
          ? after.stages[change.stage].dpi === change.value &&
            after.stages[change.stage].y === change.value
          : change.kind === "enabled"
            ? !!(after.enabled & (1 << change.stage)) === change.on
            : change.kind === "current"
              ? after.current === change.value
              : change.kind === "lift"
                ? after.lift === change.value
                : after.snap === change.on;
      if (!ok) throw new Error(CONFIRM);
      return after;
    },
    timeout,
  );
