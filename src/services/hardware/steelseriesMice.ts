import { released } from "./release";
import type { BrowserHidDevice } from "../browser";
import data from "./rivalcfg.json";

/**
 * SteelSeries mice described by rivalcfg (github.com/flozz/rivalcfg,
 * master 189ff05, read 2026-11-30). The device profiles were parsed as
 * data (ast.literal_eval of their text, never executed) into
 * rivalcfg.json; the value encoders below follow rivalcfg's handlers
 * (choice, rgbcolor, reactive_rgbcolor, range, range_choice,
 * multidpi_range, multidpi_range_choice, none) and mouse.py:
 *  - packet: report 0 + command + value + suffix, padded to the profile's
 *    packet length (or the report size), output or feature report;
 *  - wireless variants: first command byte | 0x40 and a 64-byte read back;
 *  - at least 50 ms between commands (rivalcfg: faster can hang a mouse);
 *  - after a setting, the profile's save command.
 * Settings are never readable on these mice — sent and marked
 * unconfirmed. Battery is read where the profile describes it.
 * Not checked on a physical SteelSeries mouse by BROKE.
 */
export interface SteelMouseHid extends BrowserHidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  sendFeatureReport?(reportId: number, data: Uint8Array): Promise<void>;
}
type Range3 = [number, number, number];
export type RivalSetting = {
  label: string;
  description?: string;
  report_type: "output" | "feature";
  command: number[];
  command_suffix?: number[];
  value_type: string;
  choices?: Record<string, number | number[]>;
  input_range?: Range3;
  output_range?: Range3;
  /** A sensor table name, or the table itself. */
  output_choices?: string | Record<string, number>;
  dpi_length_byte?: number;
  range_length_byte?: number;
  first_preset?: number;
  max_preset_count?: number;
  count_mode?: "number" | "flag";
  packet_length?: number;
  readback_length?: number;
  default?: unknown;
};
export type RivalProfile = {
  name: string;
  models: { name: string; product_id: number }[];
  settings: Record<string, RivalSetting>;
  skipped: string[];
  save_command?: {
    report_type: "output" | "feature";
    command: number[];
    packet_length?: number;
    readback_length?: number;
  } | null;
  battery?: {
    command: number[];
    report_type: "output" | "feature";
    response_length: number;
    shape: "flag" | "bytes";
  } | null;
};
const profiles = data.profiles as unknown as Record<string, RivalProfile>;
const dpiTables = data.dpi as Record<string, Record<string, number>>;
export const rivalProfiles = profiles;

export const steelMouseSpecFor = (d: {
  vendorId: number | null;
  productId: number | null;
}) => {
  if (d.vendorId !== 0x1038) return null;
  for (const [key, p] of Object.entries(profiles))
    if (p.models.some((m) => m.product_id === d.productId))
      return { key, ...p };
  return null;
};
/** rivalcfg writes to the mouse's vendor interface. */
export const steelMouseInterface = (d: BrowserHidDevice) =>
  !!steelMouseSpecFor(d) &&
  d.collections.some(
    (c) =>
      c.usagePage >= 0xff00 &&
      (c.outputReports?.some((r) => r.reportId === 0) ||
        c.featureReports?.some((r) => r.reportId === 0)),
  );

const le = (n: number, size: number) =>
  Array.from({ length: size }, (_, i) => (n >> (8 * i)) & 0xff);
const rangeList = ([a, b, step]: Range3) => {
  const out: number[] = [];
  for (let v = a; v <= b; v += step) out.push(v);
  return out;
};
/** handlers/range.py matches_value_in_range: clamp, then nearest step. */
export function matchRange([start, stop, step]: Range3, value: number) {
  if (value <= start) return start;
  if (value >= stop) return stop;
  const delta = (value - start) % step;
  if (!delta) return value;
  return delta < step / 2 ? value - delta : value - delta + step;
}
/** handlers/range.py process_range: input step → output step. */
export function processRange(s: RivalSetting, value: number) {
  const input = rangeList(s.input_range!);
  const output = rangeList(s.output_range!);
  if (input.length !== output.length)
    throw new Error("The profile's input and output ranges differ.");
  return output[input.indexOf(matchRange(s.input_range!, value))];
}
/** handlers/range_choice.py: nearest table entry, the lower one on a tie. */
export function processRangeChoice(s: RivalSetting, value: number) {
  const table =
    typeof s.output_choices === "string"
      ? dpiTables[s.output_choices]
      : s.output_choices;
  if (!table) throw new Error("Unknown sensor table.");
  let best = 0,
    delta = Infinity;
  for (const key of Object.keys(table)
    .map(Number)
    .sort((a, b) => a - b)) {
    const d = Math.abs(key - value);
    if (d < delta) {
      delta = d;
      best = key;
    }
  }
  return table[String(best)];
}

export type RivalValue =
  | { kind: "choice"; value: string }
  | { kind: "color"; rgb: [number, number, number] | null }
  | { kind: "number"; value: number }
  | { kind: "dpi"; presets: number[]; active: number }
  | { kind: "none" };

