import { expect, it } from "vitest";
import {
  applyNova,
  isArctisNova5,
  parseNovaSettings,
  parseNovaStatus,
  readNova,
  sendNova,
  type HeadsetChange,
  type HeadsetHid,
} from "@/services/hardware/arctis";
const view = (bytes: number[] | Uint8Array, length = 64) => {
  const b = new Uint8Array(length);
  b.set(bytes);
  return new DataView(b.buffer);
};
// The 0x20 reply captured from the physical Nova 5: bass +10 dB at 31, 57
// and 130 Hz, the rest flat; mic 15, sidetone 0, limiter off.
const captured = [
  0x20, 0x1f, 0x00, 0x01, 0x28, 0x86, 0x05, 0x39, 0x00, 0x01, 0x28, 0x86, 0x05,
  0x82, 0x00, 0x01, 0x28, 0x86, 0x05, 0xfa, 0x00, 0x01, 0x14, 0x86, 0x05, 0xf4,
  0x01, 0x01, 0x14, 0x86, 0x05, 0xe8, 0x03, 0x01, 0x14, 0x86, 0x05, 0xd0, 0x07,
  0x01, 0x14, 0x86, 0x05, 0xa0, 0x0f, 0x01, 0x14, 0x86, 0x05, 0x40, 0x1f, 0x01,
  0x14, 0x86, 0x05, 0x80, 0x3e, 0x01, 0x14, 0x86, 0x05, 0x0f, 0x00, 0x00,
];
it("recognises only the Nova 5 / 5X base stations", () => {
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x2232 })).toBe(true);
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x2253 })).toBe(true);
  expect(isArctisNova5({ vendorId: 0x1038, productId: 0x12ad })).toBe(false);
  expect(isArctisNova5({ vendorId: 0x373e, productId: 0x2232 })).toBe(false);
});
it("parses the status reply captured from a physical Nova 5", () => {
  expect(parseNovaStatus(view([0xb0, 0x03, 0x02, 0x25, 0x03, 0, 0]))).toEqual({
    battery: 37,
    charging: false,
    game: 0,
    chat: 0,
  });
  expect(parseNovaStatus(view([0xb0, 3, 2, 80, 1, 100, 40])).charging).toBe(
    true,
  );
  expect(() => parseNovaStatus(view([0xb0, 0x02, 0, 0, 0]))).toThrow(
    "off or out of range",
  );
  expect(() => parseNovaStatus(view([0xb0, 3, 2, 120, 0]))).toThrow(
    "out of range",
  );
});
it("parses the captured settings reply: EQ bands, mic, sidetone, limiter", () => {
  const s = parseNovaSettings(view(captured));
  expect(s.eq.map((b) => b.frequency)).toEqual([
    31, 57, 130, 250, 500, 1000, 2000, 4000, 8000, 16000,
  ]);
  expect(s.eq.map((b) => b.gain)).toEqual([10, 10, 10, 0, 0, 0, 0, 0, 0, 0]);
  expect(s.eq.every((b) => b.q === 1414 && b.filter === 1)).toBe(true);
  expect(s).toMatchObject({ mic: 15, sidetone: 0, limiter: false });
  const bad = [...captured];
  bad[62] = 11;
  expect(() => parseNovaSettings(view(bad))).toThrow("out of range");
});

