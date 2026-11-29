import { expect, it } from "vitest";
import {
  isMayaX,
  readMayaButtons,
  applyMayaButton,
  applyMayaDpiValues,
  readMayaDpi,
  applyMayaDpiStage,
  applyMayaPolling,
  parseMayaBattery,
  readMayaBattery,
  readMayaPolling,
  type BatteryHid,
} from "@/services/hardware/maya";
const reply = (percent = 72, charging = 0) => {
  const bytes = new Uint8Array(64);
  bytes.set([0xa1, 0, 2, 2, 0, 0x83, charging, percent]);
  return new DataView(bytes.buffer);
};
class Mouse implements BatteryHid {
  vendorId = 0x373e;
  productId = 0x001e;
  productName = "MAYA X";
  opened = false;
  collections = [
    {
      usagePage: 0xffff,
      usage: 0,
      featureReports: [
        { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] },
      ],
    },
  ];
  commands: number[][] = [];
  reads = 0;
  closes = 0;
  answer = reply();
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closes++;
  }
  async sendFeatureReport(id: number, data: Uint8Array) {
    expect(id).toBe(0);
    this.commands.push([...data]);
  }
  async receiveFeatureReport(id: number) {
    expect(id).toBe(0);
    this.reads++;
    return this.answer;
  }
}
it("accepts exact MAYA X identities and rejects neighboring receiver variants", () => {
  expect(isMayaX({ vendorId: 0x373e, productId: 0x001c })).toBe(true);
  expect(isMayaX({ vendorId: 0x373e, productId: 0x001e })).toBe(true);
  expect(isMayaX({ vendorId: 0x373e, productId: 0x001d })).toBe(false);
  expect(isMayaX({ vendorId: 0x3554, productId: 0x001e })).toBe(false);
});
it("validates complete reply framing, length and values including zero battery", () => {
  expect(parseMayaBattery(reply(0, 1))).toEqual({ percent: 0, charging: true });
  expect(parseMayaBattery(reply(101))).toBeNull();
  expect(parseMayaBattery(reply(70, 2))).toBeNull();
  expect(parseMayaBattery(new DataView(new ArrayBuffer(8)))).toBeNull();
  const bad = reply();
  bad.setUint8(5, 0x84);
  expect(parseMayaBattery(bad)).toBeNull();
  const wrapped = new Uint8Array(80);
  wrapped.set(new Uint8Array(reply().buffer), 8);
  expect(parseMayaBattery(new DataView(wrapped.buffer, 8, 64))?.percent).toBe(
    72,
  );
});
it("sends only one documented query and returns the device reading before closing", async () => {
  const mouse = new Mouse();
  expect(await readMayaBattery(mouse, new AbortController().signal)).toEqual({
    percent: 72,
    charging: false,
  });
  expect(mouse.commands).toEqual([[0, 0, 2, 2, 0, 0x83, ...Array(58).fill(0)]]);
  expect(mouse.reads).toBe(1);
  expect(mouse.closes).toBe(1);
  expect(mouse.opened).toBe(false);
});
it("rejects wrong or ambiguous feature collections without opening or sending", async () => {
  for (const mode of ["usage", "size", "ambiguous"] as const) {
    const mouse = new Mouse();
    if (mode === "usage") mouse.collections[0].usage = 1;
    if (mode === "size")
      mouse.collections[0].featureReports[0].items[0].reportCount = 32;
    if (mode === "ambiguous") mouse.collections.push(mouse.collections[0]);
    await expect(
      readMayaBattery(mouse, new AbortController().signal),
    ).rejects.toThrow("interface");
    expect(mouse.commands).toHaveLength(0);
    expect(mouse.opened).toBe(false);
  }
});
it("does not invent a battery value when a sleeping receiver returns empty data", async () => {
  const mouse = new Mouse();
  mouse.answer = new DataView(new ArrayBuffer(64));
  await expect(
    readMayaBattery(mouse, new AbortController().signal),
  ).rejects.toThrow("No valid battery");
  expect(mouse.commands).toHaveLength(1);
  expect(mouse.reads).toBe(3);
  expect(mouse.opened).toBe(false);
});
it("cancels a late open without sending and closes only after ownership", async () => {
  const mouse = new Mouse();
  let finish = () => {};
  mouse.open = () =>
    new Promise<void>((resolve) => {
      finish = () => {
        mouse.opened = true;
        resolve();
      };
    });
  const controller = new AbortController();
  const result = readMayaBattery(mouse, controller.signal);
  controller.abort();
  await expect(result).rejects.toThrow("cancelled");
  expect(mouse.closes).toBe(0);
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mouse.commands).toHaveLength(0);
  expect(mouse.closes).toBe(1);
  expect(mouse.opened).toBe(false);
});
it("times out a hanging response and rejects simultaneous reads", async () => {
  const mouse = new Mouse();
  mouse.receiveFeatureReport = () => new Promise(() => {});
  const first = readMayaBattery(mouse, new AbortController().signal, 150);
  await expect(
    readMayaBattery(mouse, new AbortController().signal),
  ).rejects.toThrow("busy");
  await expect(first).rejects.toThrow("did not respond");
  expect(mouse.closes).toBe(1);
  expect(mouse.commands).toHaveLength(1);
});
it("never closes a connection owned by another caller", async () => {
  const mouse = new Mouse();
  mouse.opened = true;
  await expect(
    readMayaBattery(mouse, new AbortController().signal),
  ).rejects.toThrow("busy");
  expect(mouse.closes).toBe(0);
  expect(mouse.commands).toHaveLength(0);
});

