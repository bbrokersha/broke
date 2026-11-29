import { expect, it } from "vitest";
import {
  headsetSpecFor,
  readHeadset,
  sendHeadset,
  type HeadsetHid,
} from "@/services/hardware/headsets";

type Reply = { id: number; data: number[] };
/** A headset that answers each request with the bytes HeadsetControl reads. */
class Headset extends EventTarget {
  opened = false;
  sent: { id: number; data: number[] }[] = [];
  constructor(
    public vendorId: number,
    public productId: number,
    public collections: unknown[],
    private answer: (id: number, data: number[]) => Reply | null,
    public productName = "Headset",
  ) {
    super();
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, data: Uint8Array) {
    this.sent.push({ id, data: [...data] });
    const reply = this.answer(id, [...data]);
    if (!reply) return;
    const bytes = new Uint8Array(32);
    bytes.set(reply.data);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: reply.id,
          data: new DataView(bytes.buffer),
        }),
      ),
    );
  }
}
const hid = (h: Headset) => h as unknown as HeadsetHid;
const legacy = (pid: number, answer: Headset["answer" & keyof Headset] | any) =>
  new Headset(
    0x1038,
    pid,
    [
      {
        usagePage: 0xff43,
        usage: 0x0202,
        outputReports: [
          { reportId: 6, items: [{ reportSize: 8, reportCount: 30 }] },
        ],
      },
    ],
    answer,
  );

it("knows each described model by its ids, and only those", () => {
  expect(headsetSpecFor({ vendorId: 0x1038, productId: 0x12ad })?.key).toBe(
    "arctis7",
  );
  expect(headsetSpecFor({ vendorId: 0x1038, productId: 0x12d5 })?.key).toBe(
    "arctis1",
  );
  expect(headsetSpecFor({ vendorId: 0x1038, productId: 0x227e })?.key).toBe(
    "nova7",
  );
  expect(headsetSpecFor({ vendorId: 0x03f0, productId: 0x098d })?.key).toBe(
    "cloudAlphaWireless",
  );
  expect(headsetSpecFor({ vendorId: 0x1038, productId: 0x2232 })).toBeNull(); // Nova 5: own driver
});
it("Arctis 7: battery and ChatMix from report 6, settings sent with the save command", async () => {
  const h = legacy(0x12ad, (id: number, d: number[]) =>
    d[0] === 0x18
      ? { id: 6, data: [0x18, 77] }
      : d[0] === 0x24
        ? { id: 6, data: [0x24, 0, 223] }
        : null,
  );
  const s = await readHeadset(hid(h));
  expect(s.battery).toEqual({ percent: 77, charging: false });
  expect(s.chatmix).toEqual({ game: 100, chat: 50 });
  h.sent = [];
  await sendHeadset(hid(h), { kind: "sidetone", step: 9 });
  expect(h.sent.map((p) => [p.id, ...p.data.slice(0, 4)])).toEqual([
    [6, 0x35, 0x01, 0x00, 9],
    [6, 0x09, 0, 0, 0],
  ]);
  expect(h.sent.every((p) => p.data.length === 30)).toBe(true);
  h.sent = [];
  await sendHeadset(hid(h), { kind: "lights", on: false });
  expect(h.sent[0].data.slice(0, 3)).toEqual([0x55, 0x01, 0x00]);
});
it("Arctis 1: reports a headset that is off instead of a level", async () => {
  const h = legacy(0x12b3, () => ({ id: 6, data: [0x12, 0x01, 0] }));
  expect((await readHeadset(hid(h))).battery).toBe("offline");
  h.sent = [];
  await sendHeadset(hid(h), { kind: "inactive", minutes: 30 });
  expect(h.sent[0].data.slice(0, 2)).toEqual([0x53, 30]);
});
it("Nova 7: percentage or 0–4 scale by model, charging, ChatMix; save only on Gen 2", async () => {
  const nova = (pid: number, level: number) =>
    new Headset(
      0x1038,
      pid,
      [
        {
          usagePage: 0xffc0,
          usage: 1,
          outputReports: [
            { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
          ],
        },
      ],
      (_id: number, d: number[]) =>
        d[0] === 0xb0 ? { id: 0, data: [0xb0, 0, level, 0x01, 70, 30] } : null,
    );
  const gen2 = nova(0x227e, 80);
  expect(await readHeadset(hid(gen2))).toEqual({
    battery: { percent: 80, charging: true },
    chatmix: { game: 70, chat: 30 },
  });
  expect((await readHeadset(hid(nova(0x2202, 3)))).battery).toEqual({
    percent: 75,
    charging: true,
  });
  gen2.sent = [];
  await sendHeadset(hid(gen2), { kind: "sidetone", step: 2 });
  expect(gen2.sent.map((p) => p.data.slice(0, 2))).toEqual([
    [0x39, 2],
    [0x09, 0],
  ]);
  const old = nova(0x2202, 3);
  await sendHeadset(hid(old), { kind: "sidetone", step: 2 });
  expect(old.sent).toHaveLength(1);
});
it("HyperX Cloud Alpha Wireless: report 0x21 commands, sidetone in two steps", async () => {
  const h = new Headset(
    0x03f0,
    0x098d,
    [
      {
        usagePage: 0xff00,
        usage: 1,
        outputReports: [
          { reportId: 0x21, items: [{ reportSize: 8, reportCount: 30 }] },
        ],
      },
    ],
    (_id: number, d: number[]) =>
      d[1] === 0x0b ? { id: 0x21, data: [0xbb, 0x0b, 55] } : null,
  );
  expect((await readHeadset(hid(h))).battery).toEqual({
    percent: 55,
    charging: false,
  });
  h.sent = [];
  await sendHeadset(hid(h), { kind: "sidetone", step: 90 });
  expect(h.sent.map((p) => [p.id, ...p.data.slice(0, 3)])).toEqual([
    [0x21, 0xbb, 0x10, 0x01],
    [0x21, 0xbb, 0x11, 90],
  ]);
  await sendHeadset(hid(h), { kind: "voicePrompts", on: false });
  expect(h.sent.at(-1)!.data.slice(0, 3)).toEqual([0xbb, 0x13, 0x00]);
});
it("rejects out-of-range values and settings a model lacks without sending", async () => {
  const h = legacy(0x12b3, () => null);
  await expect(
    sendHeadset(hid(h), { kind: "sidetone", step: 99 }),
  ).rejects.toThrow();
  await expect(
    sendHeadset(hid(h), { kind: "lights", on: true }),
  ).rejects.toThrow("No lights");
  await expect(
    sendHeadset(hid(h), { kind: "inactive", minutes: 7 }),
  ).rejects.toThrow();
  expect(h.sent).toHaveLength(0);
});
