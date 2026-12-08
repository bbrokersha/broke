import { describe, expect, it } from "vitest";
import {
  applyRedragonM690,
  isRedragonM690,
  m690DecodeAction,
  m690EncodeAction,
  m690Snap,
  readRedragonM690,
  type M690Hid,
} from "@/services/hardware/redragonM690";

/**
 * An M690 PRO as OpenMouse (7b3b657, docs/redragon-m690-pro-testing.md)
 * describes it: a command on report 5 picks the block report 8 answers;
 * cable and receiver banks are separate; report-5 reads stall in Chrome.
 */
class M690 {
  vendorId = 0x258a;
  opened = false;
  productName = "M690-PRO";
  collections = [
    {
      usagePage: 0xff00,
      usage: 0x01,
      featureReports: [
        { reportId: 5, items: [] },
        { reportId: 8, items: [] },
      ],
    },
  ];
  banks: Record<number, number[]> = {};
  frames: { id: number; bytes: number[] }[] = [];
  selected = 0;
  ignore = false;
  /** Drop the report id from answers, as some platforms do. */
  stripId = false;
  constructor(public productId = 0x002e) {
    const config = new Array(154).fill(0);
    config[0x09] = 0x13;
    config[0x0a] = 0x03; // 500 Hz
    config[0x0b] = 0x35; // stage 3 of 5
    [2, 4, 8, 0x0c, 0x18].forEach((v, i) => (config[0x0d + 2 * i] = v));
    config[0x45] = 2; // Steady
    config[0x48] = 0x40; // brightness 4, slot 0
    config.splice(0x66, 3, 0xff, 0, 0);
    config[0x46] = 0x12; // Streaming: brightness 1, speed 2
    config[152] = 0xa5;
    const buttons = new Array(88).fill(0);
    const slots: number[][] = [
      [0x11, 1, 0, 0],
      [0x11, 2, 0, 0],
      [0x11, 4, 0, 0],
      [0x11, 8, 0, 0],
      [0x11, 0x10, 0, 0],
      [0x41, 1, 0, 0],
      [0x41, 2, 0, 0],
      [0x31, 1, 0x32, 3],
      [0x50, 4, 0, 0],
    ];
    slots.forEach((s, i) => buttons.splice(8 + 4 * i, 4, ...s));
    for (const [c, b] of [
      [0x11, 0x12],
      [0x21, 0x22],
    ]) {
      this.banks[c] = [8, c, ...config.slice(2)];
      this.banks[b] = [8, b, ...buttons.slice(2)];
    }
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id: number, p: Uint8Array) {
    const bytes = [...p];
    this.frames.push({ id, bytes: bytes.slice(0, 4) });
    if (id === 5) {
      expect(bytes).toHaveLength(7);
      // Only block reads; never macros, identify or link.
      expect([0x11, 0x12, 0x21, 0x22]).toContain(bytes[0]);
      this.selected = bytes[0];
      return;
    }
    expect(id).toBe(8);
    expect(bytes).toHaveLength(519);
    const full = [8, ...bytes];
    const length = full[3] + 8;
    expect([154, 88]).toContain(length);
    const cmd = full[1];
    if (length === 88) expect(full[88]).toBe(0xa5);
    if (this.ignore) return;
    // The mouse keeps the block as read: byte 3 back to what it held.
    const kept = full.slice(0, length);
    kept[3] = this.banks[cmd][3];
    this.banks[cmd] = kept;
  }
  async receiveFeatureReport(id: number) {
    // Chrome asks for 520 bytes; report 5 would stall.
    expect(id).toBe(8);
    const d = new Uint8Array(520);
    d.set(this.banks[this.selected]);
    return new DataView(this.stripId ? d.buffer.slice(1) : d.buffer);
  }
}
const hid = (m: M690) => m as unknown as M690Hid;

