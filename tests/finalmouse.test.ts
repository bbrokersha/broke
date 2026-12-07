import { expect, it } from "vitest";
import {
  applyFinalmouse,
  finalmouseModelFor,
  readFinalmouse,
  type FinalmouseChange,
  type FinalmouseHid,
} from "@/services/hardware/finalmouse";

type Listener = (e: { reportId: number; data: DataView }) => void;

/** An emulated Finalmouse: answers output reports with input reports. */
class Fm {
  opened = false;
  vendorId = 0x361d;
  productName = "mouse";
  collections = [{ usagePage: 0xff00, usage: 1 }];
  values: Record<number, number[]> = {
    16: [0x20, 0x03], // 800 DPI
    17: [0xe8, 0x03], // 1000 Hz
    18: [1],
    21: [1],
    38: [73, 0x10, 0x0f],
    12: [0x31, 0x2e, 0x32, 0],
  };
  writes: number[][] = [];
  silent = false;
  ignoreWrites = false;
  private listeners = new Set<Listener>();
  constructor(public productId = 0x100) {}
  get ulx() {
    return this.productId === 0x100;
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
  async sendReport(id: number, f: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(id).toBe(this.ulx ? 4 : 1);
    expect(f).toHaveLength(63);
    const [size, op, n] = f;
    expect(size).toBe(2 + n);
    const command = op & 127;
    if (n) {
      this.writes.push([command, ...f.slice(3, 3 + n)]);
      // A profile write carries the index; the roster keeps its count.
      if (!this.ignoreWrites)
        this.values[command] =
          command === 57
            ? [f[3], this.values[57]?.[1] ?? 1]
            : [...f.slice(3, 3 + n)];
      return;
    }
    // The Ultralight X reads DPI and polling with commands 3 and 4.
    if (this.ulx) expect([16, 17]).not.toContain(command);
    const key = command === 3 ? 16 : command === 4 ? 17 : command;
    const value = this.values[key];
    if (this.silent || !value) return;
    const data = Uint8Array.from([
      2 + value.length,
      0x80 | command,
      value.length,
      ...value,
    ]);
    queueMicrotask(() => {
      for (const l of this.listeners)
        l({
          reportId: this.ulx ? 5 : 2,
          data: new DataView(data.buffer),
        });
    });
  }
}
const hid = (m: Fm) => m as unknown as FinalmouseHid;

it("knows the Ultralight X and Starlight X ids", () => {
  const id = (productId: number) =>
    finalmouseModelFor({ vendorId: 0x361d, productId })?.name;
  expect(id(0x100)).toBe("Ultralight X");
  expect(id(0x311)).toBe("Starlight X");
  expect(id(0x101)).toBeUndefined(); // bootloader-side id
});

it("reads without writing; the Starlight X offers DPI and battery only", async () => {
  const m = new Fm();
  expect(await readFinalmouse(hid(m), 5)).toMatchObject({
    dpi: 800,
    hertz: 1000,
    motionSync: true,
    lod: 1,
    battery: 73,
    firmware: "1.2",
  });
  const star = new Fm(0x310);
  expect(await readFinalmouse(hid(star), 5)).toMatchObject({
    dpi: 800,
    hertz: null,
    motionSync: null,
    lod: null,
    battery: 73,
  });
  await expect(
    applyFinalmouse(hid(star), { kind: "hertz", value: 4000 }, 5, 0),
  ).rejects.toThrow("does not report");
  expect([...m.writes, ...star.writes]).toEqual([]);
  expect(m.opened).toBe(false);
});

it("sends one command per change and reads it back", async () => {
  const m = new Fm();
  const cases: [FinalmouseChange, number[]][] = [
    [{ kind: "dpi", value: 1600 }, [16, 0x40, 0x06]],
    [{ kind: "hertz", value: 8000 }, [17, 0x40, 0x1f]],
    [{ kind: "motionSync", value: false }, [18, 0]],
    [{ kind: "lod", value: 2 }, [21, 2]],
  ];
  for (const [change, bytes] of cases) {
    m.writes = [];
    await applyFinalmouse(hid(m), change, 5, 0);
    expect(m.writes).toEqual([bytes]);
  }
});

it("refuses bad values and reports silence or an unconfirmed write", async () => {
  const m = new Fm();
  await expect(
    applyFinalmouse(hid(m), { kind: "dpi", value: 850 }, 5, 0),
  ).rejects.toThrow("steps");
  expect(m.writes).toEqual([]);
  m.ignoreWrites = true;
  await expect(
    applyFinalmouse(hid(m), { kind: "dpi", value: 3200 }, 5, 0),
  ).rejects.toThrow("did not confirm");
  m.silent = true;
  await expect(readFinalmouse(hid(m), 5)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});

it("sets Starlight X lift-off and profile, and reads the signal", async () => {
  const star = new Fm(0x300);
  star.values[25] = [2]; // 1 mm preset
  star.values[57] = [0, 3];
  star.values[13] = [0xc4]; // -60 dBm
  expect(await readFinalmouse(hid(star), 5)).toMatchObject({
    lod: 1,
    profile: { active: 0, count: 3 },
    rssi: -60,
  });
  const cases: [FinalmouseChange, number[]][] = [
    [{ kind: "lod", value: 2 }, [25, 3]],
    [{ kind: "lod", value: 1.3 }, [25, 13]],
    [{ kind: "profile", value: 2 }, [57, 2]],
  ];
  for (const [change, bytes] of cases) {
    star.writes = [];
    const after = await applyFinalmouse(hid(star), change, 5, 0);
    expect(star.writes).toEqual([bytes]);
    if (change.kind === "profile") expect(after.profile?.active).toBe(2);
    else expect(after.lod).toBe(change.value);
  }
  await expect(
    applyFinalmouse(hid(star), { kind: "profile", value: 3 }, 5, 0),
  ).rejects.toThrow("profiles");
  await expect(
    applyFinalmouse(hid(star), { kind: "lod", value: 2.5 }, 5, 0),
  ).rejects.toThrow("listed");
});
