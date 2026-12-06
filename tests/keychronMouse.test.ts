import { expect, it } from "vitest";
import {
  applyKeychronMouse,
  keychronModelFor,
  readKeychronMouse,
  type KeychronChange,
  type KeychronHid,
} from "@/services/hardware/keychronMouse";

type Listener = (e: { reportId: number; data: DataView }) => void;

/** An emulated Keychron M6 8K by cable. */
class Mouse {
  opened = false;
  vendorId = 0x3434;
  productId = 0xd049;
  collections = [{ usagePage: 0xffc1, outputReports: [{ reportId: 0xb3 }] }];
  status = new Array<number>(63).fill(0);
  features = [0, 0, 0, 0];
  writes: number[][] = [];
  refuse = false;
  ignore = false;
  silent = false;
  private listeners = new Set<Listener>();
  constructor() {
    const s = this.status;
    s[0] = 0x06;
    s.splice(2, 3, 0x21, 0, 0); // gear 2, DPI stage 2 (zero-based 1)
    [400, 800, 1600, 3200, 6400].forEach((d, i) =>
      s.splice(5 + i * 2, 2, d & 255, d >> 8),
    );
    s[15] = 0x51; // 1 mm, motion sync, reversed scroll
    s[16] = 4;
    s[17] = 4;
    s[19] = 0x80 | 66;
    s.splice(43, 7, 0, 1, 2, 3, 4, 5, 6);
    s[52] = 1;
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
  private answer(reportId: number, bytes: number[]) {
    queueMicrotask(() => {
      for (const l of this.listeners)
        l({ reportId, data: new DataView(Uint8Array.from(bytes).buffer) });
    });
  }
  async sendReport(id: number, p: Uint8Array) {
    expect(this.opened).toBe(true);
    expect(p).toHaveLength(id === 0xb3 ? 63 : 20);
    if (this.silent) return;
    if (id === 0xb3) return this.answer(0xb4, this.status);
    expect(id).toBe(0xb5);
    if (p[0] === 0x02) {
      const v = new Array<number>(20).fill(0);
      v[0] = 0x02;
      v[1] = 6;
      v.splice(11, 3, this.features[0], this.features[1], this.features[2]);
      v[15] = this.features[3];
      return this.answer(0xb6, v);
    }
    this.writes.push([...p]);
    if (!this.ignore && !this.refuse) this.store(p);
    this.answer(0xb6, [0xe4, this.refuse ? 2 : 0, p[0]]);
  }
  private store(p: Uint8Array) {
    const s = this.status;
    if (p[0] === 0x40) {
      s[2] = (s[2] & 0xf0) | p[1];
      s.splice(5, 10, ...p.slice(4, 14));
    }
    if (p[0] === 0x41) s[2] = (p[1] << 4) | (s[2] & 15);
    if (p[0] === 0x42)
      s[15] =
        p[1] |
        (p[2] === 1 ? 4 : 0) |
        (p[4] === 1 ? 16 : 0) |
        (p[6] === 2 ? 64 : 0);
    if (p[0] === 0x43) s[17] = p[1];
  }
}
const hid = (m: Mouse) => m as unknown as KeychronHid;

it("claims listed cable ids only", () => {
  expect(keychronModelFor({ vendorId: 0x3434, productId: 0xd049 })?.name).toBe(
    "Keychron M6 8K",
  );
  // The Link-KM receiver is not claimed.
  expect(keychronModelFor({ vendorId: 0x3434, productId: 0xd029 })).toBeNull();
});

it("reads without writing", async () => {
  const m = new Mouse();
  expect(await readKeychronMouse(hid(m), 5)).toMatchObject({
    model: { name: "Keychron M6 8K" },
    battery: { percent: 66, charging: true },
    dpi: { stages: [400, 800, 1600, 3200], active: 2 },
    polling: { rates: [125, 500, 1000, 2000, 4000, 8000], hertz: 1000 },
    lod: 1,
    motionSync: true,
    ripple: false,
    debounce: 4,
  });
  expect(m.writes).toEqual([]);
  expect(m.opened).toBe(false);
});

it("writes one packet that keeps the other values", async () => {
  const cases: [KeychronChange, number[]][] = [
    [{ kind: "hertz", value: 8000 }, [0x41, 5, 5, 0, 1, 2, 3, 4, 5, 6]],
    [{ kind: "debounce", value: 9 }, [0x43, 9]],
    [{ kind: "ripple", value: true }, [0x42, 1, 1, 0, 1, 0, 2, 0, 2, 0]],
    [{ kind: "motionSync", value: false }, [0x42, 1, 2, 0, 2, 0, 2, 0, 2, 0]],
    [{ kind: "lod", value: 0.7 }, [0x42, 3, 2, 0, 1, 0, 2, 0, 2, 0]],
    // All five stored stages go back, including the disabled fifth.
    [
      { kind: "dpi", stage: 1, value: 450 },
      [0x40, 1, 1, 1, 194, 1, 32, 3, 64, 6, 128, 12, 0, 25, 4],
    ],
    [
      { kind: "active", value: 3 },
      [0x40, 2, 2, 2, 144, 1, 32, 3, 64, 6, 128, 12, 0, 25, 4],
    ],
  ];
  for (const [change, bytes] of cases) {
    const m = new Mouse();
    await applyKeychronMouse(hid(m), change, 5);
    expect(m.writes).toHaveLength(1);
    expect(m.writes[0].slice(0, bytes.length)).toEqual(bytes);
  }
});

it("leaves separately stored DPI and polling alone", async () => {
  const m = new Mouse();
  m.features = [0, 0, 3, 0];
  expect(await readKeychronMouse(hid(m), 5)).toMatchObject({
    dpi: null,
    polling: null,
  });
  await expect(
    applyKeychronMouse(hid(m), { kind: "hertz", value: 500 }, 5),
  ).rejects.toThrow("Launcher");
  expect(m.writes).toEqual([]);
});

it("reports bad values, refusals and silence", async () => {
  const m = new Mouse();
  await expect(
    applyKeychronMouse(hid(m), { kind: "dpi", stage: 1, value: 425 }, 5),
  ).rejects.toThrow("steps of 50");
  expect(m.writes).toEqual([]);
  m.refuse = true;
  await expect(
    applyKeychronMouse(hid(m), { kind: "debounce", value: 2 }, 5),
  ).rejects.toThrow("refused");
  m.refuse = false;
  m.ignore = true;
  await expect(
    applyKeychronMouse(hid(m), { kind: "debounce", value: 2 }, 5),
  ).rejects.toThrow("did not confirm");
  expect(m.writes).toHaveLength(2);
  m.silent = true;
  await expect(readKeychronMouse(hid(m), 5)).rejects.toThrow("did not answer");
  expect(m.opened).toBe(false);
});
