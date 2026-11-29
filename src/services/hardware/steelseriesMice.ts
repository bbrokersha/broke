import type { BrowserHidDevice } from "../browser";

/**
 * SteelSeries mice described by rivalcfg (github.com/flozz/rivalcfg,
 * master 189ff05, read 2026-11-30: rivalcfg/devices/rival3.py,
 * aerox3.py, devices/dpi/truemove_core.py, handlers/choice.py,
 * rgbcolor.py, multidpi_range_choice.py). Bytes taken as data.
 *
 * Every setting is an output report 0 carrying [command…, value…,
 * suffix…], followed by the model's save command. rivalcfg never reads
 * these settings back, and neither can BROKE: they are sent and marked
 * unconfirmed. Not checked on a physical SteelSeries mouse by BROKE.
 */
export interface SteelMouseHid extends BrowserHidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
}
/** TrueMove Core sensor: DPI → device code (truemove_core.py). */
const truemoveCore: Record<number, number> = {
  200: 0x04,
  300: 0x06,
  400: 0x08,
  500: 0x0b,
  600: 0x0d,
  700: 0x0f,
  800: 0x12,
  900: 0x14,
  1000: 0x16,
  1100: 0x19,
  1200: 0x1b,
  1300: 0x1d,
  1400: 0x20,
  1500: 0x22,
  1600: 0x24,
  1700: 0x27,
  1800: 0x29,
  1900: 0x2b,
  2000: 0x2e,
  2100: 0x30,
  2200: 0x32,
  2300: 0x34,
  2400: 0x37,
  2500: 0x39,
  2600: 0x3b,
  2700: 0x3e,
  2800: 0x40,
  2900: 0x42,
  3000: 0x45,
  3100: 0x47,
  3200: 0x49,
  3300: 0x4c,
  3400: 0x4e,
  3500: 0x50,
  3600: 0x53,
  3700: 0x55,
  3800: 0x57,
  3900: 0x5a,
  4000: 0x5c,
  4100: 0x5e,
  4200: 0x61,
  4300: 0x63,
  4400: 0x65,
  4500: 0x68,
  4600: 0x6a,
  4700: 0x6c,
  4800: 0x6f,
  4900: 0x71,
  5000: 0x73,
  5100: 0x76,
  5200: 0x78,
  5300: 0x7a,
  5400: 0x7d,
  5500: 0x7f,
  5600: 0x81,
  5700: 0x84,
  5800: 0x86,
  5900: 0x88,
  6000: 0x8b,
  6100: 0x8d,
  6200: 0x8f,
  6300: 0x92,
  6400: 0x94,
  6500: 0x96,
  6600: 0x99,
  6700: 0x9b,
  6800: 0x9d,
  6900: 0xa0,
  7000: 0xa2,
  7100: 0xa4,
  7200: 0xa7,
  7300: 0xa9,
  7400: 0xab,
  7500: 0xad,
  7600: 0xb0,
  7700: 0xb2,
  7800: 0xb4,
  7900: 0xb7,
  8000: 0xb9,
  8100: 0xbc,
  8200: 0xbe,
  8300: 0xc0,
  8400: 0xc3,
  8500: 0xc5,
};
export type SteelMouseSpec = {
  key: string;
  name: string;
  productIds: number[];
  dpi: { command: number[]; table: Record<number, number>; maxPresets: number };
  polling: { command: number[]; choices: Record<number, number> };
  zones: { name: string; command: number[]; suffix?: number[] }[];
  save: number[];
};
const rates = { 125: 0x04, 250: 0x03, 500: 0x02, 1000: 0x01 };
export const steelMice: SteelMouseSpec[] = [
  {
    key: "rival3",
    name: "SteelSeries Rival 3",
    productIds: [0x1824, 0x184c],
    dpi: { command: [0x0b, 0x00], table: truemoveCore, maxPresets: 5 },
    polling: { command: [0x04, 0x00], choices: rates },
    zones: [
      { name: "Strip top", command: [0x05, 0x00, 0x01], suffix: [0x64] },
      { name: "Strip middle", command: [0x05, 0x00, 0x02], suffix: [0x64] },
      { name: "Strip bottom", command: [0x05, 0x00, 0x03], suffix: [0x64] },
      { name: "Logo", command: [0x05, 0x00, 0x04], suffix: [0x64] },
    ],
    save: [0x09, 0x00],
  },
  {
    key: "aerox3",
    name: "SteelSeries Aerox 3",
    productIds: [0x1836],
    dpi: { command: [0x2d], table: truemoveCore, maxPresets: 5 },
    polling: { command: [0x2b], choices: rates },
    zones: [
      { name: "Top", command: [0x21, 0x01] },
      { name: "Middle", command: [0x21, 0x02, 0, 0, 0] },
      { name: "Bottom", command: [0x21, 0x04, 0, 0, 0, 0, 0, 0] },
    ],
    save: [0x11, 0x00],
  },
];
export const steelMouseSpecFor = (d: {
  vendorId: number | null;
  productId: number | null;
}) =>
  d.vendorId === 0x1038
    ? (steelMice.find((s) => s.productIds.includes(d.productId ?? -1)) ?? null)
    : null;
