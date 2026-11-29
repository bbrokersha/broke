import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  discoverBrowser,
  normalizeHid,
  requestHidAccess,
  chooserFilters,
  subscribeToDevices,
  type BrowserHidDevice,
} from "@/services/browser";
import { api, defaultSettings } from "@/services/api";
const hardware = (): BrowserHidDevice => ({
  productName: "Example peripheral",
  vendorId: 123,
  productId: 456,
  collections: [{ usagePage: 1, usage: 2 }],
});
function hid(devices: BrowserHidDevice[] = []) {
  return Object.assign(new EventTarget(), {
    getDevices: vi.fn().mockResolvedValue(devices),
    requestDevice: vi.fn().mockResolvedValue(devices),
  });
}
function media() {
  return Object.assign(new EventTarget(), {
    enumerateDevices: vi.fn().mockResolvedValue([]),
  });
}
beforeEach(async () => {
  Object.defineProperty(navigator, "hid", {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: media(),
  });
  localStorage.clear();
  await api.setDemo(false);
});
describe("browser discovery boundary", () => {
  it("does not invent hardware when APIs are missing", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });
    const s = await discoverBrowser();
    expect(s.devices).toEqual([]);
    expect(s.demo).toBe(false);
    expect(s.integrations.every((i) => i.state === "unavailable")).toBe(true);
  });
  it("preserves distinct identical models and keeps identity stable within a session", async () => {
    const a = hardware(),
      b = hardware();
    const h = hid([a, b, a]);
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    const s = await discoverBrowser();
    expect(s.devices).toHaveLength(2);
    expect(normalizeHid(a).id).toBe(normalizeHid(a).id);
    expect(normalizeHid(a).id).not.toBe(normalizeHid(b).id);
    expect(h.requestDevice).not.toHaveBeenCalled();
  });
  it("lists a receiver's interfaces once, but keeps two identical receivers apart", async () => {
    const receiver = () =>
      [
        [1, 2],
        [0x0c, 1],
        [0xffff, 0],
      ].map(([usagePage, usage]) => ({
        productName: "LAMZU Maya X 8K Dongle",
        vendorId: 0x373e,
        productId: 0x001e,
        collections: [{ usagePage, usage }],
      }));
    const one = receiver();
    Object.defineProperty(navigator, "hid", {
      value: hid(one),
      configurable: true,
    });
    const single = await discoverBrowser();
    expect(single.devices).toHaveLength(1);
    expect(single.devices[0].category).toBe("mouse");
    Object.defineProperty(navigator, "hid", {
      value: hid([...one, ...receiver()]),
      configurable: true,
    });
    expect((await discoverBrowser()).devices).toHaveLength(2);
  });
  it("leaves unknown manufacturer and transport unknown, with no writable capabilities", () => {
    const d = normalizeHid(hardware());
    expect(d.manufacturer).toBeNull();
    expect(d.connection).toBeNull();
    expect(d.capabilities.every((c) => c.state !== "supported")).toBe(true);
  });
  it("does not guess headset type or expose cameras", async () => {
    const m = media();
    m.enumerateDevices.mockResolvedValue([
      { kind: "audiooutput", deviceId: "a", label: "" },
      { kind: "videoinput", deviceId: "b", label: "Camera" },
    ]);
    Object.defineProperty(navigator, "mediaDevices", {
      value: m,
      configurable: true,
    });
    const s = await discoverBrowser();
    expect(s.devices).toHaveLength(1);
    expect(s.devices[0].category).toBe("audio_output");
    expect(s.devices[0].name).toContain("hidden");
  });
  it("isolates provider failures", async () => {
    const h = hid([hardware()]);
    h.getDevices.mockRejectedValue(
      new DOMException("denied", "NotAllowedError"),
    );
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    const m = media();
    m.enumerateDevices.mockResolvedValue([
      { kind: "audioinput", deviceId: "a", label: "Mic" },
    ]);
    Object.defineProperty(navigator, "mediaDevices", {
      value: m,
      configurable: true,
    });
    expect((await discoverBrowser()).devices[0].name).toBe("Mic");
  });
  it("asks permission only via the explicit connection action and handles cancellation", async () => {
    const h = hid();
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    await discoverBrowser();
    expect(h.requestDevice).not.toHaveBeenCalled();
    h.requestDevice.mockRejectedValue(
      new DOMException("cancelled", "NotFoundError"),
    );
    await expect(requestHidAccess()).resolves.toEqual([]);
    expect(h.requestDevice).toHaveBeenCalledWith(chooserFilters);
    // Supported makers and ordinary mice/keyboards; never the Mac's own
    // sensors, keyboard and trackpad (vendor 0).
    expect(chooserFilters.exclusionFilters).toEqual([{ vendorId: 0 }]);
    expect(chooserFilters.filters).toContainEqual({ vendorId: 0x1038 });
  });
  it("subscribes and cleans up device events", () => {
    const h = hid();
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    const changed = vi.fn();
    const dispose = subscribeToDevices(changed);
    h.dispatchEvent(new Event("disconnect"));
    expect(changed).toHaveBeenCalledTimes(1);
    dispose();
    h.dispatchEvent(new Event("disconnect"));
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it("removes disconnected devices on a fresh scan", async () => {
    const h = hid([hardware()]);
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    expect((await api.refresh()).devices).toHaveLength(1);
    h.getDevices.mockResolvedValue([]);
    expect((await api.refresh()).devices).toEqual([]);
  });
  it("does not access real providers while in Demo Mode", async () => {
    const h = hid();
    Object.defineProperty(navigator, "hid", { value: h, configurable: true });
    await api.setDemo(true);
    await api.refresh();
    await expect(api.connect()).rejects.toThrow("Leave Demo");
    expect(h.getDevices).not.toHaveBeenCalled();
    expect(h.requestDevice).not.toHaveBeenCalled();
  });
  it("retains confirmed demo values on refresh and rejects invalid writes", async () => {
    await api.setDemo(true);
    for (const value of [NaN, Infinity, -1, 101])
      await expect(api.setVolume("demo:headset", value)).rejects.toThrow();
    await api.setVolume("demo:headset", 24);
    expect(
      (await api.refresh()).devices.find((d) => d.id === "demo:headset")
        ?.capabilities[0].value,
    ).toBe(24);
    await api.setDemo(false);
    await expect(api.setVolume("demo:headset", 45)).rejects.toThrow(
      "System volume",
    );
  });
  it("persists only site preferences, not devices or demo state", async () => {
    await api.saveSettings({ ...defaultSettings, theme: "light" });
    expect((await api.getSettings()).theme).toBe("light");
    expect(
      JSON.parse(localStorage.getItem("gearflow.web.settings.v1")!),
    ).toEqual({ theme: "light", refreshInterval: 0 });
  });
  it("rejects malformed preferences and overly frequent polling", async () => {
    await expect(
      api.saveSettings({ ...defaultSettings, refreshInterval: 1 }),
    ).rejects.toThrow();
    localStorage.setItem("gearflow.web.settings.v1", "bad json");
    await expect(api.getSettings()).rejects.toThrow();
  });
});

it("does not collapse endpoints with hidden identifiers", async () => {
  const m = media();
  m.enumerateDevices.mockResolvedValue([
    { kind: "audiooutput", deviceId: "", label: "" },
    { kind: "audiooutput", deviceId: "", label: "" },
  ]);
  Object.defineProperty(navigator, "mediaDevices", {
    value: m,
    configurable: true,
  });
  expect((await discoverBrowser()).devices).toHaveLength(2);
});
