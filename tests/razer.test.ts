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
