import { expect, it } from "vitest";
import {
  applyRazer,
  razerPacket,
  readRazer,
  RazerSession,
  sendRazerEffect,
  type RazerHid,
} from "@/services/hardware/razer";

it("builds the 90-byte report with OpenRazer's XOR checksum (bytes 2–87)", () => {
  // OpenRazer's comment example: static green on the backlight, tid 0x3F.
  const p = razerPacket(0x3f, 0x0f, 0x02, 0x09, [1, 5, 1, 0, 0, 1, 0, 0xff, 0]);
  expect(p).toHaveLength(90);
  expect([...p.slice(0, 17)]).toEqual([
    0, 0x3f, 0, 0, 0, 0x09, 0x0f, 0x02, 1, 5, 1, 0, 0, 1, 0, 0xff, 0,
  ]);
  let crc = 0;
  for (let i = 2; i < 88; i++) crc ^= p[i];
  expect(p[88]).toBe(crc);
  expect(p[88]).toBe(0x09 ^ 0x0f ^ 0x02 ^ 1 ^ 5 ^ 1 ^ 1 ^ 0xff);
});

/** A Razer mouse answering like OpenRazer expects, tid 0x3F only. */
class Mouse {
  vendorId = 0x1532;
  productId = 0x0084; // DeathAdder V2
  productName = "Razer DeathAdder V2";
  opened = false;
  collections = [
    {
      usagePage: 1,
      usage: 2,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] },
      ],
    },
  ];
  tid = 0x3f;
  last = new Uint8Array(90);
  busyOnce = true;
  dpi = [1600, 1600];
  rate = 0x08; // HyperPolling code for 1000 Hz
  idle = 300;
  low = 0x1a;
  logo = 200;
  ignoreDpi = false;
  sent: number[][] = [];
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(0);
    expect(p).toHaveLength(90);
    let crc = 0;
    for (let i = 2; i < 88; i++) crc ^= p[i];
    expect(p[88]).toBe(crc);
    this.sent.push([...p]);
    this.last = p.slice();
  }
  async receiveFeatureReport(id: number) {
    expect(id).toBe(0);
    const q = this.last;
    const r = q.slice();
    const a = q.slice(8);
    const set = (args: number[]) => r.set(args, 8);
    const cmd = (q[6] << 8) | q[7];
    if (q[1] !== this.tid) {
      r[0] = 0x00; // wrong transaction id: never processed
      return new DataView(r.buffer);
    }
    if (this.busyOnce) {
      this.busyOnce = false;
      r[0] = 0x01;
      return new DataView(r.buffer);
    }
    r[0] = 0x02;
    switch (cmd) {
      case 0x0081:
        set([1, 3]);
        break;
      case 0x0780:
        set([0, 128]);
        break;
      case 0x0784:
        set([0, 1]);
        break;
      case 0x0485:
        set([
          a[0],
          this.dpi[0] >> 8,
          this.dpi[0] & 0xff,
          this.dpi[1] >> 8,
          this.dpi[1] & 0xff,
        ]);
        break;
      case 0x0405:
        if (!this.ignoreDpi)
          this.dpi = [(a[1] << 8) | a[2], (a[3] << 8) | a[4]];
        break;
      case 0x00c0:
        set([0, this.rate]);
        break;
      case 0x0040:
        this.rate = a[1];
        break;
      case 0x0783:
        set([this.idle >> 8, this.idle & 0xff]);
        break;
      case 0x0703:
        this.idle = (a[0] << 8) | a[1];
        break;
      case 0x0781:
        set([this.low]);
        break;
      case 0x0701:
        this.low = a[0];
        break;
      case 0x0f84:
        if (a[1] !== 0x04) r[0] = 0x05;
        else set([a[0], a[1], this.logo]);
        break;
      case 0x0f04:
        if (a[1] === 0x04) this.logo = a[2];
        break;
      case 0x0f02:
        break;
      default:
        r[0] = 0x05;
    }
    return new DataView(r.buffer);
  }
}
const hid = (m: Mouse) => m as unknown as RazerHid;
const fast = (m: Mouse) => new RazerSession(hid(m), async () => {});

