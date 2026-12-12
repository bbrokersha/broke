import { expect, it } from "vitest";
import {
  EQ_PRESETS,
  applyCenturion,
  eqPayload,
  isCenturionHeadset,
  readCenturion,
  type CenturionHid,
} from "@/services/hardware/logitechCenturion";

const FREQS = [80, 240, 750, 2200, 6600];
const hex = (a: number[]) =>
  a.map((b) => (b & 0xff).toString(16).padStart(2, "0")).join("");
// Independent transcription of HeadsetControl's payload builder (Python).
const REFERENCE: [number[], string][] = [
  [
    [4, 2, 0, 0, 0],
    "00050050040100f0020102ee00010898000119c80001055ae300030e0002000000010035000500706b008845950013086a004f89800081f07e0090906b00225a96000cd6670078d4810048777c00532e6b0010519a00c32a61004f9186004d0a74003a2e6b001003a6003d86500043889400452a6000a72e6b001091cd002521300065c5c3002b7a3900dec60400ea020035000500386b0086e89600f110670026a38100b8d87c007f906b0022489a00d3c660005eb2850074b275003b746a00200aa700b5774f00ec0995005c8d5f0091746a0020e8cd00a3cd2f00e6c5c3002b7a3900de746a0020f74700355a3e005e88560018f94a002dcf040042",
  ],
  [
    [-1, -1, 4, 3, 2],
    "00050050ff0100f0ff0102ee04010898030119c80201055ae300030e0002000000010035000500e364001a9d9b0056e5630008b6800085967e0088c464009ec09c00d1d26100d42882001ccf7b0095286700f94d9f007f2b5b0094638500b26876005a6469007a8aa9003df44a00475e9200c2ad64003a906b002208cf005a3b2b00dee9c10001353f003e1205006a0200350005009c6100a0dc9f009cc25e00732882001ccf7b0095476100ee45a3001f015900789e860036d873009db26700bb19ac0010a847001f2c9200708965005d906b0022e2cf00999b2800c404c100bbf441003591660056a14300201138004986580096a64f009e3c050066",
  ],
  [
    [-12, 12, -12, 12, 0],
    "00050050f40100f00c0102eef40108980c0119c80001055ae300030e0002000000010035000500155900c027a7002f9e58005f548100905a7d006cde5b00caf7a6000f495600970f8100f4007e002cca5300ac9cae0064c64f002cf68b008832690065906b0022a3af0003113c00036c8d00f4fd6e008fc75900b0c1d500215128001bc5c3002b7a3900deb30500ec020035000500294700796db900b80c4600ecf383004e387800bdd14d00f72cb900b576400043818300091a7a0013923c00e9f7c900115b3400d704a100a2824600f9906b002246d800fac30e00c12dba0004065700b1d148009c3a310041a62a00f088560018f94a002d070700f9",
  ],
];

const SUB = [0x0000, 0x0001, 0x0104, 0x0108, 0x0604, 0x0636];
/** A G PRO X 2 dongle with the headset behind its bridge. */
class Dongle extends EventTarget {
  vendorId = 0x046d;
  productId = 0x0af7;
  productName = "PRO X 2 LIGHTSPEED";
  opened = false;
  collections = [
    {
      usagePage: 0xffa0,
      usage: 1,
      outputReports: [
        { reportId: 0x51, items: [{ reportSize: 8, reportCount: 63 }] },
      ],
    },
  ];
  bridge = 2;
  online = true;
  frozen = false; // writes accepted but ignored
  battery = [80, 80, 0];
  sleep = [10, 3, 5];
  steps = 21;
  sidetoneStep = 10;
  gains = [0, 0, 0, 0, 0];
  eqWrites: number[][] = [];
  sidetoneWrites: number[][] = [];
  sleepWrites: number[][] = [];
  fragments = 0;
  private partial: { size: number; bytes: number[] } | null = null;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private frame(payload: number[]) {
    const d = new Uint8Array(63);
    d[0] = payload.length + 1;
    d.set(payload, 2);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0x51,
          data: new DataView(d.buffer),
        }),
      ),
    );
  }
  private answer(sub: number, fnsw: number, a: number[]) {
    const fn = fnsw >> 4;
    const reply = (x: number[]) => {
      this.frame([this.bridge, 0x11]); // acknowledgement
      this.frame([
        this.bridge,
        0x10,
        0,
        x.length + 3,
        0x00,
        sub,
        fnsw & 0xf0,
        ...x,
      ]);
    };
    if (sub === 0) {
      const id = (a[0] << 8) | a[1];
      const at = SUB.indexOf(id);
      return reply([
        Math.max(0, at),
        0,
        id === 0x0108 ? 4 : id === 0x0604 ? 2 : 1,
      ]);
    }
    const id = SUB[sub];
    if (id === 0x0104 && fn === 0) return reply(this.battery);
    if (id === 0x0108) {
      if (fn === 0) return reply(this.sleep);
      if (fn === 1) {
        this.sleepWrites.push(a);
        if (!this.frozen) this.sleep = a.slice(0, 3);
        return reply([]);
      }
    }
    if (id === 0x0604) {
      if (fn === 0) return reply([1, 1, 0, this.sidetoneStep]);
      if (fn === 2) return reply([0, 0, this.steps]);
      if (fn === 1) {
        this.sidetoneWrites.push(a);
        if (!this.frozen) this.sidetoneStep = a[2];
        return reply([]);
      }
    }
    if (id === 0x0636) {
      if (fn === 0) return reply([0, 0, 0, 0, 5]);
      if (fn === 1)
        return reply([
          0,
          5,
          ...FREQS.flatMap((f, i) => [
            f >> 8,
            f & 0xff,
            this.gains[i] & 0xff,
            1,
          ]),
        ]);
      if (fn === 2) {
        this.eqWrites.push(a);
        if (!this.frozen)
          this.gains = [0, 1, 2, 3, 4].map((i) => (a[4 + i * 4] << 24) >> 24);
        return reply([]);
      }
    }
    this.frame([this.bridge, 0x10, 0, 4, 0x00, 0xff, sub, 2]);
  }
  async sendReport(id: number, data: Uint8Array) {
    expect(id).toBe(0x51);
    expect(data.length).toBe(63);
    const length = data[0];
    const flags = data[1];
    const payload = [...data.slice(2, 1 + length)];
    if (this.partial) {
      // A continuation fragment carries message bytes only.
      this.fragments++;
      this.partial.bytes.push(...payload);
      if (this.partial.bytes.length < this.partial.size) return;
      const message = this.partial.bytes;
      this.partial = null;
      this.answer(message[1], message[2], message.slice(3));
      return;
    }
    if (payload[0] === 0) {
      // Root on the dongle: where is the bridge?
      this.frame([0, payload[1], this.bridge, 0, 0]);
      return;
    }
    expect(payload[0]).toBe(this.bridge);
    if (!this.online) {
      this.frame([this.bridge, 0x00, 0x00, 0x00]); // headset disconnected
      return;
    }
    const size = ((payload[2] & 0x0f) << 8) | payload[3];
    const message = payload.slice(4);
    if (message.length < size) {
      this.partial = { size, bytes: message };
      this.fragments++;
      return;
    }
    this.answer(message[1], message[2], message.slice(3));
  }
}
const hid = (d: Dongle) => d as unknown as CenturionHid;

