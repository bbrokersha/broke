import { expect, it } from "vitest";
import {
  encodeValue,
  matchRange,
  readSteelBattery,
  rivalPacket,
  rivalProfiles,
  sendSteelMouse,
  steelMouseSpecFor,
  type RivalSetting,
  type RivalValue,
  type SteelMouseHid,
} from "@/services/hardware/steelseriesMice";

/** The value rivalcfg would use by default, in BROKE's terms. */
function defaultValue(s: RivalSetting): RivalValue | null {
  switch (s.value_type) {
    case "choice":
      return { kind: "choice", value: String(s.default) };
    case "rgbcolor":
      return { kind: "color", rgb: [255, 0, 0] };
    case "reactive_rgbcolor":
      return { kind: "color", rgb: null };
    case "range":
    case "range_choice":
      return { kind: "number", value: Number(s.default) };
    case "multidpi_range":
    case "multidpi_range_choice": {
      const presets = String(s.default)
        .split(",")
        .map((v) => Number(v.trim()));
      return { kind: "dpi", presets, active: 1 };
    }
    case "none":
      return { kind: "none" };
  }
  return null;
}

it("covers 30 rivalcfg profiles and 71 product ids", () => {
  const profiles = Object.values(rivalProfiles);
  expect(profiles).toHaveLength(30);
  expect(profiles.flatMap((p) => p.models)).toHaveLength(71);
});
it("every supported setting of every profile encodes its rivalcfg default", () => {
  let checked = 0;
  for (const [key, p] of Object.entries(rivalProfiles))
    for (const [name, s] of Object.entries(p.settings)) {
      const v = defaultValue(s);
      expect(v, `${key}.${name}`).not.toBeNull();
      const bytes = rivalPacket(s, v!);
      expect(bytes.slice(0, s.command.length), `${key}.${name}`).toEqual(
        s.command,
      );
      expect(
        bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255),
      ).toBe(true);
      checked++;
    }
  expect(checked).toBeGreaterThan(100);
});
it("rounds ranges like rivalcfg: clamp, then the nearest step", () => {
  expect(matchRange([100, 1000, 100], 40)).toBe(100);
  expect(matchRange([100, 1000, 100], 142)).toBe(100);
  expect(matchRange([100, 1000, 100], 150)).toBe(200);
  expect(matchRange([100, 1000, 100], 5000)).toBe(1000);
});
it("produces rivalcfg's bytes for characteristic settings", () => {
  const rival3 = rivalProfiles.rival3.settings;
  // Default "800, 1600": 0B 00, two presets, first selected (first_preset 1).
  expect(
    rivalPacket(rival3.sensitivity, {
      kind: "dpi",
      presets: [800, 1600],
      active: 1,
    }),
  ).toEqual([0x0b, 0x00, 2, 1, 0x12, 0x24]);
  // Nearest table entry, as range_choice does: 850 → 800's code (tie goes low).
  expect(
    rivalPacket(rival3.sensitivity, { kind: "dpi", presets: [850], active: 1 }),
  ).toEqual([0x0b, 0x00, 1, 1, 0x12]);
  expect(
    rivalPacket(rival3.logo_color, { kind: "color", rgb: [1, 2, 3] }),
  ).toEqual([0x05, 0x00, 0x04, 1, 2, 3, 0x64]);
  // Wireless variant: first byte | 0x40 (rivalcfg _patch_command).
  const wired = rivalProfiles.aerox3_wireless_wired.settings.polling_rate;
  const air = rivalProfiles.aerox3_wireless_wireless.settings.polling_rate;
  expect(air.command[0]).toBe(wired.command[0] | 0x40);
  expect(air.readback_length).toBe(64);
  // Reactive colour off → five zero bytes; on → 01 00 R G B.
  const reactive = rivalProfiles.aerox3.settings.reactive_color;
  expect(encodeValue(reactive, { kind: "color", rgb: null })).toEqual([
    0, 0, 0, 0, 0,
  ]);
  expect(encodeValue(reactive, { kind: "color", rgb: [9, 8, 7] })).toEqual([
    1, 0, 9, 8, 7,
  ]);
});
it("refuses values a profile does not allow", () => {
  const rival3 = rivalProfiles.rival3.settings;
  expect(() =>
    encodeValue(rival3.polling_rate, { kind: "choice", value: "8000" }),
  ).toThrow();
  expect(() =>
    encodeValue(rival3.sensitivity, {
      kind: "dpi",
      presets: [400, 800, 1200, 1600, 2000, 2400],
      active: 1,
    }),
  ).toThrow();
  expect(() =>
    encodeValue(rival3.logo_color, { kind: "color", rgb: [300, 0, 0] }),
  ).toThrow();
});

