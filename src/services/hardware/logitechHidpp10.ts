import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import { LOGITECH, type LogiHid } from "./logitech";

/**
 * Older Logitech gaming mice that speak only HID++ 1.0 (registers, not
 * features): G5, G9, G9x, G500, G500s, G700, G700s. The HID++ 2.0 panel
 * cannot talk to them.
 *
 * Source: libratbag (MIT, f77322f), src/hidpp10.c, src/hidpp10.h,
 * src/hidpp-generic.h, src/driver-hidpp10.c and the data/devices files of
 * these mice, read as text. Code here is BROKE's own. BROKE has not been run
 * on any of these mice.
 *
 * Short report 0x10: [device index, sub id, register, p0, p1, p2]; long
 * report 0x11: the same with 16 parameters. Sub ids: 0x80 set, 0x81 get,
 * 0x82 set long, 0x83 get long. Errors: [index, 0x8F, sub id, register,
 * code].
 *
 * What BROKE does:
 * - The current DPI (register 0x63) is read, set and read back. G9 uses the
 *   short register with one byte; the others the long one with X and Y.
 *   Raw values follow each mouse's DPI table in libratbag: a list maps to
 *   0x80 + position; a range maps value i to round((min + step·i) / 25)·25.
 * - The polling rate (register 0x64, milliseconds between reports) is only
 *   shown: libratbag's setter sends a get request, so writing it was never
 *   exercised.
 *
 * Not taken: profiles and their stored DPI stages, buttons and LEDs live in
 * flash pages behind a directory with CRCs; switching profile is confirmed
 * only through that directory. The current DPI is not stored: the mouse
 * returns to its profile's stage after a DPI button press or a replug.
 */
type DpiTable =
  | { kind: "list"; values: number[] }
  | { kind: "range"; min: number; max: number; step: number };
export type Hidpp10Model = {
  name: string;
  /** Device index: 0xFF on a cable, 1 behind the G700 receiver. */
  index: number;
  dpi: DpiTable;
  /** G9: one-byte current resolution on the short register. */
  short: boolean;
};
const LIST_G5 = [400, 800, 1600, 2000];
const LIST_G9 = Array.from({ length: 16 }, (_, i) => 200 * (i + 1));
const R5700 = { kind: "range", min: 0, max: 5700, step: 23.53 } as const;
const R8200 = { kind: "range", min: 0, max: 8200, step: 50 } as const;
const m = (
  name: string,
  dpi: DpiTable,
  index = 0xff,
  short = false,
): Hidpp10Model => ({ name, index, dpi, short });
export const HIDPP10_MODELS: Record<number, Hidpp10Model> = {
  0xc041: m("Logitech G5", { kind: "list", values: LIST_G5 }),
  0xc049: m("Logitech G5 (2007)", { kind: "list", values: LIST_G5 }),
  0xc048: m("Logitech G9", { kind: "list", values: LIST_G9 }, 0xff, true),
  0xc066: m("Logitech G9x", { kind: "range", min: 200, max: 5700, step: 50 }),
  0xc249: m("Logitech G9x (Call of Duty MW3 Edition)", R5700),
  0xc068: m("Logitech G500", R5700),
  0xc24e: m("Logitech G500s", R8200),
  0xc06b: m("Logitech G700", R5700),
  0xc07c: m("Logitech G700s", R8200),
  0xc531: m("Logitech G700 (receiver)", R5700, 1),
};
type Ids = { vendorId: number | null; productId: number | null };
export const hidpp10ModelFor = (d: Ids) =>
  d.vendorId === LOGITECH && d.productId !== null
    ? (HIDPP10_MODELS[d.productId] ?? null)
    : null;
/** A collection that takes both the short (0x10) and long (0x11) reports. */
export const hidpp10Interface = (d: BrowserHidDevice) =>
  d.vendorId === LOGITECH &&
  d.collections.some((c) => {
    const ids = (c.outputReports ?? []).map((r) => r.reportId);
    return ids.includes(0x10) && ids.includes(0x11);
  });

/** Raw value → DPI, as libratbag builds the table. */
export function hidpp10Table(t: DpiTable): [number, number][] {
  if (t.kind === "list") return t.values.map((v, i) => [0x80 + i, v]);
  const top = Math.floor((t.max - t.min) / t.step);
  return Array.from({ length: top }, (_, k) => {
    const i = k + 1;
    return [i, Math.round((t.min + t.step * i) / 25) * 25];
  });
}
/** DPI values a model offers, without repeats, lowest first. */
export const hidpp10Choices = (model: Hidpp10Model) => [
  ...new Set(hidpp10Table(model.dpi).map(([, v]) => v)),
];
/** The raw value for a DPI, nearest first (libratbag's mapping). */
export function hidpp10Raw(model: Hidpp10Model, dpi: number) {
  let best: [number, number] | null = null;
  for (const e of hidpp10Table(model.dpi))
    if (!best || Math.abs(e[1] - dpi) < Math.abs(best[1] - dpi)) best = e;
  return best![0];
}
const dpiOf = (model: Hidpp10Model, raw: number) =>
  hidpp10Table(model.dpi).find(([r]) => r === raw)?.[1] ?? null;

