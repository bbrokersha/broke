import { released } from "./release";
import type { BrowserHidDevice } from "../browser";

/**
 * Razer mice (and other devices speaking the same report), from OpenRazer
 * (github.com/openrazer/openrazer, master, read 2026-11-30):
 * driver/razercommon.h (report struct, status codes), razerchromacommon.c
 * (command bytes), razermouse_driver.c / .h (reply parsing, product ids,
 * wait times). Implemented from them, not copied. Not checked on a
 * physical Razer device by BROKE.
 *
 * Feature report 0, 90 bytes:
 *   [status, transaction id, remaining packets (2, BE), protocol type,
 *    data size, command class, command id, arguments × 80, crc, reserved]
 * crc = XOR of bytes 2…87. Reply: same class/id; status 0x02 ok, 0x01
 * busy, 0x03 failure, 0x04 timeout, 0x05 not supported. Command id with
 * the top bit set reads, without it writes. The transaction id differs by
 * model (0xFF, 0x3F, 0x1F); BROKE finds it by asking for the firmware
 * version, a harmless read, with each in turn.
 */
export interface RazerHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}
export const RAZER = 0x1532;
/** The collection carrying the 90-byte feature report 0. */
export const razerInterface = (d: BrowserHidDevice) =>
  d.vendorId === RAZER &&
  d.collections.some((c) =>
    c.featureReports?.some(
      (r) =>
        r.reportId === 0 &&
        r.items.reduce((n, i) => n + i.reportSize * i.reportCount, 0) === 720,
    ),
  );

export function razerPacket(
  tid: number,
  cls: number,
  id: number,
  size: number,
  args: number[] = [],
) {
  const p = new Uint8Array(90);
  p[1] = tid;
  p[5] = size;
  p[6] = cls;
  p[7] = id;
  p.set(args, 8);
  let crc = 0;
  for (let i = 2; i < 88; i++) crc ^= p[i];
  p[88] = crc;
  return p;
}

const VARSTORE = 0x01;
const NOSTORE = 0x00;
const BATTERY_LED = 0x03;
export const razerLeds = [
  { id: 0x01, name: "Scroll wheel" },
  { id: 0x04, name: "Logo" },
  { id: 0x05, name: "Backlight" },
];
/**
 * What OpenRazer (master d2ef627, read 2026-12-31) says about one model.
 * Other mice are still found by trying transaction ids.
 */
export interface RazerMouseModel {
  name: string;
  /** Transaction id for settings, and the separate one for lighting. */
  tid: number;
  lightTid: number;
  /** Pause before the reply is ready (RAZER_VIPER_MOUSE_RECEIVER_WAIT_US). */
  waitMs: number;
  dpiMax: number;
  leds: number[];
  /** The receiver sits in the charging dock and sets its light. */
  dock: boolean;
}
const viperUltimate = {
  name: "Razer Viper Ultimate",
  tid: 0xff,
  lightTid: 0x3f,
  waitMs: 60,
  dpiMax: 20000,
  leds: [0x04],
};
const models: Record<number, RazerMouseModel> = {
  0x007a: { ...viperUltimate, dock: false }, // on its cable
  0x007b: { ...viperUltimate, dock: true }, // through the receiver
};
export const razerMouseModel = (d: {
  vendorId: number | null;
  productId: number | null;
}): RazerMouseModel | null =>
  d.vendorId === RAZER && d.productId !== null
    ? (models[d.productId] ?? null)
    : null;
export const MAX_STAGES = 5;

const rates1: Record<number, number> = { 1: 1000, 2: 500, 8: 125 };
const rates2: Record<number, number> = {
  0x01: 8000,
  0x02: 4000,
  0x04: 2000,
  0x08: 1000,
  0x10: 500,
  0x20: 250,
  0x40: 125,
};
const code = (table: Record<number, number>, hz: number) =>
  Number(Object.entries(table).find(([, v]) => v === hz)?.[0]);

