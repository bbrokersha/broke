import { beforeEach, expect, it } from "vitest";
import { liveDevice, savedKey, useSaved } from "@/stores/saved";
import type { Device } from "@/types/device";

const device = (over: Partial<Device> = {}): Device => ({
  id: "hid:1",
  name: "Example Mouse",
  manufacturer: null,
  model: null,
  category: "mouse",
  vendorId: 0x3554,
  productId: 0xf58a,
  connection: "usb",
  connected: true,
  source: "webhid",
  capabilities: [],
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  useSaved.setState({ saved: [] });
});

it("keeps an opened device in this browser with only its model and name", () => {
  useSaved.getState().remember(device());
  const stored = JSON.parse(localStorage.getItem("broke.saved-devices.v1")!);
  expect(stored).toHaveLength(1);
  expect(Object.keys(stored[0]).sort()).toEqual(
    ["key", "kind", "lastUsed", "name", "productId", "vendorId"].sort(),
  );
  expect(stored[0]).toMatchObject({
    key: "3554:f58a",
    kind: "mouse",
    name: "Example Mouse",
  });
});

it("moves a device opened again to the front instead of duplicating it", () => {
  const { remember } = useSaved.getState();
  remember(device());
  remember(
    device({
      id: "hid:2",
      name: "Example Keyboard",
      category: "keyboard",
      productId: 1,
    }),
  );
  remember(device());
  expect(useSaved.getState().saved.map((d) => d.name)).toEqual([
    "Example Mouse",
    "Example Keyboard",
  ]);
});

it("ignores devices BROKE cannot place and audio outputs", () => {
  const { remember } = useSaved.getState();
  remember(device({ category: "other" }));
  remember(device({ category: "audio_output", source: "media" }));
  remember(device({ vendorId: null }));
  expect(useSaved.getState().saved).toEqual([]);
});

it("forgets a device and finds the live one a saved entry stands for", () => {
  const { remember, forget } = useSaved.getState();
  remember(device());
  const [entry] = useSaved.getState().saved;
  expect(liveDevice(entry, [device({ id: "hid:9" })])?.id).toBe("hid:9");
  expect(liveDevice(entry, [device({ productId: 2 })])).toBeNull();
  forget(savedKey(0x3554, 0xf58a));
  expect(useSaved.getState().saved).toEqual([]);
  expect(JSON.parse(localStorage.getItem("broke.saved-devices.v1")!)).toEqual(
    [],
  );
});