export type Hidpp10State = {
  name: string;
  /** Current DPI; null when the mouse holds a value outside its table. */
  dpi: number | null;
  /** Separate Y, when it differs from X. */
  dpiY: number | null;
  hertz: number | null;
};

type Reply = Uint8Array;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One HID++ 1.0 register exchange at a time. */
class Session {
  private pending: {
    sub: number;
    reg: number;
    resolve: (d: Reply) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  constructor(
    private device: LogiHid,
    private index: number,
    private timeout: number,
  ) {}
  input = (event: Event) => {
    const e = event as Event & { reportId: number; data: DataView };
    const p = this.pending;
    if (!p || (e.reportId !== 0x10 && e.reportId !== 0x11)) return;
    const d = new Uint8Array(
      e.data.buffer,
      e.data.byteOffset,
      e.data.byteLength,
    );
    // The reply's device index may differ from ours (libratbag ignores it).
    if (d[1] === p.sub && d[2] === p.reg) {
      clearTimeout(p.timer);
      this.pending = null;
      p.resolve(d.slice());
    } else if (d[1] === 0x8f && d[2] === p.sub && d[3] === p.reg) {
      clearTimeout(p.timer);
      this.pending = null;
      p.reject(
        new Error(`The mouse refused the request (HID++ 1.0 error ${d[4]}).`),
      );
    }
  };
  call(long: boolean, sub: number, reg: number, params: number[] = []) {
    return new Promise<Reply>((resolve, reject) => {
      const packet = new Uint8Array(long ? 19 : 6);
      packet.set([this.index, sub, reg, ...params]);
      this.pending = {
        sub,
        reg,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.pending = null;
          reject(
            new Error(
              "The mouse did not answer. Wake it (move it) and try again.",
            ),
          );
        }, this.timeout),
      };
      this.device.sendReport(long ? 0x11 : 0x10, packet).catch((e) => {
        if (this.pending) clearTimeout(this.pending.timer);
        this.pending = null;
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }
}

async function withHidpp10<T>(
  device: LogiHid,
  run: (s: Session, model: Hidpp10Model) => Promise<T>,
  timeout: number,
): Promise<T> {
  const model = hidpp10ModelFor(device);
  if (!model || !hidpp10Interface(device))
    throw new Error(
      "The Logitech HID++ interface is missing. Connect the mouse again.",
    );
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close Logitech Gaming Software or G HUB and try again.",
    );
  const session = new Session(device, model.index, timeout);
  await device.open();
  device.addEventListener("inputreport", session.input);
  try {
    return await run(session, model);
  } finally {
    device.removeEventListener("inputreport", session.input);
    await device.close().catch(() => {});
  }
}

async function readDpi(s: Session, model: Hidpp10Model) {
  if (model.short) {
    const r = await s.call(false, 0x81, 0x63);
    const raw = r[3] | (r[4] << 8);
    return { x: raw, y: raw };
  }
  const r = await s.call(false, 0x83, 0x63);
  return { x: r[3] | (r[4] << 8), y: r[5] | (r[6] << 8) };
}
async function readState(s: Session, model: Hidpp10Model) {
  const { x, y } = await readDpi(s, model);
  let hertz: number | null = null;
  try {
    const r = await s.call(false, 0x81, 0x64);
    hertz = r[3] ? Math.round(1000 / r[3]) : null;
  } catch {
    hertz = null; // not every mouse has the register
  }
  const state: Hidpp10State = {
    name: model.name,
    dpi: dpiOf(model, x),
    dpiY: y === x ? null : dpiOf(model, y),
    hertz,
  };
  return { state, raw: { x, y } };
}

export const readHidpp10 = (device: LogiHid, timeout = 1500) =>
  withHidpp10(
    device,
    async (s, model) => (await readState(s, model)).state,
    timeout,
  );

/** Sets the current DPI, X and Y together, and reads it back. */
export const applyHidpp10Dpi = (
  device: LogiHid,
  dpi: number,
  timeout = 1500,
  settle = 30,
) =>
  withHidpp10(
    device,
    async (s, model) => {
      const choices = hidpp10Choices(model);
      if (!choices.includes(dpi))
        throw new Error(
          `Choose one of the values the ${model.name} offers (${choices[0]}–${choices[choices.length - 1]}).`,
        );
      const raw = hidpp10Raw(model, dpi);
      if (model.short) await s.call(false, 0x80, 0x63, [raw]);
      else
        await s.call(true, 0x82, 0x63, [
          raw & 0xff,
          raw >> 8,
          raw & 0xff,
          raw >> 8,
        ]);
      await sleep(settle);
      const after = await readState(s, model);
      if (after.raw.x !== raw || after.raw.y !== raw)
        throw new Error("The mouse did not confirm the new value.");
      return after.state;
    },
    timeout,
  );
