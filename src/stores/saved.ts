import { create } from "zustand";
import type { DeviceKind } from "@/components/DeviceSculpture";
import type { Device } from "@/types/device";

/**
 * Devices the visitor has opened in BROKE, kept in this browser only
 * (localStorage). Only what is needed to name the device and find it again
 * is stored: its product name, page and USB model ids — no serial numbers,
 * settings or readings.
 */
export interface SavedDevice {
  /** `vendorId:productId`, the model, not the unit. */
  key: string;
  name: string;
  kind: DeviceKind;
  vendorId: number;
  productId: number;
  lastUsed: number;
}

const STORAGE_KEY = "broke.saved-devices.v1";
const LIMIT = 8;
const kinds: DeviceKind[] = ["headphones", "mouse", "keyboard"];

export const savedKey = (vendorId: number, productId: number) =>
  `${vendorId.toString(16).padStart(4, "0")}:${productId
    .toString(16)
    .padStart(4, "0")}`;

/** The page a recognised device opens, or null if BROKE cannot tell. */
export function pageFor(device: Pick<Device, "category">): DeviceKind | null {
  if (device.category === "mouse") return "mouse";
  if (device.category === "keyboard") return "keyboard";
  if (device.category === "headset") return "headphones";
  return null;
}

const valid = (x: unknown): x is SavedDevice => {
  const d = x as SavedDevice;
  return (
    !!d &&
    typeof d.key === "string" &&
    typeof d.name === "string" &&
    d.name.length > 0 &&
    d.name.length <= 120 &&
    kinds.includes(d.kind) &&
    Number.isInteger(d.vendorId) &&
    Number.isInteger(d.productId) &&
    d.key === savedKey(d.vendorId, d.productId) &&
    Number.isFinite(d.lastUsed)
  );
};

function load(): SavedDevice[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(valid).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

function store(list: SavedDevice[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private mode or full storage: the list simply is not kept.
  }
}

interface SavedState {
  saved: SavedDevice[];
  /** Remember (or move to the front) a device that was opened. */
  remember: (device: Device) => void;
  forget: (key: string) => void;
}

export const useSaved = create<SavedState>((set, get) => ({
  saved: load(),
  remember: (device) => {
    const kind = pageFor(device);
    if (
      !kind ||
      device.source !== "webhid" ||
      device.vendorId === null ||
      device.productId === null
    )
      return;
    const entry: SavedDevice = {
      key: savedKey(device.vendorId, device.productId),
      name: device.name.slice(0, 120),
      kind,
      vendorId: device.vendorId,
      productId: device.productId,
      lastUsed: Date.now(),
    };
    const list = [
      entry,
      ...get().saved.filter((d) => d.key !== entry.key),
    ].slice(0, LIMIT);
    store(list);
    set({ saved: list });
  },
  forget: (key) => {
    const list = get().saved.filter((d) => d.key !== key);
    store(list);
    set({ saved: list });
  },
}));

/** The connected device a saved entry stands for, if it is shared now. */
export const liveDevice = (entry: SavedDevice, devices: Device[]) =>
  devices.find(
    (d) =>
      d.source === "webhid" &&
      d.vendorId === entry.vendorId &&
      d.productId === entry.productId,
  ) ?? null;