it("recognises only the G PRO X 2 dongle's vendor interface", () => {
  expect(isCenturionHeadset(new Dongle() as never)).toBe(true);
  const other = new Dongle();
  other.productId = 0xc539;
  expect(isCenturionHeadset(other as never)).toBe(false);
  const noReport = new Dongle();
  noReport.collections[0].outputReports = [];
  expect(isCenturionHeadset(noReport as never)).toBe(false);
});
it("reads battery, sidetone, auto sleep and the equaliser through the bridge", async () => {
  const d = new Dongle();
  const s = await readCenturion(hid(d));
  expect(s.battery).toEqual({ percent: 80, status: "Discharging" });
  expect(s.sidetone).toEqual({ percent: 50, step: 10, steps: 21 });
  expect(s.autoSleep).toEqual({ minutes: 10 });
  expect(s.eq?.bands.map((b) => b.frequency)).toEqual(FREQS);
  expect(s.eq?.bands.map((b) => b.gain)).toEqual([0, 0, 0, 0, 0]);
  expect(d.opened).toBe(false);
});
it("writes sidetone and auto sleep with exact payloads and reads them back", async () => {
  const d = new Dongle();
  const a = await applyCenturion(hid(d), { kind: "sidetone", percent: 75 });
  expect(d.sidetoneWrites).toEqual([[1, 0xff, 15]]);
  expect(a.sidetone).toMatchObject({ step: 15, percent: 75 });
  const b = await applyCenturion(hid(d), { kind: "autoSleep", minutes: 30 });
  // The two lighting timers ride along unchanged.
  expect(d.sleepWrites).toEqual([[30, 3, 5]]);
  expect(b.autoSleep?.minutes).toBe(30);
});
it("builds the equaliser payload exactly as the reference does", () => {
  for (const [gains, expected] of REFERENCE) {
    const payload = eqPayload(
      0,
      FREQS.map((frequency, i) => ({ frequency, gain: gains[i], q: 1 })),
    );
    expect(payload).toHaveLength(253);
    expect(hex(payload)).toBe(expected);
  }
});
it("sends the equaliser in fragments, and reads the new gains back", async () => {
  const d = new Dongle();
  const preset = EQ_PRESETS.find((p) => p.name === "Bass Boost")!;
  const after = await applyCenturion(hid(d), {
    kind: "eq",
    gains: preset.gains,
  });
  expect(d.fragments).toBeGreaterThan(3);
  expect(d.eqWrites).toHaveLength(1);
  expect(hex(d.eqWrites[0])).toBe(REFERENCE[0][1]);
  expect(after.eq?.bands.map((b) => b.gain)).toEqual([4, 2, 0, 0, 0]);
});
it("says so when the headset is off, and never claims an ignored write", async () => {
  const off = new Dongle();
  off.online = false;
  await expect(readCenturion(hid(off))).rejects.toThrow("off or out of range");
  const frozen = new Dongle();
  frozen.frozen = true;
  await expect(
    applyCenturion(hid(frozen), { kind: "sidetone", percent: 100 }),
  ).rejects.toThrow("did not confirm");
  await expect(
    applyCenturion(hid(frozen), { kind: "eq", gains: [4, 2, 0, 0, 0] }),
  ).rejects.toThrow("did not confirm");
});
it("refuses values the headset cannot take before sending anything", async () => {
  const d = new Dongle();
  await expect(
    applyCenturion(hid(d), { kind: "sidetone", percent: 101 }),
  ).rejects.toThrow("0 to 100");
  await expect(
    applyCenturion(hid(d), { kind: "autoSleep", minutes: 300 }),
  ).rejects.toThrow("0 to 255");
  await expect(
    applyCenturion(hid(d), { kind: "eq", gains: [0, 0, 0] }),
  ).rejects.toThrow("One gain per");
  await expect(
    applyCenturion(hid(d), { kind: "eq", gains: [13, 0, 0, 0, 0] }),
  ).rejects.toThrow("-12 to 12");
  expect(d.eqWrites).toHaveLength(0);
  expect(d.sidetoneWrites).toHaveLength(0);
  expect(d.sleepWrites).toHaveLength(0);
});
