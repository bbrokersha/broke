import { describe, expect, it } from "vitest";
import {
  applyMchoseV2,
  isMchoseV2,
  mchoseV2Interface,
  readMchoseV2,
  type MchoseV2Hid,
} from "@/services/hardware/mchoseV2";
import { isMchose } from "@/services/hardware/mchose";

const FAST = { poll: 0, attempts: 20, settle: 0, performance: 0, sleep: 0 };
const report = (reportId: number, bytes: number) => ({
  reportId,
  items: [{ reportSize: 8, reportCount: bytes }],
});
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/**
 * An A7 V2 Ultra+ as OpenMouse recorded it (7b3b657,
 * docs/mchose-protocol.md): feature reports 0x11 (20 bytes) and 0x12 (64),
 * every byte inverted both ways, one shared reply buffer that is refilled
 * only on the second read after a request, stale scratch past the 20-byte
 * configuration, and a performance write (0x42) that lands only when sent a
 * second time.
 */
class Mouse {
  vendorId = 0x3837;
  productName = "MCHOSE A7 V2 Ultra+";
  opened = false;
  collections: {
    usagePage: number;
    usage: number;
    featureReports?: ReturnType<typeof report>[];
  }[] = [
    { usagePage: 0x0001, usage: 0x0002 },
    {
      usagePage: 0xff01,
      usage: 0x0001,
      featureReports: [report(0x11, 20), report(0x12, 64)],
    },
  ];
  // Profile 0; wired 2000 Hz stage 0; wireless 1000 Hz stage 0; stages
  // 1600 800 1600 3200 6400 42000; 2 in cycle; sensor 0x80 (eSports,
  // lift 0); debounce 8; sleep 3. Bytes 20–62 hold buttons and scratch.
  config = [
    0x00,
    0x30,
    0x20,
    0x00,
    0x40,
    0x06,
    0x20,
    0x03,
    0x40,
    0x06,
    0x80,
    0x0c,
    0x00,
    0x19,
    0x10,
    0xa4,
    0x02,
    0x80,
    0x08,
    0x03,
    ...Array.from({ length: 43 }, (_, i) => (i * 7 + 3) & 0xff),
  ];
  mousePid = 0x4021;
  battery = 77;
  perfSends = 0;
  /** Sends a 0x42 needs before it lands. */
  perfNeeds = 2;
  ignoreWrites = false;
  writes: number[][] = [];
  sizes: [number, number][] = [];
  private buffer: number[] = [];
  private next: number[] = [];
  private reads = 0;
  constructor(public productId = 0x4021) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  private reply(cmd: number, payload: number[]) {
    return [cmd ^ 0xff, ...payload.map((b) => b ^ 0xff)];
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    this.sizes.push([id, data.length]);
    const t = [...data].map((b) => b ^ 0xff);
    const cmd = t[0];
    if (cmd === 0x57) {
      this.writes.push(t.slice(0, 21));
      if (!this.ignoreWrites) this.config = t.slice(1, 64);
      return;
    }
    if (cmd === 0x42) {
      this.writes.push(t.slice(0, 10));
      if (this.ignoreWrites || ++this.perfSends < this.perfNeeds) return;
      this.perfSends = 0;
      let s = this.config[17];
      s = (s & ~0x03) | t[1];
      const bit = (v: number, mask: number) => {
        if (v === 1) s |= mask;
        if (v === 2) s &= ~mask;
      };
      bit(t[2], 0x04);
      bit(t[3], 0x08);
      bit(t[4], 0x10);
      if (t[7]) s = (s & 0x3f) | ((t[7] === 1 ? 0 : t[7]) << 6);
      this.config[17] = s;
      return;
    }
    if (cmd === 0x0a) {
      this.writes.push(t.slice(0, 3));
      if (!this.ignoreWrites) this.config[19] = t[1] ? t[2] : 0;
      return;
    }
    const pad = (p: number[], n: number) => [
      ...p,
      ...Array.from({ length: n - p.length }, () => 0x5a),
    ];
    if (cmd === 0x04)
      this.next = this.reply(cmd, pad([8, ...ascii("5.46.2.4")], 18));
    else if (cmd === 0x06)
      this.next = this.reply(
        cmd,
        pad(
          [
            0x37,
            0x38,
            this.mousePid & 0xff,
            this.mousePid >> 8,
            4,
            2,
            46,
            5,
            0x10,
            this.battery,
            0,
          ],
          18,
        ),
      );
    else if (cmd === 0x67) this.next = this.reply(cmd, this.config);
    else this.next = [];
    // The buffer lags one read behind each new command, not each resend.
    if (cmd !== this.asked) this.reads = 0;
    this.asked = cmd;
  }
  private asked = -1;
  async receiveFeatureReport(id: number) {
    // The first read after a request still holds the previous reply.
    if (this.reads++ >= 1) this.buffer = this.next;
    const size = id === 0x11 ? 20 : 64;
    const d = [id, ...this.buffer];
    while (d.length < size + 1) d.push(0xff);
    return new DataView(new Uint8Array(d.slice(0, size + 1)).buffer);
  }
}
const hid = (m: Mouse) => m as unknown as MchoseV2Hid;

