import { expect, it } from "vitest";
import {
  isArctisNova5,
  parseNovaSidetone,
  parseNovaStatus,
  readNova,
  type HeadsetHid,
} from "@/services/hardware/arctis";
const view = (bytes: number[], length = 64) => {
  const b = new Uint8Array(length);
  b.set(bytes);
  return new DataView(b.buffer);
};
it("recognises only the Nova 5 / 5X base stations", () => {
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x2232 })).toBe(true);
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x2253 })).toBe(true);
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x12ad })).toBe(false);
  expect(isArctisNova5({ vendorId: 0x373e, productId: 0x2232 })).toBe(false);
});
it("parses the status reply captured from a physical Nova 5", () => {
  // b0 03 02 25 03 00 00: 37 %, not charging, ChatMix at 0/0.
  expect(parseNovaStatus(view([0xb0, 0x03, 0x02, 0x25, 0x03, 0, 0]))).toEqual({
    battery: 37,
    charging: false,
    game: 0,
    chat: 0,
  });
  expect(parseNovaStatus(view([0xb0, 3, 2, 80, 1, 100, 40])).charging).toBe(
    true,
  );
});
it("reports a headset that is off instead of inventing a level", () => {
  expect(() => parseNovaStatus(view([0xb0, 0x02, 0, 0, 0]))).toThrow(
    "off or out of range",
  );
  expect(() => parseNovaStatus(view([0xb0, 3, 2, 120, 0]))).toThrow(
    "out of range",
  );
  expect(() => parseNovaStatus(view([0x20, 3, 2, 50, 0]))).toThrow(
    "unexpected",
  );
});
it("reads sidetone from byte 62 and rejects unknown steps", () => {
  const reply = new Array(64).fill(0);
  reply[0] = 0x20;
  expect(parseNovaSidetone(view(reply))).toBe(0);
  reply[62] = 7;
  expect(parseNovaSidetone(view(reply))).toBe(7);
  reply[62] = 11;
  expect(() => parseNovaSidetone(view(reply))).toThrow("unknown sidetone");
});
class Base extends EventTarget {
  vendorId = 0x1038;
  productId = 0x2232;
  productName = "SteelSeries Arctis Nova 5";
  opened = false;
  sent: number[][] = [];
  collections = [
    {
      usagePage: 0xffc0,
      usage: 1,
      outputReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ];
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    this.sent.push([...data]);
    const reply = new Array(64).fill(0);
    if (data[0] === 0xb0) reply.splice(0, 7, 0xb0, 3, 2, 37, 3, 20, 60);
    else {
      reply[0] = 0x20;
      reply[62] = 4;
    }
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: view(reply),
        }),
      ),
    );
  }
}
it("asks for status then sidetone, only read commands, and closes", async () => {
  const base = new Base();
  const status = await readNova(
    base as unknown as HeadsetHid,
    new AbortController().signal,
  );
  expect(status).toEqual({
    battery: 37,
    charging: false,
    game: 20,
    chat: 60,
    sidetone: 4,
  });
  expect(base.sent.map((p) => p[0])).toEqual([0xb0, 0x20]);
  expect(base.sent.every((p) => p.length === 64)).toBe(true);
  expect(base.opened).toBe(false);
});