class RateMouse extends Mouse {
  profile = 2;
  rate = 64;
  profileReads = 0;
  switchProfile = false;
  wrongEcho = false;
  async receiveFeatureReport() {
    const packet = this.commands.at(-1)!;
    const bytes = new Uint8Array(64);
    bytes.set([0xa1, 0, 2, packet[3], packet[4], packet[5]]);
    if (packet[5] === 0x85) {
      this.profileReads++;
      bytes[6] =
        this.switchProfile && this.profileReads > 1
          ? this.profile + 1
          : this.profile;
    } else {
      bytes[6] = this.wrongEcho ? this.profile + 1 : this.profile;
      bytes[7] = this.rate;
    }
    return new DataView(bytes.buffer);
  }
}
it("reads polling from the reported profile, then checks the profile again", async () => {
  const mouse = new RateMouse();
  expect(await readMayaPolling(mouse, new AbortController().signal)).toEqual({
    profile: 2,
    hertz: 4000,
  });
  expect(mouse.commands.map((p) => p.slice(0, 7))).toEqual([
    [0, 0, 2, 1, 0, 0x85, 0],
    [0, 0, 2, 2, 1, 0x80, 2],
    [0, 0, 2, 1, 0, 0x85, 0],
  ]);
  expect(mouse.opened).toBe(false);
});
it("does not substitute a guessed profile when the device reports zero", async () => {
  const mouse = new RateMouse();
  mouse.profile = 0;
  await expect(
    readMayaPolling(mouse, new AbortController().signal),
  ).rejects.toThrow("active profile");
  expect(mouse.commands).toHaveLength(1);
});
it("rejects a profile switch during the snapshot", async () => {
  const mouse = new RateMouse();
  mouse.switchProfile = true;
  await expect(
    readMayaPolling(mouse, new AbortController().signal),
  ).rejects.toThrow("profile changed");
  expect(mouse.opened).toBe(false);
});
it("rejects mismatched profile echoes instead of reporting another profile's rate", async () => {
  const mouse = new RateMouse();
  mouse.wrongEcho = true;
  await expect(
    readMayaPolling(mouse, new AbortController().signal),
  ).rejects.toThrow("No valid device");
  expect(mouse.commands).toHaveLength(2);
});
it("rejects unknown rates and impossible high rates from a wired variant", async () => {
  for (const wired of [false, true]) {
    const mouse = new RateMouse();
    if (wired) mouse.productId = 0x001c;
    else mouse.rate = 0xff;
    await expect(
      readMayaPolling(mouse, new AbortController().signal),
    ).rejects.toThrow("unsupported polling-rate");
    expect(mouse.opened).toBe(false);
  }
});