it("finds the transaction id, waits out 'busy' and reads what the mouse supports", async () => {
  const m = new Mouse();
  const session = fast(m);
  const s = await readRazer(hid(m), session);
  expect(session.tid).toBe(0x3f);
  expect(m.sent[0][1]).toBe(0x1f); // tried first, never answered
  expect(s).toMatchObject({
    firmware: "v1.3",
    battery: { percent: 50, charging: true },
    dpi: { x: 1600, y: 1600 },
    rate: { hz: 1000, hyper: true },
    idle: 300,
    lowBattery: 0x1a,
  });
  expect(s.leds).toEqual([{ id: 0x04, name: "Logo", brightness: 200 }]);
  expect(m.opened).toBe(false);
});
it("applies DPI, HyperPolling rate, sleep, warning level and brightness with read back", async () => {
  const m = new Mouse();
  let s = await applyRazer(hid(m), { kind: "dpi", x: 3200, y: 2400 }, fast(m));
  expect(s.dpi).toEqual({ x: 3200, y: 2400 });
  const dpiWrite = m.sent.find((p) => p[6] === 0x04 && p[7] === 0x05)!;
  expect(dpiWrite.slice(5, 15)).toEqual([
    7, 0x04, 0x05, 1, 0x0c, 0x80, 0x09, 0x60, 0, 0,
  ]);
  s = await applyRazer(hid(m), { kind: "rate", hz: 4000 }, fast(m));
  expect(s.rate?.hz).toBe(4000);
  expect(m.rate).toBe(0x02);
  expect(
    (await applyRazer(hid(m), { kind: "idle", seconds: 600 }, fast(m))).idle,
  ).toBe(600);
  expect(
    (await applyRazer(hid(m), { kind: "lowBattery", value: 0x30 }, fast(m)))
      .lowBattery,
  ).toBe(0x30);
  s = await applyRazer(
    hid(m),
    { kind: "brightness", led: 0x04, value: 64 },
    fast(m),
  );
  expect(s.leds[0].brightness).toBe(64);
});
it("refuses lights and values the device does not have, and unconfirmed writes", async () => {
  const m = new Mouse();
  await expect(
    applyRazer(hid(m), { kind: "brightness", led: 0x01, value: 10 }, fast(m)),
  ).rejects.toThrow("not on the device");
  await expect(
    applyRazer(hid(m), { kind: "rate", hz: 3000 }, fast(m)),
  ).rejects.toThrow("not offered");
  m.ignoreDpi = true;
  await expect(
    applyRazer(hid(m), { kind: "dpi", x: 800, y: 800 }, fast(m)),
  ).rejects.toThrow("did not confirm");
});
it("sends a static colour with OpenRazer's byte layout", async () => {
  const m = new Mouse();
  await sendRazerEffect(
    hid(m),
    [{ kind: "static", led: 0x04, rgb: [0, 255, 0] }],
    fast(m),
  );
  const p = m.sent.find((x) => x[6] === 0x0f && x[7] === 0x02)!;
  expect(p.slice(5, 17)).toEqual([
    0x09, 0x0f, 0x02, 1, 0x04, 1, 0, 0, 1, 0, 255, 0,
  ]);
});

/**
 * Viper Ultimate as OpenRazer (d2ef627) talks to it: settings answer only to
 * transaction id 0xFF, lighting only to 0x3F; nothing else is ever sent.
 */
class ViperUltimate extends Mouse {
  productId = 0x007b;
  productName = "Razer Viper Ultimate Dongle";
  busyOnce = false;
  live = [800, 800];
  active = 2;
  stages = [
    [400, 400],
    [800, 800],
    [1600, 1600],
  ];
  classic = 1;
  dropStage = false;
  override async receiveFeatureReport() {
    const q = this.last;
    const r = q.slice();
    const a = q.slice(8);
    const cmd = (q[6] << 8) | q[7];
    if (q[1] !== (q[6] === 0x0f ? 0x3f : 0xff)) {
      r[0] = 0x00;
      return new DataView(r.buffer);
    }
    r[0] = 0x02;
    const be = (v: number) => [v >> 8, v & 0xff];
    if (cmd === 0x0081) r.set([1, 6], 8);
    else if (cmd === 0x0780) r.set([0, 204], 8);
    else if (cmd === 0x0784) r.set([0, 0], 8);
    else if (cmd === 0x0485) {
      expect(a[0]).toBe(0); // live value
      r.set([0, ...be(this.live[0]), ...be(this.live[1])], 8);
    } else if (cmd === 0x0405)
      this.live = [(a[1] << 8) | a[2], (a[3] << 8) | a[4]];
    else if (cmd === 0x0486)
      r.set(
        [
          1,
          this.active,
          this.stages.length,
          ...this.stages.flatMap((d, i) => [
            i + 1,
            ...be(d[0]),
            ...be(d[1]),
            0,
            0,
          ]),
        ],
        8,
      );
    else if (cmd === 0x0406) {
      this.active = a[1];
      this.stages = Array.from({ length: a[2] }, (_, i) => {
        const o = 4 + i * 7;
        return [(a[o] << 8) | a[o + 1], (a[o + 2] << 8) | a[o + 3]];
      });
      if (this.dropStage) this.stages.pop();
    } else if (cmd === 0x0085) r[8] = this.classic;
    else if (cmd === 0x0005) this.classic = a[0];
    else if (cmd === 0x0783) r.set(be(this.idle), 8);
    else if (cmd === 0x0781) r[8] = 0x26;
    else if (cmd === 0x0f84) {
      expect(a[1]).toBe(0x04);
      r[10] = this.logo;
    } else if (![0x0f02, 0x0310, 0x0301].includes(cmd))
      throw new Error(`not a Viper Ultimate command: ${cmd.toString(16)}`);
    return new DataView(r.buffer);
  }
}

