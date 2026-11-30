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
  expect(await readHeadset(hid(gen2))).toMatchObject({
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

it("HyperX Cloud II Wireless: battery in two requests, auto-off read back", async () => {
  let minutes = 20;
  const h = new Headset(
    0x03f0,
    0x0696,
    [
      {
        usagePage: 0xff90,
        usage: 0x0303,
        outputReports: [
          { reportId: 6, items: [{ reportSize: 8, reportCount: 51 }] },
        ],
      },
    ],
    (_id: number, d: number[]) => {
      const cmd = d[2];
      if (cmd === 0x22) minutes = d[3];
      const reply = [0xff, 0xbb, cmd, 0, 0, 0, 0, 0];
      if (cmd === 0x02) reply[6] = 73; // level at hidapi index 7
      if (cmd === 0x03) reply[3] = 1; // charging at index 4
      if (cmd === 0x07 || cmd === 0x22) reply[3] = minutes;
      return { id: 6, data: reply };
    },
  );
  expect(await readHeadset(hid(h))).toEqual({
    battery: { percent: 73, charging: true },
    chatmix: null,
    inactive: 20,
  });
  h.sent = [];
  await sendHeadset(hid(h), { kind: "inactive", minutes: 30 });
  expect(h.sent[0].data.slice(0, 5)).toEqual([0xff, 0xbb, 0x22, 30, 0]);
  expect(minutes).toBe(30);
});
it("HyperX Cloud II Wireless: an auto-off the headset did not take is reported", async () => {
  const h = new Headset(
    0x03f0,
    0x0696,
    [
      {
        usagePage: 0xff90,
        usage: 0x0303,
        outputReports: [
          { reportId: 6, items: [{ reportSize: 8, reportCount: 51 }] },
        ],
      },
    ],
    (_id: number, d: number[]) => ({ id: 6, data: [0xff, 0xbb, d[2], 10] }),
  );
  await expect(
    sendHeadset(hid(h), { kind: "inactive", minutes: 30 }),
  ).rejects.toThrow("did not confirm");
});
it("HyperX Cloud III: sidetone on/off as feature report 0x20", async () => {
  const feature: { id: number; data: number[] }[] = [];
  const h = new Headset(
    0x03f0,
    0x089d,
    [
      {
        usagePage: 0xff00,
        usage: 1,
        featureReports: [
          { reportId: 0x20, items: [{ reportSize: 8, reportCount: 61 }] },
        ],
      },
    ],
    () => null,
  );
  (h as any).sendFeatureReport = async (id: number, data: Uint8Array) =>
    void feature.push({ id, data: [...data] });
  await sendHeadset(hid(h), { kind: "sidetone", step: 1 });
  expect(feature).toHaveLength(1);
  expect([feature[0].id, ...feature[0].data.slice(0, 2)]).toEqual([
    0x20, 0x86, 1,
  ]);
  expect(feature[0].data).toHaveLength(61);
  expect(h.sent).toHaveLength(0);
});
it("Corsair Void: offline, microphone flag stripped from the level, lights", async () => {
  const corsair = (status: number, level: number) =>
    new Headset(
      0x1b1c,
      0x0a14,
      [
        {
          usagePage: 0xffc5,
          usage: 1,
          outputReports: [
            { reportId: 0xc8, items: [{ reportSize: 8, reportCount: 63 }] },
            { reportId: 0xc9, items: [{ reportSize: 8, reportCount: 63 }] },
          ],
        },
      ],
      (id: number) =>
        id === 0xc9 ? { id: 0x64, data: [0, level, 0, status] } : null,
    );
  expect((await readHeadset(hid(corsair(0, 50)))).battery).toBe("offline");
  expect((await readHeadset(hid(corsair(4, 0x80 | 66)))).battery).toEqual({
    percent: 66,
    charging: true,
  });
  const h = corsair(1, 40);
  await sendHeadset(hid(h), { kind: "lights", on: false });
  expect([h.sent[0].id, ...h.sent[0].data.slice(0, 2)]).toEqual([
    0xc8, 0x01, 0x00,
  ]);
});

const novaLike = (pid: number, reply: number[] | null, reportId = 0) =>
  new Headset(
    0x1038,
    pid,
    [
      {
        usagePage: 0xffc0,
        usage: 1,
        outputReports: [
          { reportId, items: [{ reportSize: 8, reportCount: 64 }] },
        ],
      },
    ],
    (id: number, d: number[]) =>
      reply && d[0] === 0xb0 ? { id, data: reply } : null,
  );
it("Arctis 7+: 0–4 level, offline flag, ChatMix; EQ presets match the source's raw bytes", async () => {
  const h = novaLike(0x220e, [0xb0, 0x03, 3, 0x01, 80, 20]);
  expect(await readHeadset(hid(h))).toEqual({
    battery: { percent: 75, charging: true },
    chatmix: { game: 80, chat: 20 },
    inactive: null,
  });
  expect(
    (await readHeadset(hid(novaLike(0x220e, [0xb0, 0x01, 4, 0])))).battery,
  ).toBe("offline");
  // Raw bytes from steelseries_arctis_7_plus.hpp setEqualizerPreset.
  const raw = [
    [0x18, 0x18, 0x18, 0x18, 0x18, 0x18, 0x18, 0x18, 0x18, 0x18],
    [0x1f, 0x20, 0x1a, 0x15, 0x15, 0x16, 0x16, 0x16, 0x16, 0x23],
    [0x1e, 0x1b, 0x15, 0x10, 0x10, 0x13, 0x1b, 0x1e, 0x20, 0x1f],
    [0x0e, 0x16, 0x11, 0x13, 0x20, 0x24, 0x1f, 0x11, 0x18, 0x11],
  ];
  for (const [i, bytes] of raw.entries()) {
    h.sent = [];
    await sendHeadset(hid(h), { kind: "eqPreset", index: i });
    expect(h.sent.map((p) => p.data.slice(0, 13))).toEqual([
      [0x33, ...bytes, 0, 0],
      [0x09, ...Array(12).fill(0)],
    ]);
  }
  h.sent = [];
  await sendHeadset(hid(h), {
    kind: "equalizer",
    db: [12, -12, 0.5, 0, 0, 0, 0, 0, 0, 0],
  });
  expect(h.sent[0].data.slice(0, 4)).toEqual([0x33, 0x30, 0x00, 0x19]);
  await expect(
    sendHeadset(hid(h), { kind: "equalizer", db: Array(10).fill(0.3) }),
  ).rejects.toThrow("0.5 dB");
  await expect(
    sendHeadset(hid(h), { kind: "equalizer", db: [0] }),
  ).rejects.toThrow("10 bands");
});
it("Arctis Nova 3: feature report 6 for every setting; presets match the source; custom curve unsaved", async () => {
  const feature: { id: number; data: number[] }[] = [];
  const h = new Headset(
    0x1038,
    0x12ec,
    [
      {
        usagePage: 0xffc0,
        usage: 1,
        featureReports: [
          { reportId: 6, items: [{ reportSize: 8, reportCount: 63 }] },
        ],
      },
    ],
    () => null,
  );
  (h as any).sendFeatureReport = async (id: number, data: Uint8Array) =>
    void feature.push({ id, data: [...data] });
  expect(await readHeadset(hid(h))).toEqual({
    battery: null,
    chatmix: null,
    inactive: null,
  });
  const raw = [
    [0x14, 0x14, 0x14, 0x14, 0x14, 0x14],
    [0x1c, 0x19, 0x11, 0x14, 0x14, 0x14],
    [0x1a, 0x17, 0x0f, 0x12, 0x17, 0x1a],
    [0x0c, 0x0d, 0x11, 0x18, 0x1c, 0x14],
  ];
  for (const [i, bytes] of raw.entries()) {
    feature.length = 0;
    await sendHeadset(hid(h), { kind: "eqPreset", index: i });
    expect(feature.map((f) => [f.id, ...f.data.slice(0, 7)])).toEqual([
      [6, 0x33, ...bytes],
      [6, 0x09, 0, 0, 0, 0, 0, 0],
    ]);
  }
  feature.length = 0;
  await sendHeadset(hid(h), { kind: "equalizer", db: [6, -6, 0, 0, 0, 1] });
  expect(feature).toHaveLength(1);
  expect(feature[0].data.slice(0, 7)).toEqual([
    0x33, 0x20, 0x08, 0x14, 0x14, 0x14, 0x16,
  ]);
  feature.length = 0;
  await sendHeadset(hid(h), { kind: "level", id: "micVolume", value: 10 });
  await sendHeadset(hid(h), { kind: "level", id: "micLed", value: 2 });
  expect(feature.map((f) => f.data.slice(0, 2))).toEqual([
    [0x37, 10],
    [0x09, 0],
    [0xae, 2],
    [0x09, 0],
  ]);
  await expect(
    sendHeadset(hid(h), { kind: "level", id: "micLed", value: 4 }),
  ).rejects.toThrow("0 to 3");
  expect(h.sent).toHaveLength(0);
  expect(feature.every((f) => f.data.length === 63)).toBe(true);
});
it("Arctis Nova Pro Wireless: battery 0–8 with status byte 15; auto-off codes; preset by index", async () => {
  const station = (status: number, level: number) =>
    new Headset(
      0x1038,
      0x12e0,
      [
        {
          usagePage: 0xff00,
          usage: 1,
          outputReports: [
            { reportId: 6, items: [{ reportSize: 8, reportCount: 30 }] },
          ],
        },
      ],
      (_id: number, d: number[]) => {
        if (d[0] !== 0xb0) return null;
        const r = Array(20).fill(0);
        r[0] = 0xb0;
        r[5] = level; // hidapi index 6 (report id first)
        r[14] = status; // hidapi index 15
        return { id: 6, data: r };
      },
    );
  expect((await readHeadset(hid(station(0x08, 5)))).battery).toEqual({
    percent: 62,
    charging: false,
  });
  expect((await readHeadset(hid(station(0x02, 8)))).battery).toEqual({
    percent: 100,
    charging: true,
  });
  expect((await readHeadset(hid(station(0x01, 8)))).battery).toBe("offline");
  const h = station(0x08, 8);
  await sendHeadset(hid(h), { kind: "inactive", minutes: 15 });
  await sendHeadset(hid(h), { kind: "eqPreset", index: 2 });
  await sendHeadset(hid(h), { kind: "lights", on: false });
  await sendHeadset(hid(h), { kind: "equalizer", db: Array(10).fill(-10) });
  expect(h.sent.map((p) => [p.id, ...p.data.slice(0, 3)])).toEqual([
    [6, 0xc1, 4, 0],
    [6, 0x09, 0, 0],
    [6, 0x2e, 2, 0],
    [6, 0x09, 0, 0],
    [6, 0xbf, 1, 0],
    [6, 0x09, 0, 0],
    [6, 0x2e, 4, 0],
    [6, 0x33, 0, 0],
  ]);
});
