import { expect, it } from "vitest";
import {
  KeychronSession,
  k3Variant,
  type ConfigHid,
} from "@/services/hardware/keychron";
export class KeyboardMock extends EventTarget implements ConfigHid {
  productName = "Keychron K3 Pro";
  vendorId = 0x3434;
  productId = 0x0230;
  opened = false;
  collections = [
    {
      usagePage: 0xff60,
      usage: 0x61,
      inputReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] },
      ],
      outputReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] },
      ],
    },
  ];
  packets: number[][] = [];
  map = new Map<string, number>();
  silent = false;
  ignoreWrite = false;
  version = 12;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id: number, packet: Uint8Array) {
    expect(id).toBe(0);
    expect(packet).toHaveLength(32);
    this.packets.push([...packet]);
    if (this.silent) return;
    const response = packet.slice();
    const key = [packet[1], packet[2], packet[3]].join(":");
    if (packet[0] === 1) {
      response[1] = 0;
      response[2] = this.version;
    }
    if (packet[0] === 17) response[1] = 4;
    if (packet[0] === 4) {
      const code = this.map.get(key) ?? 4;
      response[4] = code >> 8;
      response[5] = code & 255;
    }
    if (packet[0] === 5 && !this.ignoreWrite)
      this.map.set(key, packet[4] * 256 + packet[5]);
    queueMicrotask(() =>
      this.dispatchEvent(
        Object.assign(new Event("inputreport"), {
          reportId: 0,
          data: new DataView(response.buffer),
        }),
      ),
    );
  }
}
it("requires an exact USB identity and the raw configuration descriptor", async () => {
  expect(k3Variant({ vendorId: 0x05ac, productId: 0x024f })).toBeNull();
  const device = new KeyboardMock();
  device.collections = [];
  await expect(new KeychronSession(device).connect()).rejects.toThrow(
    "interface is missing",
  );
  expect(device.packets).toHaveLength(0);
});
it("reads actual keycodes; writing requires a read-before and verified readback", async () => {
  const device = new KeyboardMock();
  const session = new KeychronSession(device);
  await session.connect();
  const keys = await session.readLayer(0);
  expect(keys.length).toBe(84);
  expect(keys.every((k) => k === 4)).toBe(true);
  const count = device.packets.length;
  await expect(session.setKey(0, 0, 0, 4, 5)).resolves.toBe(5);
  expect(device.packets.slice(count).map((p) => p[0])).toEqual([4, 5, 4]);
  expect(device.packets[count + 1].slice(0, 6)).toEqual([5, 0, 0, 0, 0, 5]);
  expect((await session.readLayer(0))[0]).toBe(5);
  session.dispose();
  expect(device.opened).toBe(false);
});
it("refuses stale state, invalid positions and arbitrary firmware codes", async () => {
  const device = new KeyboardMock();
  const session = new KeychronSession(device);
  await session.connect();
  device.map.set("0:0:0", 6);
  await expect(session.setKey(0, 0, 0, 4, 5)).rejects.toThrow(
    "changed on the device",
  );
  expect(() => session.setKey(0, 9, 0, 4, 5)).toThrow("Invalid key position");
  expect(() => session.setKey(0, 0, 0, 6, 0xffff)).toThrow("supported key");
  expect(device.packets.some((p) => p[0] === 5)).toBe(false);
  session.dispose();
});
it("does not report success when firmware ignores a write", async () => {
  const device = new KeyboardMock();
  device.ignoreWrite = true;
  const session = new KeychronSession(device);
  await session.connect();
  await expect(session.setKey(0, 0, 0, 4, 5)).rejects.toThrow(
    "did not confirm",
  );
  session.dispose();
});
it("timeout closes and poisons the session so late replies cannot authorize writes", async () => {
  const device = new KeyboardMock();
  const session = new KeychronSession(device, 15);
  await session.connect();
  device.silent = true;
  await expect(session.readLayer(0)).rejects.toThrow("did not respond");
  expect(device.opened).toBe(false);
  await expect(session.setKey(0, 0, 0, 4, 5)).rejects.toThrow("Reconnect");
  expect(device.packets.some((p) => p[0] === 5)).toBe(false);
});
it("rejects unknown protocol versions and cancels pending reads on dispose", async () => {
  const device = new KeyboardMock();
  device.version = 99;
  const session = new KeychronSession(device);
  await expect(session.connect()).rejects.toThrow("not been validated");
  expect(device.opened).toBe(false);
  const good = new KeyboardMock();
  const next = new KeychronSession(good);
  await next.connect();
  good.silent = true;
  const read = next.readLayer(0);
  next.dispose();
  await expect(read).rejects.toThrow("closed");
});