/** A SteelSeries mouse that records what it gets and answers battery reads. */
class Mouse extends EventTarget {
  vendorId = 0x1038;
  opened = false;
  sent: { at: number; id: number; data: number[] }[] = [];
  collections = [
    {
      usagePage: 0xffc0,
      usage: 1,
      outputReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ];
  constructor(
    public productId: number,
    private battery: number[] | null = null,
  ) {
    super();
  }
  productName = "SteelSeries";
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, data: Uint8Array) {
    this.sent.push({ at: performance.now(), id, data: [...data] });
    const spec = steelMouseSpecFor(this);
    const isBattery = spec?.battery && data[0] === spec.battery.command[0];
    const reply = isBattery ? this.battery : data[0] & 0x40 ? [data[0]] : null;
    if (!reply) return;
    const bytes = new Uint8Array(64);
    bytes.set(reply);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: new DataView(bytes.buffer),
        }),
      ),
    );
  }
}
const hid = (m: Mouse) => m as unknown as SteelMouseHid;

it("sends a setting then the save command, padded, with rivalcfg's spacing", async () => {
  const m = new Mouse(0x1366); // Kinzu v2: known to hang on fast commands
  await sendSteelMouse(
    hid(m),
    "polling_rate",
    { kind: "choice", value: "500" },
    30,
  );
  expect(m.sent).toHaveLength(2);
  expect(m.sent.every((p) => p.id === 0 && p.data.length === 64)).toBe(true);
  expect(m.sent[1].data.slice(0, 2)).toEqual(
    rivalProfiles.kinzuv2.save_command!.command,
  );
  expect(m.sent[1].at - m.sent[0].at).toBeGreaterThanOrEqual(29);
  expect(m.opened).toBe(false);
});
it("wireless: patched command, read back consumed, patched save", async () => {
  const m = new Mouse(0x1838); // Aerox 3 Wireless over 2.4 GHz
  await sendSteelMouse(
    hid(m),
    "polling_rate",
    { kind: "choice", value: "1000" },
    0,
  );
  expect(m.sent.map((p) => p.data[0])).toEqual([0x2b | 0x40, 0x11 | 0x40]);
});
it("reads battery in both rivalcfg shapes and rejects impossible levels", async () => {
  // Aerox/Prime Wireless: byte 1, bit 7 charging, level (v − 1) × 5.
  expect(
    await readSteelBattery(hid(new Mouse(0x1838, [0, 0x80 | 13])), 0),
  ).toEqual({
    percent: 60,
    charging: true,
  });
  // Rival 3 Wireless / 650: byte 0 percent, byte 2 charging.
  expect(await readSteelBattery(hid(new Mouse(0x1830, [77, 0, 0])), 0)).toEqual(
    {
      percent: 77,
      charging: false,
    },
  );
  expect(
    await readSteelBattery(hid(new Mouse(0x1830, [130, 0, 0])), 0),
  ).toBeNull();
  expect(await readSteelBattery(hid(new Mouse(0x1830, null)), 0)).toBeNull(); // asleep
  expect(await readSteelBattery(hid(new Mouse(0x1824)), 0)).toBeNull(); // wired Rival 3: none
});
it("inline tables and multi-byte choices (Rival 650 lift-off, Aerox lighting)", () => {
  const lift = rivalProfiles.rival650.settings.lift_off_distance;
  // 0x5F5B for level 6, two bytes little-endian.
  expect(rivalPacket(lift, { kind: "number", value: 6 })).toEqual([
    0x20, 0x01, 0x5b, 0x5f,
  ]);
  const lighting = rivalProfiles.aerox3.settings.default_lighting;
  expect(encodeValue(lighting, { kind: "choice", value: "rainbow" })).toEqual([
    1, 0,
  ]);
});