/** Value bytes for one setting, as rivalcfg's handler produces them. */
export function encodeValue(s: RivalSetting, v: RivalValue): number[] {
  switch (s.value_type) {
    case "choice": {
      if (v.kind !== "choice" || !(v.value in (s.choices ?? {})))
        throw new Error(
          `Choose one of: ${Object.keys(s.choices ?? {}).join(", ")}.`,
        );
      return [s.choices![v.value]].flat(); // helpers.merge_bytes
    }
    case "rgbcolor":
    case "reactive_rgbcolor": {
      if (v.kind !== "color") throw new Error("A colour is needed.");
      if (v.rgb === null) {
        if (s.value_type === "reactive_rgbcolor") return [0, 0, 0, 0, 0];
        throw new Error("A colour is needed.");
      }
      if (!v.rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255))
        throw new Error("Colour channels are 0 to 255.");
      return s.value_type === "reactive_rgbcolor"
        ? [1, 0, ...v.rgb]
        : [...v.rgb];
    }
    case "range":
      if (v.kind !== "number") throw new Error("A number is needed.");
      return le(processRange(s, v.value), s.range_length_byte ?? 1);
    case "range_choice":
      if (v.kind !== "number") throw new Error("A number is needed.");
      return le(processRangeChoice(s, v.value), s.range_length_byte ?? 1);
    case "multidpi_range":
    case "multidpi_range_choice": {
      if (v.kind !== "dpi") throw new Error("DPI presets are needed.");
      const max = s.max_preset_count ?? 1;
      if (!v.presets.length || v.presets.length > max)
        throw new Error(`Use 1 to ${max} DPI presets.`);
      if (
        !Number.isInteger(v.active) ||
        v.active < 1 ||
        v.active > v.presets.length
      )
        throw new Error("Choose an existing preset.");
      const codes = v.presets.flatMap((d) =>
        le(
          s.value_type === "multidpi_range"
            ? processRange(s, d)
            : processRangeChoice(s, d),
          s.dpi_length_byte ?? 1,
        ),
      );
      const count =
        s.count_mode === "flag"
          ? 0xff >> (8 - v.presets.length)
          : v.presets.length;
      return [count, (s.first_preset ?? 0) + v.active - 1, ...codes];
    }
    case "none":
      return [];
    default:
      throw new Error("This setting is not supported in BROKE.");
  }
}
/** The full packet bytes (without the report id) for a setting. */
export function rivalPacket(s: RivalSetting, v: RivalValue) {
  return [...s.command, ...encodeValue(s, v), ...(s.command_suffix ?? [])];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function session<T>(
  device: SteelMouseHid,
  run: (io: {
    write: (
      type: "output" | "feature",
      bytes: number[],
      length?: number,
    ) => Promise<void>;
    read: (ms?: number) => Promise<number[] | null>;
  }) => Promise<T>,
  delay = 50,
) {
  if (!steelMouseInterface(device))
    throw new Error("This SteelSeries mouse is not described in BROKE.");
  if (!(await released(device)))
    throw new Error(
      "The mouse connection is busy. Close SteelSeries GG and try again.",
    );
  const inbox: number[][] = [];
  const listen = (e: Event) => {
    const r = e as Event & { reportId: number; data: DataView };
    inbox.push(
      Array.from(
        new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength),
      ),
    );
  };
  const col = device.collections.find((c) => c.usagePage >= 0xff00)!;
  const size = (type: "output" | "feature") => {
    const report = (
      type === "output" ? col.outputReports : col.featureReports
    )?.find((r) => r.reportId === 0);
    const bits = report?.items.reduce(
      (n, i) => n + i.reportSize * i.reportCount,
      0,
    );
    return bits ? bits / 8 : 64;
  };
  await device.open();
  device.addEventListener("inputreport", listen);
  try {
    let first = true;
    return await run({
      write: async (type, bytes, length) => {
        if (!first) await wait(delay); // rivalcfg's command delay
        first = false;
        const packet = new Uint8Array(
          Math.max(length ?? size(type), bytes.length),
        );
        packet.set(bytes);
        if (type === "feature") {
          if (!device.sendFeatureReport)
            throw new Error("Feature reports unavailable.");
          await device.sendFeatureReport(0, packet);
        } else await device.sendReport(0, packet);
      },
      read: async (ms = 200) => {
        const start = Date.now();
        while (!inbox.length && Date.now() - start < ms) await wait(5);
        return inbox.shift() ?? null;
      },
    });
  } finally {
    device.removeEventListener("inputreport", listen);
    await device.close().catch(() => {});
  }
}

/** Send one setting and the save command. Nothing comes back to confirm. */
export async function sendSteelMouse(
  device: SteelMouseHid,
  name: string,
  value: RivalValue,
  delay = 50,
) {
  const spec = steelMouseSpecFor(device);
  const s = spec?.settings[name];
  if (!spec || !s)
    throw new Error("This setting is not described for the mouse.");
  const bytes = rivalPacket(s, value);
  await session(
    device,
    async (io) => {
      await io.write(s.report_type, bytes, s.packet_length);
      if (s.readback_length) await io.read();
      if (spec.save_command) {
        await io.write(
          spec.save_command.report_type,
          spec.save_command.command,
          spec.save_command.packet_length,
        );
        if (spec.save_command.readback_length) await io.read();
      }
    },
    delay,
  );
  return bytes;
}

/** Battery where the profile describes it (two shapes in rivalcfg). */
export async function readSteelBattery(device: SteelMouseHid, delay = 50) {
  const spec = steelMouseSpecFor(device);
  if (!spec?.battery) return null;
  const b = spec.battery;
  return session(
    device,
    async (io) => {
      await io.write(b.report_type, b.command);
      const r = await io.read(500);
      if (!r) return null; // asleep or switched off
      const result =
        b.shape === "flag"
          ? { percent: ((r[1] & 0x7f) - 1) * 5, charging: !!(r[1] & 0x80) }
          : { percent: r[0], charging: !!r[2] };
      // mouse.py: out-of-range levels mean "no reading".
      return result.percent < 0 || result.percent > 100 ? null : result;
    },
    delay,
  );
}