it("reports uncertain state when a write takes effect but its reply is lost", async () => {
  const device = new KeyboardMock();
  const send = device.sendReport.bind(device);
  device.sendReport = async (id, packet) => {
    if (packet[0] === 5) {
      device.map.set(
        [packet[1], packet[2], packet[3]].join(":"),
        packet[4] * 256 + packet[5],
      );
      return;
    }
    await send(id, packet);
  };
  const session = new KeychronSession(device, 15);
  await session.connect();
  await expect(session.setKey(0, 0, 0, 4, 5)).rejects.toThrow(
    "may already have changed",
  );
  expect(device.map.get("0:0:0")).toBe(5);
  expect(device.opened).toBe(false);
  await expect(session.readLayer(0)).rejects.toThrow("Reconnect");
});

it("ignores a late send rejection belonging to an already answered command", async () => {
  const device = new KeyboardMock();
  const send = device.sendReport.bind(device);
  let rejectOld: (error: Error) => void = () => {};
  device.sendReport = async (id, packet) => {
    await send(id, packet);
    if (packet[0] === 1)
      await new Promise<void>((_, reject) => {
        rejectOld = reject;
      });
  };
  const session = new KeychronSession(device);
  await session.connect();
  rejectOld(new Error("late transport rejection"));
  expect(await session.readLayer(0)).toHaveLength(84);
  expect(device.opened).toBe(true);
  session.dispose();
});

it("a cancelled pending open cannot close a newer session or send commands", async () => {
  const device = new KeyboardMock();
  const normalOpen = device.open.bind(device);
  let finish = () => {};
  device.open = () =>
    new Promise<void>((resolve) => {
      finish = () => {
        device.opened = true;
        resolve();
      };
    });
  const first = new KeychronSession(device);
  const pending = first.connect();
  first.dispose();
  await expect(new KeychronSession(device).connect()).rejects.toThrow("busy");
  finish();
  await expect(pending).rejects.toThrow("cancelled");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(device.opened).toBe(false);
  expect(device.packets).toHaveLength(0);
  device.open = normalOpen;
  const next = new KeychronSession(device);
  await next.connect();
  expect(device.opened).toBe(true);
  expect(await next.readLayer(0)).toHaveLength(84);
  next.dispose();
});
it("times out a pending keyboard open and closes it if it resolves late", async () => {
  const device = new KeyboardMock();
  let finish = () => {};
  device.open = () =>
    new Promise<void>((resolve) => {
      finish = () => {
        device.opened = true;
        resolve();
      };
    });
  const session = new KeychronSession(device, 15);
  await expect(session.connect()).rejects.toThrow(
    "Opening the keyboard timed out",
  );
  expect(device.packets).toHaveLength(0);
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(device.opened).toBe(false);
  expect(device.packets).toHaveLength(0);
});
it("never closes an externally owned keyboard connection", async () => {
  const device = new KeyboardMock();
  device.opened = true;
  const session = new KeychronSession(device);
  await expect(session.connect()).rejects.toThrow("busy");
  session.dispose();
  expect(device.opened).toBe(true);
  expect(device.packets).toHaveLength(0);
});