class WritableMouse extends RateMouse {
  ignoreWrite = false;
  async sendFeatureReport(id: number, data: Uint8Array) {
    await super.sendFeatureReport(id, data);
    if (data[5] === 0 && !this.ignoreWrite) this.rate = data[7];
  }
}
it("writes the documented rate once, only after a fresh snapshot, and verifies readback", async () => {
  const mouse = new WritableMouse();
  const result = await applyMayaPolling(
    mouse,
    { profile: 2, hertz: 4000 },
    8000,
    new AbortController().signal,
  );
  expect(result).toEqual({ profile: 2, hertz: 8000 });
  expect(mouse.commands.map((p) => p[5])).toEqual([
    0x85, 0x80, 0x85, 0, 0x85, 0x80, 0x85,
  ]);
  expect(mouse.commands[3]).toEqual([
    0,
    0,
    2,
    2,
    1,
    0,
    2,
    128,
    ...Array(56).fill(0),
  ]);
  expect(mouse.opened).toBe(false);
});
it("refuses stale profile or rate before sending any write", async () => {
  for (const expected of [
    { profile: 1, hertz: 4000 },
    { profile: 2, hertz: 1000 },
  ]) {
    const mouse = new WritableMouse();
    await expect(
      applyMayaPolling(mouse, expected, 8000, new AbortController().signal),
    ).rejects.toThrow("changed since");
    expect(mouse.commands.some((p) => p[5] === 0)).toBe(false);
  }
});
it("rejects a rate outside the exact transport range without opening", async () => {
  for (const [productId, rate] of [
    [0x001c, 8000],
    [0x001e, 125],
    [0x001e, 1234],
  ]) {
    const mouse = new WritableMouse();
    mouse.productId = productId;
    await expect(
      applyMayaPolling(
        mouse,
        { profile: 2, hertz: 1000 },
        rate,
        new AbortController().signal,
      ),
    ).rejects.toThrow("unavailable");
    expect(mouse.commands).toHaveLength(0);
    expect(mouse.closes).toBe(0);
  }
});
it("does not report success or retry a write when readback disagrees", async () => {
  const mouse = new WritableMouse();
  mouse.ignoreWrite = true;
  await expect(
    applyMayaPolling(
      mouse,
      { profile: 2, hertz: 4000 },
      8000,
      new AbortController().signal,
    ),
  ).rejects.toThrow("could not be confirmed");
  expect(mouse.commands.filter((p) => p[5] === 0)).toHaveLength(1);
  expect(mouse.rate).toBe(64);
});
it("does not write a value already current", async () => {
  const mouse = new WritableMouse();
  await expect(
    applyMayaPolling(
      mouse,
      { profile: 2, hertz: 4000 },
      4000,
      new AbortController().signal,
    ),
  ).resolves.toEqual({ profile: 2, hertz: 4000 });
  expect(mouse.commands.some((p) => p[5] === 0)).toBe(false);
});
it("cancelling after a write never causes a retry or a successful result", async () => {
  const mouse = new WritableMouse();
  const controller = new AbortController();
  const send = mouse.sendFeatureReport.bind(mouse);
  mouse.sendFeatureReport = async (id, bytes) => {
    await send(id, bytes);
    if (bytes[5] === 0) controller.abort();
  };
  await expect(
    applyMayaPolling(
      mouse,
      { profile: 2, hertz: 4000 },
      8000,
      controller.signal,
    ),
  ).rejects.toThrow("cancelled");
  expect(mouse.commands.filter((p) => p[5] === 0)).toHaveLength(1);
  expect(mouse.closes).toBe(1);
});

