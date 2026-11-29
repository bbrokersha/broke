import { expect, it } from "vitest";
import {
  sendSteelMouse,
  steelMice,
  steelMouseCommand,
  steelMouseSpecFor,
  type SteelMouseHid,
} from "@/services/hardware/steelseriesMice";

const rival3 = steelMice.find((s) => s.key === "rival3")!;
const aerox3 = steelMice.find((s) => s.key === "aerox3")!;
it("composes rivalcfg's bytes: DPI presets via the TrueMove Core table", () => {
  // rivalcfg default "800, 1600" on a Rival 3: 0B 00, count 2, preset 1, 0x12 0x24.
  expect(
    steelMouseCommand(rival3, { kind: "dpi", presets: [800, 1600], active: 1 }),
  ).toEqual([0x0b, 0x00, 2, 1, 0x12, 0x24]);
  expect(
    steelMouseCommand(aerox3, {
      kind: "dpi",
      presets: [400, 3200, 8500],
      active: 2,
    }),
  ).toEqual([0x2d, 3, 2, 0x08, 0x49, 0xc5]);
});
it("composes polling and zone colours, with the Rival 3 strip suffix", () => {
  expect(steelMouseCommand(rival3, { kind: "polling", hz: 500 })).toEqual([
    0x04, 0x00, 0x02,
  ]);
  expect(steelMouseCommand(aerox3, { kind: "polling", hz: 125 })).toEqual([
    0x2b, 0x04,
  ]);
  expect(
    steelMouseCommand(rival3, { kind: "color", zone: 3, rgb: [10, 20, 30] }),
  ).toEqual([0x05, 0x00, 0x04, 10, 20, 30, 0x64]);
  expect(
    steelMouseCommand(aerox3, { kind: "color", zone: 1, rgb: [1, 2, 3] }),
  ).toEqual([0x21, 0x02, 0, 0, 0, 1, 2, 3]);
});
it("refuses DPI off the sensor's steps, too many presets and bad colours", () => {
  expect(() =>
    steelMouseCommand(rival3, { kind: "dpi", presets: [850], active: 1 }),
  ).toThrow();
  expect(() =>
    steelMouseCommand(rival3, {
      kind: "dpi",
      presets: [400, 800, 1200, 1600, 2000, 2400],
      active: 1,
    }),
  ).toThrow();
  expect(() =>
    steelMouseCommand(rival3, { kind: "polling", hz: 2000 }),
  ).toThrow();
  expect(() =>
    steelMouseCommand(rival3, { kind: "color", zone: 9, rgb: [0, 0, 0] }),
  ).toThrow();
});
it("sends the setting and then the model's save command, padded, once each", async () => {
  const sent: { id: number; data: number[] }[] = [];
  const mouse = {
    vendorId: 0x1038,
    productId: 0x1824,
    productName: "SteelSeries Rival 3",
    opened: false,
    collections: [
      {
        usagePage: 0xffc0,
        usage: 1,
        outputReports: [
          { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
        ],
      },
    ],
    async open() {
      this.opened = true;
    },
    async close() {
      this.opened = false;
    },
    async sendReport(id: number, data: Uint8Array) {
      sent.push({ id, data: [...data] });
    },
  };
  expect(steelMouseSpecFor(mouse)?.key).toBe("rival3");
  await sendSteelMouse(mouse as unknown as SteelMouseHid, {
    kind: "polling",
    hz: 1000,
  });
  expect(sent.map((p) => [p.id, ...p.data.slice(0, 3)])).toEqual([
    [0, 0x04, 0x00, 0x01],
    [0, 0x09, 0x00, 0x00],
  ]);
  expect(sent.every((p) => p.data.length === 64)).toBe(true);
  expect(mouse.opened).toBe(false);
});
