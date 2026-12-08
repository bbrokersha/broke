import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Older Corsair RGB mice on the NXP protocol (before Bragi): M65, M65 PRO,
 * Sabre, Scimitar, Harpoon, Harpoon PRO, Katar.
 *
 * Sources, read as text: ckb-next (GPL-2.0, e22eaf2) src/daemon/dpi.c,
 * nxp_proto.h, usb.h, usb.c, devnode.c, device_mouse.c, usb_mac.c; OpenRGB
 * (GPL-2.0, master) Controllers/CorsairPeripheralController/
 * CorsairPeripheralControllerDetect.cpp and CorsairPeripheralController.cpp.
 * Code here is BROKE's own. BROKE has not been run on any of these mice.
 *
 * OpenRGB opens these mice through hidapi on interface 1, usage page FFC2,
 * writes 64-byte output reports without a report id and reads the answer
 * as an input report (falling back to feature reports); that is the path a
 * browser has. Commands: [0x07 set | 0x0E get, field, …]. Field 0x13 holds
 * the mouse settings; byte 3 = 1 selects the stored hardware profile, as
 * ckb-next's hwload/hwsave do. A get is answered with its own first four
 * bytes.
 *
 * Quirks honoured here:
 * - The mouse is recognised by the firmware query (0x0E 0x01): byte 0x14
 *   is 0xC1 on a mouse (OpenRGB). Nothing is written otherwise.
 * - Stage 0 is the sniper stage and has no enable bit; stages 1–5 do.
 * - A stage write carries the stage's indicator colour (bytes 9–11), so the
 *   colour read from the mouse is written back unchanged.
 * - Polling is write-only and the mouse reconnects after a change, so it
 *   cannot be confirmed; BROKE leaves it alone.
 * - Models in ckb-next's USES_FILE_HWSAVE list (Glaive, Scimitar PRO/Elite,
 *   M65 RGB Elite, Ironclaw, Nightsword, Dark Core) are not claimed: ckb-next
 *   never loads their stored profile, so reading it back is unconfirmed.
 *   The Glaive RGB PRO is not on that list.
 */
export interface NxpHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}

/** Product id → name and top DPI (ckb-next mouse_dpi_list). */
export const NXP_MICE: Record<number, { name: string; max: number }> = {
  0x1b12: { name: "Corsair M65 RGB", max: 8200 },
  0x1b2e: { name: "Corsair M65 PRO RGB", max: 12000 },
  0x1b14: { name: "Corsair Sabre RGB (optical)", max: 6400 },
  0x1b19: { name: "Corsair Sabre RGB (laser)", max: 8200 },
  0x1b2f: { name: "Corsair Sabre RGB", max: 10000 },
  0x1b32: { name: "Corsair Sabre RGB (optical)", max: 6400 },
  0x1b1e: { name: "Corsair Scimitar RGB", max: 12000 },
  0x1b3c: { name: "Corsair Harpoon RGB", max: 6000 },
  0x1b75: { name: "Corsair Harpoon RGB PRO", max: 12000 },
  0x1b22: { name: "Corsair Katar", max: 8000 },
  // Not in ckb-next's file-save list, so its stored profile loads like the
  // others; ckb-next sends the stage colour with every DPI write to it.
  0x1b74: { name: "Corsair Glaive RGB PRO", max: 16000 },
};
type Ids = { vendorId: number | null; productId: number | null };
export const nxpModelFor = (d: Ids) =>
  d.vendorId === 0x1b1c && d.productId !== null
    ? (NXP_MICE[d.productId] ?? null)
    : null;
export const nxpInterface = (d: BrowserHidDevice) =>
  d.collections.some((c) => c.usagePage === 0xffc2);

export const NXP_STAGES = 6;
export const NXP_DPI_MIN = 100;
export const NXP_DPI_STEP = 50;
export const NXP_LIFT = { min: 1, max: 5 };

const SET = 0x07;
const GET = 0x0e;
const FIELD = 0x13;
const SUB = { stage: 0x02, lift: 0x03, snap: 0x04, mask: 0x05, dpi: 0xd0 };
const HW = 1;
const SIZE = 64;