class DpiMouse extends Mouse {
  selected = 1;
  count = 3;
  stages = [
    { x: 400, y: 400 },
    { x: 800, y: 1000 },
    { x: 1600, y: 1600 },
  ];
  ignoreWrite = false;
  async sendFeatureReport(id: number, data: Uint8Array) {
    await super.sendFeatureReport(id, data);
    if (data[5] === 2 && !this.ignoreWrite) this.selected = data[7];
    if (data[5] === 1 && !this.ignoreWrite) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      this.count = data[7];
      this.stages = Array.from({ length: this.count }, (_, i) => ({
        x: view.getUint16(8 + i * 4),
        y: view.getUint16(10 + i * 4),
      }));
    }
  }
  async receiveFeatureReport() {
    const packet = this.commands.at(-1)!;
    const bytes = new Uint8Array(64);
    bytes.set([0xa1, 0, 2, packet[3], packet[4], packet[5], 2]);
    const view = new DataView(bytes.buffer);
    if (packet[5] === 0x81) {
      // Real firmware states the table length: 2 + 4 bytes per stage.
      bytes[3] = 2 + this.count * 4;
      bytes[7] = this.count;
      this.stages.forEach((s, i) => {
        view.setUint16(8 + i * 4, s.x);
        view.setUint16(10 + i * 4, s.y);
      });
    }
    if (packet[5] === 0x82) bytes[7] = this.selected;
    return view;
  }
}
it("reads independent X/Y DPI values and active preset using documented packets", async () => {
  const mouse = new DpiMouse();
  expect(await readMayaDpi(mouse, new AbortController().signal)).toEqual({
    profile: 2,
    active: 1,
    stages: mouse.stages,
  });
  expect(mouse.commands.map((p) => p.slice(0, 8))).toEqual([
    [0, 0, 2, 1, 0, 0x85, 0, 0],
    [0, 0, 2, 10, 1, 0x81, 2, 6],
    [0, 0, 2, 2, 1, 0x82, 2, 0],
    [0, 0, 2, 1, 0, 0x85, 0, 0],
  ]);
});
it("switches only the selected DPI preset and verifies that all values were preserved", async () => {
  const mouse = new DpiMouse();
  const expected = {
    profile: 2,
    active: 1,
    stages: structuredClone(mouse.stages),
  };
  const result = await applyMayaDpiStage(
    mouse,
    expected,
    2,
    new AbortController().signal,
  );
  expect(result).toEqual({ ...expected, active: 2 });
  expect(mouse.commands.filter((p) => p[5] === 2)).toEqual([
    [0, 0, 2, 2, 1, 2, 2, 2, ...Array(56).fill(0)],
  ]);
  expect(mouse.stages).toEqual(expected.stages);
  expect(mouse.opened).toBe(false);
});
it("rejects stale DPI tables before writing", async () => {
  const mouse = new DpiMouse();
  const expected = {
    profile: 2,
    active: 1,
    stages: structuredClone(mouse.stages),
  };
  mouse.stages[1].x = 900;
  await expect(
    applyMayaDpiStage(mouse, expected, 2, new AbortController().signal),
  ).rejects.toThrow("changed since");
  expect(mouse.commands.some((p) => p[5] === 2)).toBe(false);
});
it("rejects invalid DPI counts, zero values and out-of-range active presets", async () => {
  for (const variant of ["count", "value", "active"]) {
    const mouse = new DpiMouse();
    if (variant === "count") mouse.count = 7;
    if (variant === "value") mouse.stages[0].x = 0;
    if (variant === "active") mouse.selected = 4;
    await expect(
      readMayaDpi(mouse, new AbortController().signal),
    ).rejects.toThrow(/invalid/);
    expect(mouse.opened).toBe(false);
  }
});
it("does not retry or claim DPI success after unchanged readback", async () => {
  const mouse = new DpiMouse();
  mouse.ignoreWrite = true;
  await expect(
    applyMayaDpiStage(
      mouse,
      { profile: 2, active: 1, stages: mouse.stages },
      2,
      new AbortController().signal,
    ),
  ).rejects.toThrow("could not be confirmed");
  expect(mouse.commands.filter((p) => p[5] === 2)).toHaveLength(1);
});
it("rejects nonexistent DPI presets without device access", async () => {
  const mouse = new DpiMouse();
  await expect(
    applyMayaDpiStage(
      mouse,
      { profile: 2, active: 1, stages: mouse.stages },
      4,
      new AbortController().signal,
    ),
  ).rejects.toThrow("existing DPI");
  expect(mouse.commands).toHaveLength(0);
});