/** rivalcfg writes on the vendor interface: an output report 0 there. */
export const steelMouseInterface = (d: BrowserHidDevice) =>
  !!steelMouseSpecFor(d) &&
  d.collections.some(
    (c) =>
      c.usagePage >= 0xff00 && c.outputReports?.some((r) => r.reportId === 0),
  );

export type SteelMouseSetting =
  | { kind: "dpi"; presets: number[]; active: number }
  | { kind: "polling"; hz: number }
  | { kind: "color"; zone: number; rgb: [number, number, number] };

/** The bytes for a setting, exactly as rivalcfg composes them. */
export function steelMouseCommand(spec: SteelMouseSpec, s: SteelMouseSetting) {
  if (s.kind === "dpi") {
    if (!s.presets.length || s.presets.length > spec.dpi.maxPresets)
      throw new Error(`Use 1 to ${spec.dpi.maxPresets} DPI presets.`);
    if (!s.presets.every((d) => d in spec.dpi.table))
      throw new Error(
        "DPI must be one of the sensor's steps (200–8500, by 100).",
      );
    if (s.active < 1 || s.active > s.presets.length)
      throw new Error("Choose an existing preset.");
    // [count, selected (first preset is 1), codes…] (multidpi_range_choice)
    return [
      ...spec.dpi.command,
      s.presets.length,
      s.active,
      ...s.presets.map((d) => spec.dpi.table[d]),
    ];
  }
  if (s.kind === "polling") {
    const code = spec.polling.choices[s.hz];
    if (code === undefined) throw new Error("Unsupported polling rate.");
    return [...spec.polling.command, code];
  }
  const zone = spec.zones[s.zone];
  if (!zone) throw new Error("No such light zone.");
  if (!s.rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255))
    throw new Error("Colour channels are 0 to 255.");
  return [...zone.command, ...s.rgb, ...(zone.suffix ?? [])];
}

/** Send one setting and the save command, once each. */
export async function sendSteelMouse(
  device: SteelMouseHid,
  s: SteelMouseSetting,
) {
  const spec = steelMouseSpecFor(device);
  if (!spec || !steelMouseInterface(device))
    throw new Error("This SteelSeries mouse is not described in BROKE.");
  const command = steelMouseCommand(spec, s);
  const col = device.collections.find(
    (c) =>
      c.usagePage >= 0xff00 && c.outputReports?.some((r) => r.reportId === 0),
  )!;
  const report = col.outputReports!.find((r) => r.reportId === 0)!;
  const size =
    report.items.reduce((n, i) => n + i.reportSize * i.reportCount, 0) / 8 ||
    64;
  if (device.opened)
    throw new Error(
      "The mouse connection is busy. Close SteelSeries GG and try again.",
    );
  await device.open();
  try {
    for (const bytes of [command, spec.save]) {
      const packet = new Uint8Array(size);
      packet.set(bytes);
      await device.sendReport(0, packet);
    }
  } finally {
    await device.close().catch(() => {});
  }
  return command;
}
