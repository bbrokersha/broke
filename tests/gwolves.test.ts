import { expect, it } from "vitest";
import {
  applyGWolves,
  gwolvesRow,
  isGWolves,
  readGWolves,
  type GWolvesChange,
  type GWolvesHid,
} from "@/services/hardware/gwolves";

type Listener = (e: { reportId: number; data: DataView }) => void;

/** An emulated G-Wolves: memory behind 16-byte report 8 commands. */
class GwMouse {
  opened = false;
  vendorId = 0x33e4;
  productName = "mouse";
  collections = [{ outputReports: [{ reportId: 8 }] }];
  memory = new Uint8Array(0x1c00);
  writes: number[][] = [];
  mid = 9;
  cap4k = 0;
  silent = false;
  ignoreWrites = false;
  private listeners = new Set<Listener>();
  constructor(
    public productId = 0x3854,
    sensor: "3950" | "3955" = "3955",
  ) {
    const pair = (a: number, v: number) => this.memory.set([v, 85 - v], a);
    pair(0, 1); // 1000 Hz
    pair(2, 2);
    pair(4, 1);
    pair(10, 1);
    pair(171, 1);
    pair(173, 60);
    pair(175, 0);
    pair(177, 0);
    pair(225, 0);
    [400, 800].forEach((d, i) =>
      this.memory.set(
        gwolvesRow(sensor, d),
        sensor === "3955" ? 0x1b00 + 6 * i : 12 + 4 * i,
      ),
    );
  }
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
  async sendReport(id: number, p: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(8);
    expect(p).toHaveLength(16);
    expect((8 + p.reduce((a, b) => a + b, 0)) & 255).toBe(85);
    if (this.silent) return;
    const [command, , hi, lo, length] = p;
    const address = (hi << 8) | lo;
    const r = new Uint8Array(16);
    r.set(p.slice(0, 5));
    if (command === 7) {
      this.writes.push([address, ...p.slice(5, 5 + length)]);
      if (!this.ignoreWrites) this.memory.set(p.slice(5, 5 + length), address);
    }
    if (command === 8) r.set(this.memory.slice(address, address + length), 5);
    if (command === 18) r.set([1, 5], 5);
    if (command === 14) r[5] = 0;
    if (command === 4) r.set([66, 1], 5);
    if (command === 1) r.set([this.mid, this.cap4k], 10);
    queueMicrotask(() => {
      for (const l of this.listeners) {
        // A notification first: it must not be taken as the reply.
        l({ reportId: 8, data: new DataView(Uint8Array.of(10).buffer) });
        l({ reportId: 8, data: new DataView(r.buffer) });
      }
    });
  }
}
const hid = (m: GwMouse) => m as unknown as GWolvesHid;

it("knows the cable and receiver ids", () => {
  expect(isGWolves({ vendorId: 0x33e4, productId: 0x3854 })).toBe(true);
  expect(isGWolves({ vendorId: 0x33e4, productId: 0x5418 })).toBe(true);
  expect(isGWolves({ vendorId: 0x33e4, productId: 1 })).toBe(false);
});

it("asks a receiver which mouse it has and reads without writing", async () => {
  const m = new GwMouse();
  const s = await readGWolves(hid(m), 5);
  expect(s).toMatchObject({
    model: { name: "Fenrir Pro", sensor: "3955" },
    firmware: "1.05",
    profile: 1,
    battery: { percent: 66, charging: true },
    hertz: 1000,
    active: 2,
    lod: 0.7,
    motionSync: true,
    angleSnap: false,
    sleep: 600,
  });
  expect(s.stages.map((d) => d.x)).toEqual([400, 800]);
  expect(s.rates).toContain(8000);
  expect(m.writes).toEqual([]);
  expect(m.opened).toBe(false);
  m.cap4k = 1;
  expect((await readGWolves(hid(m), 5)).rates).not.toContain(8000);
  m.mid = 99;
  await expect(readGWolves(hid(m), 5)).rejects.toThrow("does not know");
});

it("writes one setting and reads it back, in each sensor's format", async () => {
  const m = new GwMouse();
  const cases: [GWolvesChange, number[]][] = [
    [{ kind: "hertz", value: 8000 }, [0, 0x40, 21]],
    [{ kind: "active", value: 1 }, [4, 0, 85]],
    [{ kind: "lod", value: 1.4 }, [10, 4, 81]],
    [{ kind: "motionSync", value: false }, [171, 0, 85]],
    [{ kind: "angleSnap", value: true }, [175, 1, 84]],
    [{ kind: "ripple", value: true }, [177, 1, 84]],
    [{ kind: "competitive", value: true }, [225, 1, 84]],
    [{ kind: "sleep", value: 1800 }, [173, 180, 161]],
    [
      { kind: "dpi", stage: 2, value: 1601 },
      [0x1b06, ...gwolvesRow("3955", 1601)],
    ],
  ];
  for (const [change, bytes] of cases) {
    m.writes = [];
    await applyGWolves(hid(m), change, 5);
    expect(m.writes).toEqual([bytes]);
  }
  const old = new GwMouse(0x5418, "3950");
  const s = await applyGWolves(
    hid(old),
    { kind: "dpi", stage: 1, value: 26000 },
    5,
  );
  expect(s.model.name).toBe("HTS Plus");
  expect(s.stages[0]).toEqual({ x: 26000, y: 26000 });
  expect(old.writes).toEqual([[12, 7, 7, 0x88, (85 - 7 - 7 - 0x88) & 255]]);
});

it("refuses bad values and reports silence or an unconfirmed write", async () => {
  const m = new GwMouse(0x5418, "3950");
  await expect(
    applyGWolves(hid(m), { kind: "dpi", stage: 1, value: 801 }, 5),
  ).rejects.toThrow("step");
  await expect(
    applyGWolves(hid(m), { kind: "lod", value: 1.4 }, 5),
  ).rejects.toThrow("not offered");
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyGWolves(hid(m), { kind: "ripple", value: true }, 5),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(1);
  m.silent = true;
  await expect(readGWolves(hid(m), 5)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});
