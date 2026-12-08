import { expect, it } from "vitest";
import { RazerSession } from "@/services/hardware/razer";
import {
  applyRazerKeyboard,
  razerKeyboardModel,
  readRazerKeyboard,
} from "@/services/hardware/razerKeyboard";
import { normalizeHid } from "@/services/browser";

const key = (cls: number, id: number) => (cls << 8) | (id & 0x7f);

/**
 * A Razer keyboard as OpenRazer's razerkbd_driver.c drives it: each command
 * is processed only with the transaction id OpenRazer uses for it on this
 * model (anything else stays status 0, never processed).
 */
class Keyboard {
  vendorId = 0x1532;
  opened = false;
  collections = [
    {
      usagePage: 1,
      usage: 6,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] },
      ],
    },
  ];
  last = new Uint8Array(90);
  sent: number[][] = [];
  game = 0;
  /** brightness per "store:led" */
  bright = new Map<string, number>();
  rate = 0x08;
  keyswitch = 0x00;
  profile = 2;
  ignore = new Set<number>();
  constructor(
    public productId: number,
    public productName: string,
    public tids: Record<number, number>,
  ) {}
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(_id: number, p: Uint8Array) {
    this.sent.push([...p]);
    this.last = p.slice();
    const a = p.slice(8);
    const k = key(p[6], p[7]);
    if (this.tids[k] !== p[1] || p[7] & 0x80 || this.ignore.has(k)) return;
    if (k === key(3, 0)) this.game = a[2];
    if (k === key(0x0f, 4) || k === key(3, 3))
      this.bright.set(`${a[0]}:${a[1]}`, a[2]);
    if (k === key(0, 0x40)) this.rate = a[1];
    // Typing carries 0x14 in argument 1; gaming sends no arguments.
    if (k === key(2, 2)) this.keyswitch = a[1];
  }
  async receiveFeatureReport() {
    const q = this.last;
    const r = q.slice();
    const a = q.slice(8);
    const k = key(q[6], q[7]);
    if (this.tids[k] !== q[1]) {
      r[0] = 0x00;
      return new DataView(r.buffer);
    }
    r[0] = 0x02;
    if (q[7] & 0x80) {
      if (k === key(3, 0)) r.set([a[0], a[1], this.game], 8);
      if (k === key(0x0f, 4) || k === key(3, 3))
        r.set([a[0], a[1], this.bright.get(`${a[0]}:${a[1]}`) ?? 0], 8);
      if (k === key(0, 0x40)) r.set([0, this.rate], 8);
      if (k === key(2, 2)) r.set([0, this.keyswitch, 0, 0], 8);
      if (k === key(5, 4)) r.set([this.profile], 8);
    }
    return new DataView(r.buffer);
  }
  writes() {
    return this.sent
      .filter((p) => !(p[7] & 0x80))
      .map((p) => [p[1], p[6], p[7], ...p.slice(8, 11)]);
  }
}
const fast = (d: Keyboard) => new RazerSession(d as never, async () => {});

it("knows the popular keyboards and treats them as keyboards", () => {
  for (const [pid, name] of [
    [0x024e, "Razer BlackWidow V3"],
    [0x0287, "Razer BlackWidow V4"],
    [0x0257, "Razer Huntsman Mini"],
    [0x026c, "Razer Huntsman V2"],
    [0x02cd, "Razer Joro"],
  ] as const)
    expect(razerKeyboardModel({ vendorId: 0x1532, productId: pid })?.name).toBe(
      name,
    );
  expect(razerKeyboardModel({ vendorId: 0x1532, productId: 0x0084 })).toBe(
    null,
  );
  // Tartarus V2 is a keypad.
  expect(razerKeyboardModel({ vendorId: 0x1532, productId: 0x022b })).toBe(
    null,
  );
  const joro = new Keyboard(0x02cd, "Razer Joro", {});
  joro.collections[0].usage = 2;
  expect(razerKeyboardModel(normalizeHid(joro as never))).not.toBeNull();
});

it("BlackWidow V3: brightness with 0x3F, game mode with 0xFF, both saved", async () => {
  const d = new Keyboard(0x024e, "Razer BlackWidow V3", {
    [key(3, 0)]: 0xff,
    [key(0x0f, 4)]: 0x3f,
  });
  d.bright.set("1:5", 128);
  let s = await readRazerKeyboard(d as never, fast(d));
  expect(s).toMatchObject({
    gameMode: false,
    brightness: 128,
    hertz: null,
    keyswitch: null,
  });
  expect(d.writes()).toEqual([]);
  s = await applyRazerKeyboard(
    d as never,
    { kind: "gameMode", value: true },
    fast(d),
  );
  expect(s.gameMode).toBe(true);
  s = await applyRazerKeyboard(
    d as never,
    { kind: "brightness", value: 40 },
    fast(d),
  );
  expect(s.brightness).toBe(40);
  expect(d.writes()).toEqual([
    [0xff, 3, 0, 1, 8, 1],
    [0x3f, 0x0f, 4, 1, 5, 40],
  ]);
  expect(d.opened).toBe(false);
});

