import { describe, expect, it } from "vitest";
import {
  amketteFrame,
  applyAmkette,
  isAmkette,
  readAmkette,
  type AmketteHid,
} from "@/services/hardware/amkette";

type Listener = (e: { reportId: number; data: DataView }) => void;

/**
 * An XS Flow 2 Speed as OpenMouse (7b3b657, docs/amkette-xs-flow-testing.md)
 * recorded it: a read of feature report 5 makes it send status on input
 * report 4; commands go to feature report 6, whose read-back is `06 01` once
 * accepted (late over the receiver).
 */
class XsSpeed {
  vendorId = 0x04f3;
  opened = false;
  productName = "XS Speed";
  collections = [{ usagePage: 0x0a, usage: 0x00 }];
  status = [1, 2, 1, 100, 2, 0, 0, 1, 0x20];
  frames: number[][] = [];
  /** Acknowledgement reads that still answer 0 after a command. */
  lag = 0;
  /** Accept commands without applying them. */
  ignore = false;
  private pendingLag = 0;
  private listeners = new Set<Listener>();
  constructor(public productId = 0x026e) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  addEventListener(_: string, l: Listener) {
    this.listeners.add(l);
  }
  removeEventListener(_: string, l: Listener) {
    this.listeners.delete(l);
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    expect(id).toBe(6);
    expect(p).toHaveLength(31);
    const b = [...p];
    const sum = [...b.slice(0, 3), ...b.slice(4)].reduce((a, x) => a + x, 6);
    expect(b[3]).toBe(sum & 255);
    // Only polling and lighting; never DPI tables, buttons or reset.
    expect([4, 6]).toContain(b[0]);
    this.frames.push(b);
    this.pendingLag = this.lag;
    if (this.ignore) return;
    if (b[0] === 4) this.status[2] = b[4];
    if (b[0] === 6) this.status[5] = b[5];
  }
  async receiveFeatureReport(id: number) {
    if (id === 5) {
      queueMicrotask(() => {
        const d = new Uint8Array(this.status);
        for (const l of [...this.listeners])
          l({ reportId: 4, data: new DataView(d.buffer) });
      });
      return new DataView(
        Uint8Array.from([5, 0x31, 0x30, 0x31, 0x30, 1, 1]).buffer,
      );
    }
    expect(id).toBe(6);
    const ok = this.pendingLag-- > 0 ? 0 : 1;
    return new DataView(Uint8Array.from([6, ok]).buffer);
  }
}
const hid = (m: XsSpeed) => m as unknown as AmketteHid;

describe("Amkette XS Flow", () => {
  it("claims the cable and receiver ids", () => {
    expect(isAmkette({ vendorId: 0x04f3, productId: 0x026e })).toBe(true);
    expect(isAmkette({ vendorId: 0x04f3, productId: 0x026f })).toBe(true);
    expect(isAmkette({ vendorId: 0x04f3, productId: 0x026d })).toBe(false);
  });

  it("frames commands byte for byte as the mouse echoed them", () => {
    // Lift-off frames the mouse echoed over Bluetooth in OpenMouse's notes:
    // `05 71 01 64 01` (1 mm) and `05 72 01 66 02` (2 mm), 0xFF padding.
    for (const [seq, mm, sum] of [
      [0x71, 1, 0x64],
      [0x72, 2, 0x66],
    ]) {
      const f = amketteFrame(5, seq, [mm]);
      expect([...f.slice(0, 5)]).toEqual([5, seq, 1, sum, mm]);
      expect(f.slice(5).every((b) => b === 0xff)).toBe(true);
    }
  });

  it("reads status after asking for it, without writing", async () => {
    const m = new XsSpeed();
    expect(await readAmkette(hid(m), 0)).toMatchObject({
      model: "XS Flow 2 Speed",
      linked: true,
      stage: 2,
      hertz: 1000,
      battery: 100,
      full: true,
      effect: "Off",
      rates: [125, 250, 500, 1000],
    });
    expect(m.frames).toHaveLength(0);
    expect(m.opened).toBe(false);
  });

  it("writes polling over the cable and confirms it by fresh status", async () => {
    const m = new XsSpeed();
    const s = await applyAmkette(hid(m), { kind: "hertz", value: 500 }, 0);
    expect(s.hertz).toBe(500);
    expect(m.frames[0].slice(0, 5)).toEqual([4, 1, 1, expect.any(Number), 2]);
  });

  it("waits for a late acknowledgement instead of re-sending", async () => {
    const m = new XsSpeed(0x026f);
    m.lag = 2;
    const s = await applyAmkette(
      hid(m),
      { kind: "light", effect: "Breathe", brightness: 4, speed: 2 },
      0,
    );
    expect(s.effect).toBe("Breathe");
    expect(m.frames).toHaveLength(1);
    expect(m.frames[0].slice(4, 8)).toEqual([0xff, 2, 2, 0]);
  });

  it("sends Steady brightness in the high nibble", async () => {
    const m = new XsSpeed();
    await applyAmkette(
      hid(m),
      { kind: "light", effect: "Steady", brightness: 1, speed: 3 },
      0,
    );
    expect(m.frames[0].slice(4, 8)).toEqual([0xff, 3, 0x10, 0]);
  });

  it("refuses polling over the receiver, a sleeping mouse and an unconfirmed change", async () => {
    const receiver = new XsSpeed(0x026f);
    await expect(
      applyAmkette(hid(receiver), { kind: "hertz", value: 500 }, 0),
    ).rejects.toThrow("over the cable");
    receiver.status[0] = 0;
    await expect(
      applyAmkette(
        hid(receiver),
        { kind: "light", effect: "Off", brightness: 1, speed: 1 },
        0,
      ),
    ).rejects.toThrow("asleep");
    expect(receiver.frames).toHaveLength(0);
    const m = new XsSpeed();
    m.ignore = true;
    await expect(
      applyAmkette(hid(m), { kind: "hertz", value: 125 }, 0),
    ).rejects.toThrow("did not confirm");
    await expect(
      applyAmkette(hid(new XsSpeed()), { kind: "hertz", value: 2000 }, 0),
    ).rejects.toThrow("listed polling rates");
  });

  it("offers no lighting on the XS Natural Plus", async () => {
    const m = new XsSpeed();
    m.productName = "XS Natural+";
    expect((await readAmkette(hid(m), 0)).lighting).toBe(false);
    await expect(
      applyAmkette(
        hid(m),
        { kind: "light", effect: "Steady", brightness: 2, speed: 1 },
        0,
      ),
    ).rejects.toThrow("no lighting");
  });
});