it("writes X/Y in big endian for only the active DPI preset and verifies all other values", async () => {
  const mouse = new DpiMouse();
  mouse.selected = 2;
  const expected = await readMayaDpi(mouse, new AbortController().signal);
  mouse.commands = [];
  const result = await applyMayaDpiValues(
    mouse,
    expected,
    1250,
    30000,
    new AbortController().signal,
  );
  expect(result).toEqual({
    ...expected,
    stages: [expected.stages[0], { x: 1250, y: 30000 }, expected.stages[2]],
  });
  expect(mouse.selected).toBe(2);
  expect(mouse.commands.filter((p) => p[5] === 1)).toEqual([
    [
      0,
      0,
      2,
      26,
      1,
      1,
      2,
      3,
      1,
      144,
      1,
      144,
      4,
      226,
      117,
      48,
      6,
      64,
      6,
      64,
      ...Array(44).fill(0),
    ],
  ]);
  expect(mouse.opened).toBe(false);
});
it("rejects invalid DPI values and unknown tables before opening", async () => {
  for (const value of [0, 49, 75, 30050, NaN, Infinity, 100.5]) {
    const mouse = new DpiMouse();
    await expect(
      applyMayaDpiValues(
        mouse,
        { profile: 2, active: 1, stages: mouse.stages },
        value,
        800,
        new AbortController().signal,
      ),
    ).rejects.toThrow("steps of 50");
    expect(mouse.commands).toHaveLength(0);
  }
  const mouse = new DpiMouse();
  mouse.stages[1].x = 801;
  await expect(
    applyMayaDpiValues(
      mouse,
      { profile: 2, active: 1, stages: mouse.stages },
      800,
      800,
      new AbortController().signal,
    ),
  ).rejects.toThrow("cannot be edited");
  expect(mouse.commands).toHaveLength(0);
});
it("refuses a changed active preset before writing DPI values", async () => {
  const mouse = new DpiMouse();
  const expected = {
    profile: 2,
    active: 1,
    stages: structuredClone(mouse.stages),
  };
  mouse.selected = 2;
  await expect(
    applyMayaDpiValues(
      mouse,
      expected,
      1200,
      1200,
      new AbortController().signal,
    ),
  ).rejects.toThrow("changed since");
  expect(mouse.commands.some((p) => p[5] === 1)).toBe(false);
});
it("no-op DPI edits do not write", async () => {
  const mouse = new DpiMouse();
  await applyMayaDpiValues(
    mouse,
    { profile: 2, active: 1, stages: mouse.stages },
    400,
    400,
    new AbortController().signal,
  );
  expect(mouse.commands.some((p) => p[5] === 1)).toBe(false);
});
it("does not report success if firmware changes an unrelated preset during DPI write", async () => {
  const mouse = new DpiMouse();
  const expected = {
    profile: 2,
    active: 1,
    stages: structuredClone(mouse.stages),
  };
  const send = mouse.sendFeatureReport.bind(mouse);
  mouse.sendFeatureReport = async (id, bytes) => {
    await send(id, bytes);
    if (bytes[5] === 1) mouse.stages[2].y = 1750;
  };
  await expect(
    applyMayaDpiValues(mouse, expected, 800, 800, new AbortController().signal),
  ).rejects.toThrow("could not be confirmed");
  expect(mouse.commands.filter((p) => p[5] === 1)).toHaveLength(1);
});
it("cancelled DPI write is not retried", async () => {
  const mouse = new DpiMouse();
  const controller = new AbortController();
  const send = mouse.sendFeatureReport.bind(mouse);
  mouse.sendFeatureReport = async (id, bytes) => {
    await send(id, bytes);
    if (bytes[5] === 1) controller.abort();
  };
  await expect(
    applyMayaDpiValues(
      mouse,
      { profile: 2, active: 1, stages: mouse.stages },
      800,
      800,
      controller.signal,
    ),
  ).rejects.toThrow("cancelled");
  expect(mouse.commands.filter((p) => p[5] === 1)).toHaveLength(1);
});

