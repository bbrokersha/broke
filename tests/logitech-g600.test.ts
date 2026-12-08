import { describe, expect, it } from "vitest";
import {
  applyLogitechG600,
  g600DecodeAction,
  g600EncodeAction,
  g600Interface,
  isLogitechG600,
  readLogitechG600,
  type G600Hid,
} from "@/services/hardware/logitechG600";
import { hidppInterface } from "@/services/hardware/logitech";

/**
 * A G600 laid out as libratbag (f77322f, src/driver-logitech-g600.c) reads
 * it: F0 holds profile (high nibble) and stage (bits 1–2); F3–F5 hold 154-byte
 * profiles. Writing the profile in use resets the stage to its default, the
 * reason libratbag sets the stage again after a write.
 */
function profile(id: number, dpiDefault = 2) {
  const p = new Array(154).fill(0);
  p[0] = id;
  p.splice(1, 5, 0x00, 0x40, 0xff, 0, 4); // blue, Solid, 4 s
  p.splice(6, 5, 1, 2, 3, 4, 5); // unnamed bytes
  p[11] = 0; // 1000 Hz
  p[12] = 0x08; // DPI shift 400
  p[13] = dpiDefault;
  p.splice(14, 4, 24, 32, 64, 0); // 1200, 1600, 3200, off
  p.splice(18, 13, ...new Array(13).fill(0x77));
  const buttons = [
    [1, 0, 0],
    [2, 0, 0],
    [3, 0, 0],
    [0x17, 0, 0],
    [0, 0, 0x1e],
    [0, 0, 0x2d],
    [0, 1, 0x06], // Ctrl+C
    [0x42, 0, 0],
  ];
  buttons.forEach((b, i) => p.splice(31 + 3 * i, 3, ...b));
  p.splice(91, 3, 9, 9, 9); // G-shift colour
  return p;
}

function fakeG600(opts: { withId?: boolean; ignoreWrites?: boolean } = {}) {
  const withId = opts.withId ?? true;
  const state = {
    profile: 0,
    stage: 1,
    profiles: [profile(0xf3), profile(0xf4, 1), profile(0xf5)],
    sent: [] as [number, number[]][],
  };
  const device = {
    vendorId: 0x046d,
    productId: 0xc24a,
    productName: "G600 Gaming Mouse",
    opened: false,
    collections: [
      { usagePage: 1, usage: 6 },
      {
        usagePage: 0xff80,
        usage: 0x80,
        featureReports: [0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6].map(
          (reportId) => ({ reportId }),
        ),
      },
    ],
    async open(this: { opened: boolean }) {
      this.opened = true;
    },
    async close(this: { opened: boolean }) {
      this.opened = false;
    },
    async sendFeatureReport(id: number, data: Uint8Array) {
      state.sent.push([id, [...data]]);
      if (opts.ignoreWrites) return;
      if (id === 0xf0) {
        if (data[0] & 0x80) state.profile = (data[0] >> 4) & 7;
        if (data[0] & 0x40) state.stage = (data[0] >> 1) & 3;
        return;
      }
      const i = id - 0xf3;
      state.profiles[i] = [id, ...data];
      if (i === state.profile) state.stage = state.profiles[i][13] - 1;
    },
    async receiveFeatureReport(id: number) {
      const b =
        id === 0xf0
          ? [0xf0, (state.profile << 4) | (state.stage << 1), 0, 0]
          : state.profiles[id - 0xf3];
      return new DataView(Uint8Array.from(withId ? b : b.slice(1)).buffer);
    },
  } as unknown as G600Hid;
  return { device, state };
}