describe("Redragon M690 PRO", () => {
  it("claims the cable and its receiver only", () => {
    expect(isRedragonM690({ vendorId: 0x258a, productId: 0x002e })).toBe(true);
    expect(isRedragonM690({ vendorId: 0x258a, productId: 0x002f })).toBe(true);
    expect(isRedragonM690({ vendorId: 0x258a, productId: 0x0030 })).toBe(false);
  });

  it("reads settings and buttons without writing", async () => {
    const m = new M690();
    const s = await readRedragonM690(hid(m), 0);
    expect(s).toMatchObject({
      wireless: false,
      hertz: 500,
      active: 3,
      stages: [500, 1000, 2000, 3000, 8000],
      light: { mode: "Static", color: "#ff0000", brightness: 4, speed: null },
    });
    // Back is slot 4, Forward slot 5: the vendor app's buttons 4 and 5 swap.
    expect(s.buttons.map((b) => b.action)).toEqual([
      "Left click",
      "Right click",
      "Middle click",
      "Forward",
      "Back",
      "DPI up",
      "DPI down",
      "Three click",
    ]);
    expect(m.frames.every((f) => f.id === 5)).toBe(true);
    expect(m.opened).toBe(false);
  });

  it("uses the receiver's own bank and accepts answers without the id", async () => {
    const m = new M690(0x002f);
    m.stripId = true;
    m.banks[0x21][0x0a] = 0x04;
    const s = await readRedragonM690(hid(m), 0);
    expect(s.wireless).toBe(true);
    expect(s.hertz).toBe(1000);
    expect(m.frames.map((f) => f.bytes[0])).toEqual([0x21, 0x22]);
  });

  it("writes settings then buttons whole, as the vendor app, and reads both back", async () => {
    const m = new M690();
    const s = await applyRedragonM690(
      hid(m),
      { kind: "hertz", value: 1000 },
      0,
    );
    expect(s.hertz).toBe(1000);
    const writes = m.frames.filter((f) => f.id === 8).map((f) => f.bytes);
    // Report id dropped: [cmd, 0, len-8].
    expect(writes).toEqual([
      [0x11, 0, 0x92, 0],
      [0x12, 0, 0x50, 0],
    ]);
    expect(m.banks[0x11][0x0a]).toBe(0x04);
    expect(m.banks[0x12].slice(8, 12)).toEqual([0x11, 1, 0, 0]);
  });

  it("stores DPI as a position in the vendor list and keeps the next byte", async () => {
    const m = new M690();
    m.banks[0x11][0x0e + 2] = 0x77;
    expect(m690Snap(4100)).toBe(4000);
    const s = await applyRedragonM690(
      hid(m),
      { kind: "dpi", stage: 2, value: 4000 },
      0,
    );
    expect(s.stages[1]).toBe(4000);
    expect(m.banks[0x11].slice(0x0f, 0x11)).toEqual([16, 0x77]);
    await applyRedragonM690(hid(m), { kind: "active", value: 1 }, 0);
    expect(m.banks[0x11][0x0b]).toBe(0x15);
  });

  it("switches effects with the values shown; Off keeps the colour", async () => {
    const m = new M690();
    let s = await applyRedragonM690(
      hid(m),
      {
        kind: "light",
        mode: "Wave",
        color: "#ff0000",
        speed: 5,
        brightness: 3,
      },
      0,
    );
    expect(m.banks[0x11][0x45]).toBe(1);
    expect(m.banks[0x11][0x46]).toBe(0x34);
    expect(s.light).toMatchObject({ mode: "Wave", speed: 5, brightness: 3 });
    s = await applyRedragonM690(
      hid(m),
      { kind: "light", mode: "Off", color: "#00ff00", speed: 1, brightness: 2 },
      0,
    );
    expect(s.light.mode).toBe("Off");
    expect(m.banks[0x11].slice(0x66, 0x69)).toEqual([0xff, 0, 0]);
    s = await applyRedragonM690(
      hid(m),
      {
        kind: "light",
        mode: "Static",
        color: "#4c228a",
        speed: 1,
        brightness: 2,
      },
      0,
    );
    expect(m.banks[0x11][0x48]).toBe(0x20);
    expect(s.light.color).toBe("#4c228a");
  });

  it("maps keys, media and shortcuts as captured from the vendor app", async () => {
    expect(m690EncodeAction("Web refresh")).toEqual([0x22, 0, 0, 0x20]);
    expect(m690EncodeAction("Volume up")).toEqual([0x22, 0x40, 0, 0]);
    expect(m690EncodeAction("Key Delete")).toEqual([0x21, 0, 0x4c, 0]);
    expect(m690EncodeAction("Copy (Ctrl+C)")).toEqual([0x21, 1, 0x06, 0]);
    expect(m690DecodeAction([0x21, 0x03, 0x15, 0])).toBe("Keys Ctrl+Shift+R");
    expect(m690DecodeAction([0x70, 1, 1, 1])).toBe("Macro 1");
    const m = new M690();
    await applyRedragonM690(
      hid(m),
      { kind: "button", index: 2, action: "Volume up" },
      0,
    );
    expect(m.banks[0x12].slice(16, 20)).toEqual([0x22, 0x40, 0, 0]);
  });

  it("refuses a foreign block, an unconfirmed write, a lost left click and odd values", async () => {
    const other = new M690(0x002f);
    other.banks[0x21][0x09] = 0x11; // Kilonova 3335IC on the same receiver id
    await expect(readRedragonM690(hid(other), 0)).rejects.toThrow(
      "not the Redragon M690 PRO",
    );
    expect(other.frames.some((f) => f.id === 8)).toBe(false);
    const m = new M690();
    await expect(
      applyRedragonM690(hid(m), { kind: "hertz", value: 2000 }, 0),
    ).rejects.toThrow("125, 250, 500");
    await expect(
      applyRedragonM690(hid(m), { kind: "dpi", stage: 1, value: 4100 }, 0),
    ).rejects.toThrow("values the Redragon");
    await expect(
      applyRedragonM690(
        hid(m),
        { kind: "button", index: 0, action: "Back" },
        0,
      ),
    ).rejects.toThrow("Left click");
    m.ignore = true;
    await expect(
      applyRedragonM690(hid(m), { kind: "hertz", value: 125 }, 0),
    ).rejects.toThrow("did not confirm");
    expect(m.opened).toBe(false);
  });
});