it("Viper Ultimate: separate ids for settings and lighting, its own stages, no other commands", async () => {
  const m = new ViperUltimate();
  const waits: number[] = [];
  const s = await readRazer(
    hid(m),
    new RazerSession(hid(m), async (ms) => void waits.push(ms)),
  );
  expect(s).toMatchObject({
    firmware: "v1.6",
    battery: { percent: 80, charging: false },
    dpi: { x: 800, y: 800 },
    stages: {
      active: 2,
      list: [
        { x: 400, y: 400 },
        { x: 800, y: 800 },
        { x: 1600, y: 1600 },
      ],
    },
    rate: { hz: 1000, choices: [125, 500, 1000], hyper: false },
    idle: 300,
    lowBattery: 0x26,
    leds: [{ id: 0x04, name: "Logo", brightness: 200 }],
  });
  expect(s.model).toMatchObject({ dpiMax: 20000, dock: true });
  expect(waits.every((ms) => ms === 60)).toBe(true); // every first reply counted
  expect(waits).toHaveLength(m.sent.length);
  const wired = new ViperUltimate();
  wired.productId = 0x007a;
  expect((await readRazer(hid(wired), fast(wired))).model?.dock).toBe(false);
});
it("Viper Ultimate: writes the DPI stage table once with OpenRazer's layout and reads it back", async () => {
  const m = new ViperUltimate();
  const list = [
    { x: 800, y: 800 },
    { x: 20000, y: 1600 },
  ];
  const s = await applyRazer(
    hid(m),
    { kind: "stages", active: 1, list },
    fast(m),
  );
  expect(s.stages).toEqual({ active: 1, list });
  const writes = m.sent.filter((p) => p[6] === 0x04 && p[7] === 0x06);
  expect(writes).toHaveLength(1);
  expect(writes[0].slice(1, 26)).toEqual([
    0xff, 0, 0, 0, 0x26, 0x04, 0x06, 1, 1, 2, 0, 0x03, 0x20, 0x03, 0x20, 0, 0,
    1, 0x4e, 0x20, 0x06, 0x40, 0, 0, 0,
  ]);
  m.dropStage = true;
  await expect(
    applyRazer(hid(m), { kind: "stages", active: 1, list }, fast(m)),
  ).rejects.toThrow("did not confirm");
});
it("Viper Ultimate: refuses values outside its range without writing", async () => {
  const m = new ViperUltimate();
  const one = { x: 800, y: 800 };
  const refuse = (change: Parameters<typeof applyRazer>[1], why: string) =>
    expect(applyRazer(hid(m), change, fast(m))).rejects.toThrow(why);
  await refuse({ kind: "dpi", x: 20050, y: 800 }, "100 to 20,000");
  await refuse({ kind: "stages", active: 3, list: [one] }, "active one");
  await refuse({ kind: "stages", active: 1, list: [] }, "1 to 5");
  await refuse(
    { kind: "stages", active: 1, list: Array(6).fill(one) },
    "1 to 5",
  );
  await refuse({ kind: "rate", hz: 8000 }, "not offered");
  expect(m.sent.filter((p) => !(p[7] & 0x80))).toEqual([]);
  // Other Razer mice are not offered what is only known for this one.
  const other = new Mouse();
  await expect(
    applyRazer(
      hid(other),
      { kind: "stages", active: 1, list: [one] },
      fast(other),
    ),
  ).rejects.toThrow("No DPI stages");
  await expect(
    sendRazerEffect(hid(other), [{ kind: "dock", rgb: null }], fast(other)),
  ).rejects.toThrow("No charging dock");
});
it("Viper Ultimate: logo effects and the dock light use OpenRazer's bytes and ids", async () => {
  const m = new ViperUltimate();
  await sendRazerEffect(
    hid(m),
    [
      { kind: "reactive", led: 0x04, speed: 3, rgb: [1, 2, 3] },
      { kind: "breathing", led: 0x04, colors: [] },
      { kind: "breathing", led: 0x04, colors: [[1, 2, 3]] },
      {
        kind: "breathing",
        led: 0x04,
        colors: [
          [1, 2, 3],
          [4, 5, 6],
        ],
      },
      { kind: "dock", rgb: [7, 8, 9] },
      { kind: "dock", rgb: null },
    ],
    fast(m),
  );
  const sent = m.sent.slice(1).map((p) => [p[1], ...p.slice(5, 8 + p[5])]);
  expect(sent).toEqual([
    [0x3f, 0x09, 0x0f, 0x02, 1, 4, 5, 0, 3, 1, 1, 2, 3],
    [0x3f, 0x06, 0x0f, 0x02, 1, 4, 2, 0, 0, 0],
    [0x3f, 0x09, 0x0f, 0x02, 1, 4, 2, 1, 0, 1, 1, 2, 3],
    [0x3f, 0x0c, 0x0f, 0x02, 1, 4, 2, 2, 0, 2, 1, 2, 3, 4, 5, 6],
    [0xff, 0x01, 0x03, 0x10, 1],
    [0xff, 0x05, 0x03, 0x01, 0, 3, 7, 8, 9],
    [0xff, 0x01, 0x03, 0x10, 0],
  ]);
  await expect(
    sendRazerEffect(
      hid(m),
      [{ kind: "reactive", led: 0x04, speed: 5, rgb: [0, 0, 0] }],
      fast(m),
    ),
  ).rejects.toThrow("1 to 4");
});