export type RazerDpi = { x: number; y: number };
export type RazerStages = { active: number; list: RazerDpi[] };
export type RazerState = {
  model: RazerMouseModel | null;
  firmware: string;
  battery: { percent: number; charging: boolean } | null;
  dpi: RazerDpi | null;
  /** DPI stages stored in the mouse; read only for known models. */
  stages: RazerStages | null;
  rate: { hz: number; choices: number[]; hyper: boolean } | null;
  idle: number | null;
  lowBattery: number | null;
  leds: { id: number; name: string; brightness: number }[];
};
export type RazerChange =
  | { kind: "dpi"; x: number; y: number }
  | ({ kind: "stages" } & RazerStages)
  | { kind: "rate"; hz: number }
  | { kind: "idle"; seconds: number }
  | { kind: "lowBattery"; value: number }
  | { kind: "brightness"; led: number; value: number };
export type RazerRgb = [number, number, number];
export type RazerEffect =
  | { kind: "off"; led: number }
  | { kind: "static"; led: number; rgb: RazerRgb }
  | { kind: "spectrum"; led: number }
  /** Lights up on a click; speed 1 to 4. */
  | { kind: "reactive"; led: number; speed: number; rgb: RazerRgb }
  /** No colour: random colours; one or two: those colours. */
  | { kind: "breathing"; led: number; colors: RazerRgb[] }
  /** Dock light while charging: a colour, or null for the mouse's effect. */
  | { kind: "dock"; rgb: RazerRgb | null };

class Unsupported extends Error {}

export class RazerSession {
  tid = 0;
  readonly model: RazerMouseModel | null;
  constructor(
    private device: RazerHid,
    private wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.model = razerMouseModel(device);
  }
  /** One command: send, then read until a final status (busy → wait). */
  async command(cls: number, id: number, size: number, args: number[] = []) {
    const tid = this.model && cls === 0x0f ? this.model.lightTid : this.tid;
    await this.device.sendFeatureReport(
      0,
      razerPacket(tid, cls, id, size, args),
    );
    for (const delay of this.model
      ? [this.model.waitMs, 60, 120, 250, 400]
      : [2, 30, 60, 120, 250, 400]) {
      await this.wait(delay);
      const view = await this.device.receiveFeatureReport(0);
      let r = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      if (r.length === 91) r = r.slice(1); // some stacks keep the report id
      if (r[6] !== cls || (r[7] & 0x7f) !== (id & 0x7f)) continue;
      if (r[0] === 0x02) return r.slice(8, 88);
      if (r[0] === 0x05) throw new Unsupported("Not supported by this device.");
      if (r[0] === 0x03 || r[0] === 0x04)
        throw new Error("The device rejected the command.");
      // 0x00 new / 0x01 busy: wait and read again
    }
    throw new Error(
      "The device did not answer. Wake it (move it) and try again.",
    );
  }
  async open() {
    if (!razerInterface(this.device))
      throw new Error(
        "The Razer control interface is not available to the browser for this device.",
      );
    if (!(await released(this.device)))
      throw new Error(
        "The device connection is busy. Close Razer Synapse and try again.",
      );
    await this.device.open();
    for (const tid of this.model ? [this.model.tid] : [0x1f, 0x3f, 0xff]) {
      this.tid = tid;
      try {
        await this.command(0x00, 0x81, 0x02); // firmware version
        return;
      } catch {
        // wrong transaction id for this model
      }
    }
    throw new Error(
      "The device did not answer. Wake it (move it) and try again.",
    );
  }
  async close() {
    await this.device.close().catch(() => {});
  }
}

export async function withRazer<T>(
  device: RazerHid,
  run: (s: RazerSession) => Promise<T>,
  session = new RazerSession(device),
) {
  try {
    await session.open();
    return await run(session);
  } finally {
    await session.close();
  }
}