export type NxpStage = { dpi: number; y: number; color: number[] };
export type NxpState = {
  name: string;
  max: number;
  /** 0 is the sniper stage. */
  stages: NxpStage[];
  /** Enabled stages (bit per stage; the sniper stage has none). */
  enabled: number;
  /** Stage the profile starts at. */
  current: number;
  lift: number;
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

/** One request at a time; answers come as input reports or feature reports. */
class Link {
  private waiting: {
    head: number[];
    resolve: (d: number[]) => void;
  } | null = null;
  feature = false;
  constructor(
    private device: NxpHid,
    private timeout: number,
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
  private viaInput(bytes: number[], head: number[]) {
    return new Promise<number[] | null>((resolve, reject) => {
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
      this.device.sendReport(0, frame(bytes)).catch((e) => {
        clearTimeout(timer);
        this.waiting = null;
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }
  private async viaFeature(bytes: number[], head: number[]) {
    await this.device.sendFeatureReport(0, frame(bytes));
    const v = await this.device.receiveFeatureReport(0);
    let d = Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    if (d.length > SIZE && d[0] === 0) d = d.slice(1);
    return head.every((b, i) => d[i] === b) ? d : null;
  }
  /** A get; resolves with the whole answer. */
  async get(bytes: number[], head = bytes.slice(0, 4)) {
    const d = this.feature
      ? await this.viaFeature(bytes, head)
      : await this.viaInput(bytes, head);
    if (!d)
      throw new Error(
        "The mouse did not answer. Close Corsair iCUE and connect the mouse again.",
      );
    return d;
  }
  /** Identify, choosing the input or feature path the way OpenRGB does. */
  async identify() {
    const ask = [GET, 0x01];
    let d = await this.viaInput(ask, ask);
    if (!d) {
      d = await this.viaFeature(ask, ask).catch(() => null);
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

async function withNxp<T>(
  device: NxpHid,
  run: (link: Link, model: { name: string; max: number }) => Promise<T>,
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
  const link = new Link(device, timeout);
  await device.open();
  device.addEventListener("inputreport", link.input);
  try {
    const id = await link.identify();
    if (!id)
      throw new Error(
        "The mouse did not answer. Close Corsair iCUE and connect the mouse again.",
      );
    if (id[0x14] !== 0xc1)
      throw new Error(
        "This device does not report itself as a Corsair mouse. Nothing was changed.",
      );
    return await run(link, model);
  } finally {
    device.removeEventListener("inputreport", link.input);
    await device.close().catch(() => {});
  }
}

async function readState(
  link: Link,
  model: { name: string; max: number },
): Promise<NxpState> {
  const one = async (sub: number) => (await link.get([GET, FIELD, sub, HW]))[4];
  const enabled = (await one(SUB.mask)) & ((1 << NXP_STAGES) - 1);
  const current = await one(SUB.stage);
  const lift = await one(SUB.lift);
  const snap = !!(await one(SUB.snap));
  const stages: NxpStage[] = [];
  for (let i = 0; i < NXP_STAGES; i++) {
    const d = await link.get([GET, FIELD, SUB.dpi | i, HW]);
    stages.push({
      dpi: d[5] | (d[6] << 8),
      y: d[7] | (d[8] << 8),
      color: [d[9], d[10], d[11]],
    });
  }
  return {
    name: model.name,
    max: model.max,
    stages,
    enabled,
    current: current < NXP_STAGES ? current : 0,
    lift,
    snap,
  };
}

export const readCorsairNxp = (device: NxpHid, timeout = 1000) =>
  withNxp(device, readState, timeout);

function check(change: NxpChange, s: NxpState) {
  const fail = (m: string): never => {
    throw new Error(m);
  };
  const stage = (v: number) =>
    Number.isInteger(v) && v >= 0 && v < NXP_STAGES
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
  }
  if (change.kind === "enabled") {
    if (stage(change.stage) === 0) fail("The sniper stage is always on.");
    const mask = change.on
      ? s.enabled | (1 << change.stage)
      : s.enabled & ~(1 << change.stage);
    if (!(mask & 0b111110)) fail("Keep at least one stage on.");
    if (!change.on && change.stage === s.current)
      fail("Make another stage the starting one first.");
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
    async (link, model) => {
      const s = await readState(link, model);
      check(change, s);
      if (change.kind === "dpi") {
        const v = change.value;
        const c = s.stages[change.stage].color;
        await link.set([
          SET,
          FIELD,
          SUB.dpi | change.stage,
          HW,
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
        await link.set([SET, FIELD, SUB.mask, HW, mask]);
      }
      if (change.kind === "current")
        await link.set([SET, FIELD, SUB.stage, HW, change.value]);
      if (change.kind === "lift")
        await link.set([SET, FIELD, SUB.lift, HW, change.value]);
      if (change.kind === "snap")
        await link.set([SET, FIELD, SUB.snap, HW, change.on ? 1 : 0, 0x05]);
      const after = await readState(link, model);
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
