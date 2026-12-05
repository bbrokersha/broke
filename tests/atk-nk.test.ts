import { expect, it } from "vitest";
import type { AtkHid } from "@/services/hardware/atk";
import {
  applyAtkNk,
  isAtkNk,
  isAtkNkReceiver,
  nkPacket,
  readAtkNk,
} from "@/services/hardware/atkNk";
import { atkFf05, atkFf05Receivers } from "@/services/hardware/atkDevices";

/** Param and payload length ATK Hub sends with each command. */
const LENGTHS: Record<number, [number, number]> = {
  0x01: [3, 1],
  0x02: [12, 10],
  0x03: [4, 2],
  0x07: [2, 1],
  0x09: [19, 17],
  0x0b: [3, 1],
  0x0c: [3, 1],
  0x0d: [3, 1],
  0x0f: [2, 1],
  0x15: [5, 2],
  0x16: [3, 1],
  0x17: [10, 13],
  0x1a: [2, 1],
  0x1c: [5, 3],
  0x81: [3, 1],
  0x88: [5, 3],
  0x89: [8, 6],
};
const WRITES = [0x01, 0x02, 0x03, 0x0b, 0x0c, 0x0d, 0x15, 0x16];
const READS: Record<number, number[]> = {
  0x07: [100],
  0x0f: [1],
  0x1c: [1, 0, 14],
  0x88: [1, 0, 19],
  0x89: [0, 2, 13, 0, 0, 0],
};

/**
 * An emulated 0xFF05 mouse (or its receiver): checks the checksum and
 * lengths, ignores a wrong target byte as the hardware does, and answers in
 * the layout recorded from an A9 Plus NK.
 */