const optional = async <T>(read: () => Promise<T>) => {
  try {
    return await read();
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
};
/** `[storage, active, count, (number, X, Y, 0, 0) × count]`, big endian. */
function parseStages(a: Uint8Array): RazerStages | null {
  const count = a[2];
  if (count < 1 || count > MAX_STAGES) return null;
  return {
    active: a[1],
    list: Array.from({ length: count }, (_, i) => {
      const o = 4 + i * 7;
      return { x: (a[o] << 8) | a[o + 1], y: (a[o + 2] << 8) | a[o + 3] };
    }),
  };
}
const sameStages = (a: RazerStages | null, b: RazerStages) =>
  !!a &&
  a.active === b.active &&
  a.list.length === b.list.length &&
  a.list.every((d, i) => d.x === b.list[i].x && d.y === b.list[i].y);

async function snapshot(s: RazerSession): Promise<RazerState> {
  const fw = await s.command(0x00, 0x81, 0x02);
  const battery = await optional(async () => {
    const level = (await s.command(0x07, 0x80, 0x02))[1];
    const charging = await optional(
      async () => (await s.command(0x07, 0x84, 0x02))[1] === 1,
    );
    return { percent: Math.round((level / 255) * 100), charging: !!charging };
  });
  const dpi = await optional(async () => {
    // OpenRazer reads the known models' live DPI, not the stored one.
    const a = s.model
      ? await s.command(0x04, 0x85, 0x07, [NOSTORE])
      : await s.command(0x04, 0x85, 0x07, [VARSTORE]).catch(async (e) => {
          if (e instanceof Unsupported)
            return s.command(0x04, 0x85, 0x07, [NOSTORE]);
          throw e;
        });
    return { x: (a[1] << 8) | a[2], y: (a[3] << 8) | a[4] };
  });
  const stages = s.model
    ? await optional(async () =>
        parseStages(await s.command(0x04, 0x86, 0x26, [VARSTORE])),
      )
    : null;
  // The known models have no HyperPolling: only the classic rate command.
  let rate: RazerState["rate"] = s.model
    ? null
    : await optional(async () => {
        const a = await s.command(0x00, 0xc0, 0x01);
        const hz = rates2[a[1]];
        return hz
          ? {
              hz,
              choices: Object.values(rates2).sort((x, y) => x - y),
              hyper: true,
            }
          : null;
      });
  rate ??= await optional(async () => {
    const hz = rates1[(await s.command(0x00, 0x85, 0x01))[0]];
    return hz ? { hz, choices: [125, 500, 1000], hyper: false } : null;
  });
  const idle = await optional(async () => {
    const a = await s.command(0x07, 0x83, 0x02);
    return (a[0] << 8) | a[1];
  });
  const lowBattery = await optional(
    async () => (await s.command(0x07, 0x81, 0x01))[0],
  );
  const leds: RazerState["leds"] = [];
  for (const led of razerLeds) {
    if (s.model && !s.model.leds.includes(led.id)) continue;
    const b = await optional(
      async () => (await s.command(0x0f, 0x84, 0x03, [VARSTORE, led.id]))[2],
    );
    if (b !== null) leds.push({ ...led, brightness: b });
  }
  return {
    model: s.model,
    firmware: `v${fw[0]}.${fw[1]}`,
    battery,
    dpi,
    stages,
    rate,
    idle,
    lowBattery,
    leds,
  };
}
export const readRazer = (device: RazerHid, session?: RazerSession) =>
  withRazer(device, snapshot, session);

/** One setting; then everything is read again and must show the change. */
export function applyRazer(
  device: RazerHid,
  change: RazerChange,
  session?: RazerSession,
) {
  return withRazer(
    device,
    async (s) => {
      const before = await snapshot(s);
      const max = s.model?.dpiMax ?? 50000;
      const checkDpi = (d: RazerDpi) => {
        for (const v of [d.x, d.y])
          if (!Number.isInteger(v) || v < 100 || v > max)
            throw new Error(`DPI is 100 to ${max.toLocaleString("en-US")}.`);
      };
      if (change.kind === "dpi") {
        if (!before.dpi) throw new Error("No DPI control on this device.");
        checkDpi(change);
        await s.command(0x04, 0x05, 0x07, [
          VARSTORE,
          change.x >> 8,
          change.x & 0xff,
          change.y >> 8,
          change.y & 0xff,
          0,
          0,
        ]);
      } else if (change.kind === "stages") {
        if (!before.stages) throw new Error("No DPI stages on this device.");
        const { list, active } = change;
        if (list.length < 1 || list.length > MAX_STAGES)
          throw new Error(`The mouse holds 1 to ${MAX_STAGES} DPI stages.`);
        if (!Number.isInteger(active) || active < 1 || active > list.length)
          throw new Error("Choose one of the stages as the active one.");
        list.forEach(checkDpi);
        await s.command(0x04, 0x06, 0x26, [
          VARSTORE,
          active,
          list.length,
          ...list.flatMap((d, i) => [
            i,
            d.x >> 8,
            d.x & 0xff,
            d.y >> 8,
            d.y & 0xff,
            0,
            0,
          ]),
        ]);
      } else if (change.kind === "rate") {
        if (!before.rate?.choices.includes(change.hz))
          throw new Error("This polling rate is not offered.");
        if (before.rate.hyper)
          await s.command(0x00, 0x40, 0x02, [0x00, code(rates2, change.hz)]);
        else await s.command(0x00, 0x05, 0x01, [code(rates1, change.hz)]);
      } else if (change.kind === "idle") {
        if (before.idle === null) throw new Error("No sleep timer.");
        if (change.seconds < 60 || change.seconds > 900)
          throw new Error("Sleep is 60 to 900 seconds.");
        await s.command(0x07, 0x03, 0x02, [
          change.seconds >> 8,
          change.seconds & 0xff,
        ]);
      } else if (change.kind === "lowBattery") {
        if (before.lowBattery === null)
          throw new Error("No low-battery setting.");
        if (change.value < 0x0c || change.value > 0x3f)
          throw new Error("Low-battery warning is 12 to 63.");
        await s.command(0x07, 0x01, 0x01, [change.value]);
      } else {
        if (!before.leds.some((l) => l.id === change.led))
          throw new Error("This light is not on the device.");
        if (change.value < 0 || change.value > 255)
          throw new Error("Brightness is 0 to 255.");
        await s.command(0x0f, 0x04, 0x03, [VARSTORE, change.led, change.value]);
      }
      const after = await snapshot(s);
      const ok =
        change.kind === "dpi"
          ? after.dpi?.x === change.x && after.dpi?.y === change.y
          : change.kind === "stages"
            ? sameStages(after.stages, change)
            : change.kind === "rate"
              ? after.rate?.hz === change.hz
              : change.kind === "idle"
                ? after.idle === change.seconds
                : change.kind === "lowBattery"
                  ? after.lowBattery === change.value
                  : after.leds.find((l) => l.id === change.led)?.brightness ===
                    change.value;
      if (!ok)
        throw new Error(
          "The device did not confirm the change. Read it again before retrying.",
        );
      return after;
    },
    session,
  );
}

/** Lighting effects: each sent once; Razer devices do not report them back. */
export function sendRazerEffect(
  device: RazerHid,
  effects: RazerEffect[],
  session?: RazerSession,
) {
  return withRazer(
    device,
    async (s) => {
      for (const effect of effects) {
        if (effect.kind === "dock") {
          if (!s.model?.dock) throw new Error("No charging dock light here.");
          await s.command(0x03, 0x10, 0x01, [effect.rgb ? 1 : 0]);
          if (effect.rgb)
            await s.command(0x03, 0x01, 0x05, [
              NOSTORE,
              BATTERY_LED,
              ...effect.rgb,
            ]);
          continue;
        }
        if (effect.kind === "reactive" || effect.kind === "breathing") {
          if (!s.model?.leds.includes(effect.led))
            throw new Error("This effect is not known for this device.");
        }
        if (effect.kind === "reactive") {
          if (![1, 2, 3, 4].includes(effect.speed))
            throw new Error("Reactive speed is 1 to 4.");
          await s.command(0x0f, 0x02, 0x09, [
            VARSTORE,
            effect.led,
            0x05,
            0,
            effect.speed,
            0x01,
            ...effect.rgb,
          ]);
        } else if (effect.kind === "breathing") {
          const n = effect.colors.length;
          if (n > 2) throw new Error("Breathing takes up to two colours.");
          await s.command(0x0f, 0x02, 6 + 3 * n, [
            VARSTORE,
            effect.led,
            0x02,
            n,
            0,
            n,
            ...effect.colors.flat(),
          ]);
        } else if (effect.kind === "off")
          await s.command(0x0f, 0x02, 0x06, [
            VARSTORE,
            effect.led,
            0x00,
            0,
            0,
            0,
          ]);
        else if (effect.kind === "spectrum")
          await s.command(0x0f, 0x02, 0x06, [
            VARSTORE,
            effect.led,
            0x03,
            0,
            0,
            0,
          ]);
        else
          await s.command(0x0f, 0x02, 0x09, [
            VARSTORE,
            effect.led,
            0x01,
            0,
            0,
            0x01,
            ...effect.rgb,
          ]);
      }
    },
    session,
  );
}