describe("MCHOSE A7 V2 generation", () => {
  it("claims only its own ids and the 0xFF01 settings collection", () => {
    for (const productId of [
      0x4018, 0x4023, 0x4019, 0x4021, 0x4015, 0x100b, 0x100a, 0x1020,
    ]) {
      expect(isMchoseV2({ vendorId: 0x3837, productId })).toBe(true);
      expect(isMchose({ vendorId: 0x3837, productId })).toBe(false);
    }
    // The newer generation's mice and receivers stay with mchose.ts.
    for (const productId of [0x4030, 0x403b, 0x1014, 0x1012])
      expect(isMchoseV2({ vendorId: 0x3837, productId })).toBe(false);
    expect(isMchoseV2({ vendorId: 0x5253, productId: 0x1020 })).toBe(false);
    const m = new Mouse();
    expect(mchoseV2Interface(hid(m))).toBe(true);
    m.collections = [m.collections[0]];
    expect(mchoseV2Interface(hid(m))).toBe(false);
  });

  it("reads the settings by cable through the stale shared buffer", async () => {
    const m = new Mouse();
    const s = await readMchoseV2(hid(m), FAST);
    expect(s).toMatchObject({
      wired: true,
      link: "Cable",
      firmware: "5.46.2.4",
      battery: { percent: 77, charging: false },
      profile: 1,
      hertz: 2000,
      stage: 0,
      count: 2,
      lift: 0.7,
      ripple: false,
      angleSnap: false,
      motionSync: false,
      mode: 2,
      debounce: 8,
      sleep: 3,
    });
    expect(s.model.name).toBe("MCHOSE A7 V2 Ultra+");
    expect(s.stages).toEqual([1600, 800, 1600, 3200, 6400, 42000]);
    expect(m.writes).toEqual([]);
    expect(m.opened).toBe(false);
    // Short requests are as long as the descriptor declares.
    const sizes = (id: number) =>
      new Set(m.sizes.filter(([r]) => r === id).map(([, n]) => n));
    expect(sizes(0x11)).toEqual(new Set([20]));
    expect(sizes(0x12)).toEqual(new Set([64]));
  });

  it("names the mouse behind a receiver from its own id and uses the wireless byte", async () => {
    const m = new Mouse(0x100b);
    const s = await applyMchoseV2(hid(m), { kind: "hertz", value: 500 }, FAST);
    expect(s.link).toBe("2.4 GHz receiver");
    expect(s.hertz).toBe(500);
    expect(m.config[1]).toBe(0x30); // the wired half is left alone
    expect(m.config[2]).toBe(0x10);
  });

  it("writes the configuration back whole, buttons and scratch included", async () => {
    const m = new Mouse();
    const before = [...m.config];
    const s = await applyMchoseV2(
      hid(m),
      { kind: "dpi", stage: 1, value: 1850 },
      FAST,
    );
    expect(s.stages[1]).toBe(1850);
    const changed = m.config
      .map((b, i) => (b === before[i] ? -1 : i))
      .filter((i) => i >= 0);
    expect(changed).toEqual([6, 7]);
  });

  it("changes the stage, the count, debounce and sleep", async () => {
    const m = new Mouse();
    const go = (change: Parameters<typeof applyMchoseV2>[1]) =>
      applyMchoseV2(hid(m), change, FAST);
    expect((await go({ kind: "stage", value: 1 })).stage).toBe(1);
    expect(m.config[1]).toBe(0x31);
    expect((await go({ kind: "count", value: 4 })).count).toBe(4);
    expect((await go({ kind: "debounce", value: 4 })).debounce).toBe(4);
    expect((await go({ kind: "sleep", value: 10 })).sleep).toBe(10);
    expect(m.writes.at(-1)).toEqual([0x0a, 1, 10]);
  });

  it("re-sends the slow performance write until it reads back", async () => {
    const m = new Mouse();
    const s = await applyMchoseV2(
      hid(m),
      { kind: "motionSync", on: true },
      FAST,
    );
    expect(s.motionSync).toBe(true);
    expect(s.lift).toBe(0.7); // lift-off sent as it was
    expect(m.writes).toEqual([
      [0x42, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      [0x42, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    ]);
    const x = await applyMchoseV2(hid(m), { kind: "mode", value: 1 }, FAST);
    expect(x.mode).toBe(1);
    expect(m.config[17] & 0xc0).toBe(0);
  });

  it("numbers lift-off from 1 on the L7 Pro+", async () => {
    const m = new Mouse(0x4015);
    m.config[17] = 0x81;
    expect((await readMchoseV2(hid(m), FAST)).lift).toBe(1);
    const s = await applyMchoseV2(hid(m), { kind: "lift", value: 2 }, FAST);
    expect(s.lift).toBe(2);
    expect(m.writes.at(-1)?.[1]).toBe(2);
  });

  it("refuses values outside the mouse's range, writing nothing", async () => {
    const m = new Mouse(0x100a); // Bluetooth stops at 1000 Hz
    const bad = [
      [{ kind: "hertz", value: 2000 }, "125, 500, 1000 Hz"],
      [{ kind: "dpi", stage: 0, value: 42050 }, "50–42000 DPI"],
      [{ kind: "dpi", stage: 0, value: 1625 }, "steps of 50"],
      [{ kind: "stage", value: 3 }, "outside the cycle"],
      [{ kind: "count", value: 0 }, "1–6 stages"],
      [{ kind: "lift", value: 1.5 }, "0.7 or 1 or 2 mm"],
      [{ kind: "debounce", value: 21 }, "0–20 ms"],
      [{ kind: "sleep", value: 7 }, "listed sleep times"],
    ] as const;
    for (const [change, message] of bad)
      await expect(applyMchoseV2(hid(m), change, FAST)).rejects.toThrow(
        message,
      );
    m.config[2] = 0x21; // wireless stage 1
    await expect(
      applyMchoseV2(hid(m), { kind: "count", value: 1 }, FAST),
    ).rejects.toThrow("Switch to a lower stage first");
    expect(m.writes).toEqual([]);
  });

  it("stops when the receiver's mouse is unknown or silent", async () => {
    const m = new Mouse(0x100b);
    m.mousePid = 0x4040;
    await expect(readMchoseV2(hid(m), FAST)).rejects.toThrow(
      "not one BROKE knows",
    );
    m.mousePid = 0;
    await expect(readMchoseV2(hid(m), FAST)).rejects.toThrow("did not answer");
    expect(m.writes).toEqual([]);
  });

  it("reports a write the mouse did not keep", async () => {
    const m = new Mouse();
    m.ignoreWrites = true;
    await expect(
      applyMchoseV2(hid(m), { kind: "debounce", value: 2 }, FAST),
    ).rejects.toThrow("The mouse did not confirm the new value.");
    await expect(
      applyMchoseV2(hid(m), { kind: "ripple", on: true }, FAST),
    ).rejects.toThrow("The mouse did not confirm the new value.");
    expect(m.writes.filter((w) => w[0] === 0x42)).toHaveLength(3);
    expect(m.opened).toBe(false);
  });
});