class ButtonsMouse extends Mouse {
  bindings = [1, 2, 3, 4, 5].map((button) => ({
    button,
    type: 1,
    data: [button],
  }));
  ignoreWrite = false;
  wrongButton = false;
  malformed = false;
  async sendFeatureReport(id: number, data: Uint8Array) {
    await super.sendFeatureReport(id, data);
    if (data[4] === 3 && data[5] === 0 && !this.ignoreWrite)
      this.bindings[data[7] - 1] = {
        button: data[7],
        type: data[9],
        data: Array.from(data.slice(11, 11 + data[10])),
      };
  }
  async receiveFeatureReport() {
    const packet = this.commands.at(-1)!;
    const bytes = new Uint8Array(64);
    bytes.set([0xa1, 0, 2, packet[3], packet[4], packet[5], 2]);
    if (packet[4] === 3) {
      const b = this.bindings[packet[7] - 1];
      bytes[3] = 5 + b.data.length;
      bytes[7] = this.wrongButton ? 6 : b.button;
      bytes[9] = b.type;
      bytes[10] = this.malformed ? 11 : b.data.length;
      bytes.set(b.data, 11);
    }
    return new DataView(bytes.buffer);
  }
}
it("reads all five buttons with exact query envelopes including custom read-only actions", async () => {
  const mouse = new ButtonsMouse();
  mouse.bindings[2] = { button: 3, type: 6, data: [9, 1] };
  const result = await readMayaButtons(mouse, new AbortController().signal);
  expect(result).toEqual({ profile: 2, bindings: mouse.bindings });
  expect(mouse.commands[1]).toEqual([
    0,
    0,
    2,
    15,
    3,
    128,
    2,
    1,
    0,
    255,
    10,
    ...Array(53).fill(0),
  ]);
  expect(mouse.commands.filter((p) => p[4] === 3).map((p) => p[7])).toEqual([
    1, 2, 3, 4, 5,
  ]);
});
it("remaps a secondary button with one exact write and preserves other assignments", async () => {
  const mouse = new ButtonsMouse();
  const expected = { profile: 2, bindings: structuredClone(mouse.bindings) };
  const result = await applyMayaButton(
    mouse,
    expected,
    4,
    5,
    new AbortController().signal,
  );
  expect(result.bindings).toEqual(
    expected.bindings.map((b) =>
      b.button === 4 ? { button: 4, type: 1, data: [5] } : b,
    ),
  );
  expect(mouse.commands.filter((p) => p[4] === 3 && p[5] === 0)).toEqual([
    [0, 0, 2, 6, 3, 0, 2, 4, 0, 1, 1, 5, ...Array(52).fill(0)],
  ]);
  expect(mouse.opened).toBe(false);
});
it("protects the primary click, unknown actions and existing macros without device access", async () => {
  for (const mode of ["left", "action", "macro", "missingLeft"]) {
    const mouse = new ButtonsMouse();
    if (mode === "macro")
      mouse.bindings[3] = { button: 4, type: 6, data: [1, 2] };
    if (mode === "missingLeft") mouse.bindings[0].data = [2];
    await expect(
      applyMayaButton(
        mouse,
        { profile: 2, bindings: mouse.bindings },
        mode === "left" ? 1 : 4,
        mode === "action" ? 255 : 5,
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    expect(mouse.commands).toHaveLength(0);
  }
});
it("rejects stale button assignments before writing", async () => {
  const mouse = new ButtonsMouse();
  const expected = { profile: 2, bindings: structuredClone(mouse.bindings) };
  mouse.bindings[0].data = [2];
  await expect(
    applyMayaButton(mouse, expected, 4, 5, new AbortController().signal),
  ).rejects.toThrow("changed since");
  expect(mouse.commands.some((p) => p[4] === 3 && p[5] === 0)).toBe(false);
});
it("rejects wrong echoed button and oversized payload replies", async () => {
  for (const malformed of [false, true]) {
    const mouse = new ButtonsMouse();
    mouse.malformed = malformed;
    mouse.wrongButton = !malformed;
    await expect(
      readMayaButtons(mouse, new AbortController().signal),
    ).rejects.toThrow("No valid device");
    expect(mouse.opened).toBe(false);
  }
});
it("does not claim success or retry when the mouse keeps an old assignment", async () => {
  const mouse = new ButtonsMouse();
  mouse.ignoreWrite = true;
  await expect(
    applyMayaButton(
      mouse,
      { profile: 2, bindings: structuredClone(mouse.bindings) },
      4,
      5,
      new AbortController().signal,
    ),
  ).rejects.toThrow("could not be confirmed");
  expect(mouse.commands.filter((p) => p[4] === 3 && p[5] === 0)).toHaveLength(
    1,
  );
});
it("no-op button assignment does not write", async () => {
  const mouse = new ButtonsMouse();
  await applyMayaButton(
    mouse,
    { profile: 2, bindings: structuredClone(mouse.bindings) },
    4,
    4,
    new AbortController().signal,
  );
  expect(mouse.commands.some((p) => p[4] === 3 && p[5] === 0)).toBe(false);
});

it("rejects readback when another button changes during an assignment", async () => {
  const mouse = new ButtonsMouse();
  const expected = { profile: 2, bindings: structuredClone(mouse.bindings) };
  const send = mouse.sendFeatureReport.bind(mouse);
  mouse.sendFeatureReport = async (id, packet) => {
    await send(id, packet);
    if (packet[4] === 3 && packet[5] === 0) mouse.bindings[1].data = [3];
  };
  await expect(
    applyMayaButton(mouse, expected, 4, 5, new AbortController().signal),
  ).rejects.toThrow("could not be confirmed");
  expect(mouse.commands.filter((p) => p[4] === 3 && p[5] === 0)).toHaveLength(
    1,
  );
});
it("cancelled button writes never retry or return success", async () => {
  const mouse = new ButtonsMouse();
  const controller = new AbortController();
  const expected = { profile: 2, bindings: structuredClone(mouse.bindings) };
  const send = mouse.sendFeatureReport.bind(mouse);
  mouse.sendFeatureReport = async (id, packet) => {
    await send(id, packet);
    if (packet[4] === 3 && packet[5] === 0) controller.abort();
  };
  await expect(
    applyMayaButton(mouse, expected, 4, 5, controller.signal),
  ).rejects.toThrow("cancelled");
  expect(mouse.commands.filter((p) => p[4] === 3 && p[5] === 0)).toHaveLength(
    1,
  );
  expect(mouse.closes).toBe(1);
});

it("accepts the DPI table reply captured from a physical MAYA X (one stage)", async () => {
  // Bytes recorded 2026-11-26 from a cable-connected MAYA X (373E:001C).
  const mouse = new DpiMouse();
  mouse.count = 1;
  mouse.stages = [{ x: 800, y: 800 }];
  const reading = await readMayaDpi(mouse, new AbortController().signal);
  expect(reading).toEqual({
    profile: 2,
    active: 1,
    stages: [{ x: 800, y: 800 }],
  });
});

// The 8K dongle relays a command and answers 0xA0 when the mouse's reply was
// lost; seen on hardware for about one query right after a write.
class DongleMouse extends WritableMouse {
  silent = new Set<number>();
  async receiveFeatureReport() {
    if (this.silent.has(this.commands.length - 1)) {
      const packet = this.commands.at(-1)!;
      const bytes = new Uint8Array(64);
      bytes.set([0xa0, 0, 2, packet[3], packet[4], packet[5]]);
      return new DataView(bytes.buffer);
    }
    return super.receiveFeatureReport();
  }
}
it("sends a lost dongle query again, but never more than three times", async () => {
  const mouse = new DongleMouse();
  mouse.silent.add(1);
  expect(await readMayaPolling(mouse, new AbortController().signal)).toEqual({
    profile: 2,
    hertz: 4000,
  });
  expect(mouse.commands.map((p) => p[5])).toEqual([0x85, 0x80, 0x80, 0x85]);
  const silent = new DongleMouse();
  [0, 1, 2, 3].forEach((i) => silent.silent.add(i));
  await expect(
    readMayaPolling(silent, new AbortController().signal),
  ).rejects.toThrow("got no reply from the mouse");
  expect(silent.commands).toHaveLength(3);
});
it("does not resend over the cable, where 0xA0 means the dongle path", async () => {
  const mouse = new DongleMouse();
  mouse.productId = 0x001c;
  mouse.rate = 1;
  mouse.silent.add(0);
  await expect(
    readMayaPolling(mouse, new AbortController().signal),
  ).rejects.toThrow("No valid device");
  expect(mouse.commands).toHaveLength(1);
});
it("sends a dongle write once; a lost acknowledgement is settled by readback", async () => {
  const mouse = new DongleMouse();
  mouse.silent.add(3);
  expect(
    await applyMayaPolling(
      mouse,
      { profile: 2, hertz: 4000 },
      8000,
      new AbortController().signal,
    ),
  ).toEqual({ profile: 2, hertz: 8000 });
  expect(mouse.commands.filter((p) => p[5] === 0)).toHaveLength(1);
  const lost = new DongleMouse();
  lost.silent.add(3);
  lost.ignoreWrite = true;
  await expect(
    applyMayaPolling(
      lost,
      { profile: 2, hertz: 4000 },
      8000,
      new AbortController().signal,
    ),
  ).rejects.toThrow("could not be confirmed");
  expect(lost.commands.filter((p) => p[5] === 0)).toHaveLength(1);
});