class NkMouse {
  opened = false;
  /** Offsets of the 0x09 reply value. */
  config = [0, 0, 0, 1, 0, 5, 1, 0, 0, 120, 0, 4, 0, 0, 0, 0, 0];
  memory = new Uint8Array(256);
  connection = 3; // cable, 8K
  linked = true;
  rejects = new Set<number>();
  ignoreWrites = false;
  drop = 0;
  sent: { command: number; target: number; payload: number[] }[] = [];
  private listeners = new Set<(e: Event) => void>();
  collections = [
    { usagePage: 1, usage: 2 },
    { usagePage: 0xff05, usage: 1 },
  ];
  productName = "ATK";
  vendorId = 0x373b;
  constructor(
    public productId = 0x1263,
    private receiver = false,
  ) {
    this.memory.set([2, 8], 1); // stage 3 of 8 slots is active
    [400, 800, 1600, 3200].forEach((dpi, i) =>
      this.memory.set(
        [dpi & 255, dpi >> 8, dpi & 255, dpi >> 8, 0, 0, 255, 0],
        3 + i * 8,
      ),
    );
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  addEventListener(_: string, l: (e: Event) => void) {
    this.listeners.add(l);
  }
  removeEventListener(_: string, l: (e: Event) => void) {
    this.listeners.delete(l);
  }
  async sendFeatureReport() {
    throw new Error("0xFF05 uses output reports");
  }
  emit(bytes: number[]) {
    const data = new Uint8Array(63);
    data.set(bytes);
    const event = Object.assign(new Event("inputreport"), {
      reportId: 8,
      data: new DataView(data.buffer),
    });
    queueMicrotask(() => this.listeners.forEach((l) => l(event)));
  }
  reply(target: number, command: number, value: number[], status = 0) {
    this.emit([0x72, status, 0x3b, target, command, value.length, ...value]);
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(8);
    expect(p).toHaveLength(63);
    expect(p.slice(1).reduce((a, b) => a + b, 0) & 255).toBe(p[0]);
    const [, cls, param, , target, command, length] = p;
    expect(cls).toBe(0x72);
    expect([param, length]).toEqual(LENGTHS[command]);
    const payload = [...p.slice(7, 7 + length)];
    this.sent.push({ command, target, payload });
    const forReceiver = [0x1a, 0x81, 0x88].includes(command);
    if (target !== (this.receiver && !forReceiver ? 1 : 0)) return;
    if (this.drop > 0) return void this.drop--;
    if (this.rejects.has(command))
      return this.reply(target, command, [0], 0xff);
    if (WRITES.includes(command)) {
      if (!this.ignoreWrites) this.write(command, payload);
      // The DPI button notice must not be taken for a reply.
      this.emit([0x91, 0x73, 0x01, 0x05, 0, 0x90, 0x01]);
      return this.reply(target, command, [0]);
    }
    this.reply(target, command, this.value(command, payload));
  }
  private value(command: number, payload: number[]) {
    if (command === 0x09) return this.config;
    if (command === 0x1a) return [this.connection];
    if (command === 0x81) return [this.linked ? 1 : 0];
    if (command === 0x17)
      return [
        ...payload.slice(0, 3),
        ...this.memory.slice(payload[0], payload[0] + 10),
      ];
    return READS[command];
  }
  private write(command: number, p: number[]) {
    if (command === 0x01) this.config[2] = p[0];
    else if (command === 0x03) this.config[5] = p[1];
    else if (command === 0x0d) this.config[6] = p[0];
    else if (command === 0x0b) this.config[7] = p[0];
    else if (command === 0x0c) this.config[8] = p[0];
    else if (command === 0x15) this.config.splice(9, 2, p[0], p[1]);
    else if (command === 0x16) this.config[11] = p[0];
    else {
      this.memory.set(p.slice(1, 9), 3 + p[0] * 8);
      if (p[9]) this.memory[1] = p[0];
    }
  }
  writes() {
    return this.sent.filter((s) => WRITES.includes(s.command));
  }
}
const hid = (m: NkMouse) => m as unknown as AtkHid;

it("builds requests as ATK Hub does", () => {
  const p = nkPacket("sleep", 1, [0x78, 0]);
  expect([...p.slice(1, 9)]).toEqual([0x72, 5, 0, 1, 0x15, 2, 0x78, 0]);
  expect(p[0]).toBe((0x72 + 5 + 1 + 0x15 + 2 + 0x78) & 255);
});

it("knows the newer mice and their receivers", () => {
  expect(atkFf05).toHaveLength(78);
  expect(atkFf05Receivers).toHaveLength(19);
  expect(isAtkNk({ vendorId: 0x373b, productId: 0x1224 })).toBe(true);
  expect(isAtkNkReceiver({ vendorId: 0x373b, productId: 0x1216 })).toBe(true);
  expect(isAtkNk({ vendorId: 0x373b, productId: 0x103f })).toBe(false);
});

it("reads a cabled mouse without writing anything", async () => {
  const m = new NkMouse();
  const s = await readAtkNk(hid(m), 20);
  expect(s).toMatchObject({
    model: "ATK A9 Plus NK",
    viaReceiver: false,
    firmware: "1.0.14",
    receiverFirmware: null,
    link: { wired: true, maxHz: 8000 },
    battery: { percent: 100, charging: true },
    hertz: 1000,
    lift: 6,
    motionSync: true,
    angleSnap: false,
    sleep: 120,
    debounce: 4,
    active: 2,
  });
  expect(s.stages.map((d) => d.x)).toEqual([400, 800, 1600, 3200]);
  expect(s.stages[0].rgb).toEqual([255, 0, 0]);
  expect(m.writes()).toEqual([]);
  expect(m.opened).toBe(false);
});

it("reaches the mouse behind a receiver and names it by its own id", async () => {
  const m = new NkMouse(0x1216, true);
  m.connection = 0;
  const s = await readAtkNk(hid(m), 20);
  expect(s.model).toBe("ATK A9 Plus NK");
  expect(s.receiverFirmware).toBe("1.0.19");
  expect(s.link).toEqual({ wired: false, maxHz: 1000 });
  expect(m.sent.find((x) => x.command === 0x09)!.target).toBe(1);
  expect(m.sent.find((x) => x.command === 0x81)!.target).toBe(0);
  await expect(
    applyAtkNk(hid(m), { kind: "hertz", value: 4000 }, 20),
  ).rejects.toThrow("at most 1000 Hz");
  expect(m.writes()).toEqual([]);
});

it("says so when the receiver has no mouse", async () => {
  const m = new NkMouse(0x1216, true);
  m.linked = false;
  await expect(readAtkNk(hid(m), 20)).rejects.toThrow("no mouse connected");
  expect(m.sent.map((x) => x.command)).toEqual([0x81]);
});

it("changes each setting with one command and reads it back", async () => {
  const m = new NkMouse();
  const cases = [
    [{ kind: "hertz", value: 8000 }, 0x01, [4]],
    [{ kind: "lift", value: 4 }, 0x03, [0, 3]],
    [{ kind: "motionSync", value: false }, 0x0d, [0]],
    [{ kind: "angleSnap", value: true }, 0x0b, [1]],
    [{ kind: "ripple", value: true }, 0x0c, [1]],
    [{ kind: "sleep", value: 1800 }, 0x15, [8, 7]],
    [{ kind: "debounce", value: 15 }, 0x16, [15]],
    // Another stage: its values go back unchanged and it becomes active.
    [
      { kind: "active", value: 1 },
      0x02,
      [1, 0x20, 3, 0x20, 3, 0, 0, 255, 0, 1],
    ],
    // Editing a stage that is not current keeps the current one.
    [
      { kind: "dpi", stage: 3, x: 6400, y: 3200 },
      0x02,
      [3, 0, 25, 0x80, 12, 0, 0, 255, 0, 0],
    ],
  ] as const;
  for (const [change, command, payload] of cases) {
    m.sent = [];
    const s = await applyAtkNk(hid(m), change, 20);
    if (change.kind === "dpi")
      expect(s.stages[3]).toMatchObject({ x: 6400, y: 3200 });
    else expect(s[change.kind]).toBe(change.value);
    expect(m.writes()).toEqual([{ command, target: 0, payload: [...payload] }]);
  }
  expect(m.memory[1]).toBe(1);
});

it("refuses values it cannot verify, without writing", async () => {
  const m = new NkMouse();
  for (const change of [
    { kind: "debounce", value: 3 },
    { kind: "sleep", value: 90 },
    { kind: "lift", value: 2 },
    { kind: "active", value: 6 },
    { kind: "dpi", stage: 0, x: 425, y: 400 },
  ] as const)
    await expect(applyAtkNk(hid(m), change, 20)).rejects.toThrow();
  // Level 2 means 2 mm or 0.8 mm depending on the sensor: left alone.
  m.config[5] = 1;
  await expect(
    applyAtkNk(hid(m), { kind: "lift", value: 6 }, 20),
  ).rejects.toThrow("depend on its sensor");
  expect(m.writes()).toEqual([]);
});

it("retries a lost reply, reports a rejection and a write that did not stick", async () => {
  const m = new NkMouse();
  m.drop = 1;
  expect((await readAtkNk(hid(m), 20)).hertz).toBe(1000);
  m.drop = 3;
  await expect(readAtkNk(hid(m), 20)).rejects.toThrow("did not answer");
  m.drop = 0;
  m.rejects.add(0x16);
  await expect(
    applyAtkNk(hid(m), { kind: "debounce", value: 8 }, 20),
  ).rejects.toThrow("rejected");
  m.rejects.clear();
  m.ignoreWrites = true;
  await expect(
    applyAtkNk(hid(m), { kind: "debounce", value: 8 }, 20),
  ).rejects.toThrow("did not confirm");
  // A mouse that does not report its connection type still works.
  m.rejects.add(0x1a);
  expect((await readAtkNk(hid(m), 20)).link).toBeNull();
  expect(m.opened).toBe(false);
});