it("Huntsman V2: game mode unsaved, polling and keyswitch with 0x1F", async () => {
  const d = new Keyboard(0x026c, "Razer Huntsman V2", {
    [key(3, 0)]: 0x1f,
    [key(0x0f, 4)]: 0x1f,
    [key(0, 0x40)]: 0x1f,
    [key(2, 2)]: 0x1f,
    [key(2, 0x15)]: 0x1f,
  });
  d.keyswitch = 0x14;
  let s = await readRazerKeyboard(d as never, fast(d));
  expect(s).toMatchObject({ hertz: 1000, keyswitch: "typing" });
  await applyRazerKeyboard(
    d as never,
    { kind: "gameMode", value: true },
    fast(d),
  );
  s = await applyRazerKeyboard(
    d as never,
    { kind: "hertz", value: 8000 },
    fast(d),
  );
  expect(s.hertz).toBe(8000);
  s = await applyRazerKeyboard(
    d as never,
    { kind: "keyswitch", value: "gaming" },
    fast(d),
  );
  expect(s.keyswitch).toBe("gaming");
  const w = d.writes();
  expect(w[0]).toEqual([0x1f, 3, 0, 0, 8, 1]);
  expect(w[1]).toEqual([0x1f, 0, 0x40, 0, 0x01, 0]);
  expect(w.slice(2).map((x) => x.slice(1, 3))).toEqual([
    [2, 2],
    [2, 0x15],
  ]);
  s = await applyRazerKeyboard(
    d as never,
    { kind: "keyswitch", value: "typing" },
    fast(d),
  );
  expect(s.keyswitch).toBe("typing");
});

it("old BlackWidow Chroma uses the standard LED command", async () => {
  const d = new Keyboard(0x0203, "Razer BlackWidow Chroma", {
    [key(3, 0)]: 0xff,
    [key(3, 3)]: 0xff,
  });
  d.bright.set("1:5", 255);
  const s = await applyRazerKeyboard(
    d as never,
    { kind: "brightness", value: 100 },
    fast(d),
  );
  expect(s.brightness).toBe(100);
  expect(d.writes()).toEqual([[0xff, 3, 3, 1, 5, 100]]);
});

it("Huntsman V3 Pro TKL works on the active profile slot", async () => {
  const d = new Keyboard(0x02a7, "Razer Huntsman V3 Pro TKL", {
    [key(3, 0)]: 0xff,
    [key(0x0f, 4)]: 0x1f,
    [key(5, 4)]: 0x1f,
  });
  d.bright.set("2:5", 90);
  const s = await applyRazerKeyboard(
    d as never,
    { kind: "brightness", value: 30 },
    fast(d),
  );
  expect(s.brightness).toBe(30);
  expect(d.bright.get("2:5")).toBe(30);
  expect(d.bright.has("1:5")).toBe(false);
});

it("wireless BlackWidow V4 TKL uses 0x9F for light and polling", async () => {
  const d = new Keyboard(0x02d5, "Razer BlackWidow V4 TKL HyperSpeed", {
    [key(3, 0)]: 0xff,
    [key(0x0f, 4)]: 0x9f,
    [key(0, 0x40)]: 0x9f,
  });
  const s = await applyRazerKeyboard(
    d as never,
    { kind: "hertz", value: 500 },
    fast(d),
  );
  expect(s.hertz).toBe(500);
});

it("offers nothing it cannot read back, and refuses before writing", async () => {
  const d = new Keyboard(0x02a6, "Razer Huntsman V3 Pro", {
    [key(3, 0)]: 0xff,
  });
  const s = await readRazerKeyboard(d as never, fast(d));
  expect(s).toMatchObject({ brightness: null, hertz: null, keyswitch: null });
  for (const change of [
    { kind: "brightness", value: 10 },
    { kind: "hertz", value: 1000 },
    { kind: "keyswitch", value: "gaming" },
  ] as const)
    await expect(
      applyRazerKeyboard(d as never, change, fast(d)),
    ).rejects.toThrow();
  const v4 = new Keyboard(0x0287, "Razer BlackWidow V4", {
    [key(3, 0)]: 0xff,
    [key(0x0f, 4)]: 0x1f,
    [key(0, 0x40)]: 0x1f,
  });
  await expect(
    applyRazerKeyboard(v4 as never, { kind: "hertz", value: 250 }, fast(v4)),
  ).rejects.toThrow("not offered");
  await expect(
    applyRazerKeyboard(
      v4 as never,
      { kind: "brightness", value: 256 },
      fast(v4),
    ),
  ).rejects.toThrow("0 to 255");
  expect([...d.writes(), ...v4.writes()]).toEqual([]);
});

it("reports a change the keyboard did not keep", async () => {
  const d = new Keyboard(0x0287, "Razer BlackWidow V4", {
    [key(3, 0)]: 0xff,
    [key(0x0f, 4)]: 0x1f,
    [key(0, 0x40)]: 0x1f,
  });
  d.ignore.add(key(0, 0x40));
  await expect(
    applyRazerKeyboard(d as never, { kind: "hertz", value: 8000 }, fast(d)),
  ).rejects.toThrow("did not confirm");
});

it("does not answer with the wrong transaction id", async () => {
  const d = new Keyboard(0x024e, "Razer BlackWidow V3", {
    [key(3, 0)]: 0x3f,
  });
  await expect(readRazerKeyboard(d as never, fast(d))).rejects.toThrow(
    "did not answer",
  );
  expect(d.opened).toBe(false);
});