describe("Logitech G600", () => {
  it("claims 046D:C24A on its vendor collection, not as HID++", () => {
    const { device } = fakeG600();
    expect(isLogitechG600(device)).toBe(true);
    expect(g600Interface(device)).toBe(true);
    expect(hidppInterface(device)).toBe(false);
    expect(isLogitechG600({ vendorId: 0x046d, productId: 0xc246 })).toBe(false);
  });

  it("reads the profile in use, with or without the report id", async () => {
    for (const withId of [true, false]) {
      const { device, state } = fakeG600({ withId });
      const s = await readLogitechG600(device, 0);
      expect(s).toMatchObject({
        profile: 1,
        active: 2,
        start: 2,
        hertz: 1000,
        stages: [1200, 1600, 3200, null],
        light: { mode: "Solid", color: "#0040ff", seconds: 4 },
      });
      expect(s.buttons.slice(0, 8)).toEqual([
        "Left click",
        "Right click",
        "Middle click",
        "G-shift",
        "Key 1",
        "Key -",
        "Keys Ctrl+C",
        "Custom (42 00 00)",
      ]);
      expect(state.sent).toEqual([]);
    }
  });

  it("writes the whole profile, keeps unnamed bytes and puts the stage back", async () => {
    const { device, state } = fakeG600();
    state.stage = 2; // 3200 in use, default is stage 2
    const s = await applyLogitechG600(device, { kind: "hertz", value: 250 }, 0);
    const [id, data] = state.sent[0];
    expect(id).toBe(0xf3);
    expect(data).toHaveLength(153);
    expect(data[10]).toBe(3); // 1000 / (3 + 1)
    expect(data.slice(5, 10)).toEqual([1, 2, 3, 4, 5]);
    expect(data.slice(90, 93)).toEqual([9, 9, 9]);
    expect(state.sent[1]).toEqual([0xf0, [0x40 | (2 << 1), 0, 0]]);
    expect(s).toMatchObject({ hertz: 250, active: 3 });
  });

  it("sets DPI in steps of 50 and refuses other values", async () => {
    const { device, state } = fakeG600();
    const s = await applyLogitechG600(
      device,
      { kind: "dpi", stage: 4, value: 8200 },
      0,
    );
    expect(state.sent[0][1][16]).toBe(164);
    expect(s.stages[3]).toBe(8200);
    for (const value of [3225, 100, 8250])
      await expect(
        applyLogitechG600(device, { kind: "dpi", stage: 1, value }, 0),
      ).rejects.toThrow("200–8200");
  });

  it("switches profile and starts at that profile's default stage", async () => {
    const { device, state } = fakeG600();
    const s = await applyLogitechG600(device, { kind: "profile", value: 2 }, 0);
    expect(state.sent).toEqual([
      [0xf0, [0x80 | (1 << 4), 0, 0]],
      [0xf0, [0x40, 0, 0]],
    ]);
    expect(s).toMatchObject({ profile: 2, active: 1, start: 1 });
  });

  it("writes lighting: Off is black, Breathe takes seconds", async () => {
    const { device, state } = fakeG600();
    let s = await applyLogitechG600(
      device,
      { kind: "light", mode: "Breathe", color: "#ff8000", seconds: 7 },
      0,
    );
    expect(state.sent[0][1].slice(0, 5)).toEqual([0xff, 0x80, 0, 1, 7]);
    expect(s.light).toEqual({ mode: "Breathe", color: "#ff8000", seconds: 7 });
    s = await applyLogitechG600(
      device,
      { kind: "light", mode: "Off", color: "#ff8000", seconds: 7 },
      0,
    );
    expect(s.light.mode).toBe("Off");
    expect(state.profiles[0].slice(1, 5)).toEqual([0, 0, 0, 0]);
  });

  it("maps buttons and keeps Left click somewhere", async () => {
    expect(g600EncodeAction("DPI cycle")).toEqual([0x13, 0, 0]);
    expect(g600EncodeAction("Key =")).toEqual([0, 0, 0x2e]);
    expect(g600DecodeAction([0, 0, 0])).toBe("Nothing");
    const { device, state } = fakeG600();
    const s = await applyLogitechG600(
      device,
      { kind: "button", index: 4, action: "Back (button 4)" },
      0,
    );
    expect(state.sent[0][1].slice(42, 45)).toEqual([4, 0, 0]);
    expect(s.buttons[4]).toBe("Back (button 4)");
    await expect(
      applyLogitechG600(
        device,
        { kind: "button", index: 0, action: "Key A" },
        0,
      ),
    ).rejects.toThrow("Left click");
  });

  it("refuses an off stage, an unknown profile and an unconfirmed write", async () => {
    let { device, state } = fakeG600();
    await expect(
      applyLogitechG600(device, { kind: "active", value: 4 }, 0),
    ).rejects.toThrow("off");
    state.profile = 5;
    await expect(readLogitechG600(device, 0)).rejects.toThrow("does not know");
    expect(state.sent).toEqual([]);
    ({ device, state } = fakeG600({ ignoreWrites: true }));
    await expect(
      applyLogitechG600(device, { kind: "hertz", value: 500 }, 0),
    ).rejects.toThrow("did not confirm");
  });
});