/** A base station that stores what it is told, like the real one. */
class Base extends EventTarget {
  vendorId = 0x1038;
  productId = 0x2232;
  productName = "SteelSeries Arctis Nova 5";
  opened = false;
  sent: number[][] = [];
  settings = [...captured];
  ignoreWrites = false;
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
  reply(bytes: number[]) {
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: view(bytes),
        }),
      ),
    );
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    expect(data.length).toBe(64);
    this.sent.push([...data]);
    const [c] = data;
    if (c === 0xb0) this.reply([0xb0, 3, 2, 37, 3, 20, 60]);
    else if (c === 0x20) this.reply(this.settings);
    else if (this.ignoreWrites) return;
    else if (c === 0x33) this.settings.splice(1, 60, ...data.slice(1, 61));
    else if (c === 0x37) this.settings[61] = data[1];
    else if (c === 0x39) this.settings[62] = data[1];
    else if (c === 0x27) this.settings[63] = data[1];
  }
}
const hid = (b: Base) => b as unknown as HeadsetHid;
const signal = () => new AbortController().signal;
const commands = (b: Base) => b.sent.map((p) => p[0]);
it("reads status and settings with read commands only, then closes", async () => {
  const base = new Base();
  const r = await readNova(hid(base), signal());
  expect(r).toMatchObject({ battery: 37, game: 20, chat: 60, mic: 15 });
  expect(commands(base)).toEqual([0xb0, 0x20]);
  expect(base.opened).toBe(false);
});
it("applies an EQ curve once, saves, and confirms it by reading back", async () => {
  const base = new Base();
  const r = await readNova(hid(base), signal());
  base.sent = [];
  const gains = [6, 5, 4, 2, 0, 0, 0, 0, 0, -1.5];
  const result = await applyNova(hid(base), r, { kind: "eq", gains }, signal());
  expect(result.eq.map((b) => b.gain)).toEqual(gains);
  // Frequencies, filters and Q are written back unchanged.
  expect(result.eq.map((b) => b.frequency)).toEqual(
    r.eq.map((b) => b.frequency),
  );
  expect(commands(base)).toEqual([0x20, 0x33, 0x09, 0x35, 0x20]);
  expect(base.sent[1][1 + 3]).toBe(20 + 6 * 2);
});
it("applies mic, sidetone and limiter with exact commands", async () => {
  const base = new Base();
  let s = await readNova(hid(base), signal());
  for (const [change, command, byte] of [
    [{ kind: "mic", value: 9 }, 0x37, 9],
    [{ kind: "sidetone", value: 4 }, 0x39, 4],
    [{ kind: "limiter", value: true }, 0x27, 1],
  ] as const) {
    base.sent = [];
    s = { ...s, ...(await applyNova(hid(base), s, change, signal())) };
    expect(base.sent[1].slice(0, 2)).toEqual([command, byte]);
  }
  expect(s).toMatchObject({ mic: 9, sidetone: 4, limiter: true });
});
it("refuses stale settings before writing and never claims an unconfirmed change", async () => {
  const base = new Base();
  const r = await readNova(hid(base), signal());
  base.settings[61] = 3; // changed elsewhere (SteelSeries GG)
  base.sent = [];
  await expect(
    applyNova(hid(base), r, { kind: "sidetone", value: 2 }, signal()),
  ).rejects.toThrow("changed since the last reading");
  expect(commands(base)).toEqual([0x20]);
  base.settings[61] = 15;
  base.ignoreWrites = true;
  base.sent = [];
  await expect(
    applyNova(hid(base), r, { kind: "sidetone", value: 2 }, signal()),
  ).rejects.toThrow("could not be confirmed");
  // One write only, never repeated.
  expect(commands(base).filter((c) => c === 0x39)).toHaveLength(1);
});
it("rejects out-of-range values without opening the device", async () => {
  const base = new Base();
  const r = await readNova(hid(base), signal());
  base.sent = [];
  for (const change of [
    { kind: "eq", gains: [11, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { kind: "eq", gains: [0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { kind: "mic", value: 16 },
    { kind: "sidetone", value: -1 },
  ] as HeadsetChange[])
    await expect(applyNova(hid(base), r, change, signal())).rejects.toThrow();
  expect(base.sent).toHaveLength(0);
});
it("sends the write-only light and auto-off settings once", async () => {
  const base = new Base();
  await sendNova(hid(base), { kind: "micLight", level: 2 }, signal());
  expect(base.sent.map((p) => p.slice(0, 2))).toEqual([
    [0xae, 0x04],
    [0x09, 0],
    [0x35, 1],
  ]);
  base.sent = [];
  await sendNova(hid(base), { kind: "autoOff", minutes: 30 }, signal());
  expect(base.sent.map((p) => p.slice(0, 2))).toEqual([[0xa3, 30]]);
  await expect(
    sendNova(hid(base), { kind: "micLight", level: 4 }, signal()),
  ).rejects.toThrow();
});
