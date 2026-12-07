import { create } from "zustand";
import {
  discoverBrowser,
  productOf,
  requestHidAccess,
} from "@/services/browser";
import type { Device, Snapshot } from "@/types/device";
import { useSaved } from "./saved";
interface DeviceState extends Snapshot {
  busy: boolean;
  error: string | null;
  selectedId: string | null;
  refresh: () => Promise<void>;
  /** Ask the browser for a device; resolves to the one granted, if exactly one. */
  connect: () => Promise<Device | null>;
  select: (id: string) => void;
}
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Could not access devices. Please try again.";
export const useDevices = create<DeviceState>((set, get) => ({
  devices: [],
  integrations: [],
  demo: false,
  busy: false,
  error: null,
  selectedId: null,
  select: (id) => {
    const device = get().devices.find((d) => d.id === id);
    if (!device) return;
    set({ selectedId: id });
    // Opening a device keeps it on this browser's list (stores/saved.ts).
    useSaved.getState().remember(device);
  },
  refresh: async () => {
    if (get().busy) return;
    set({ busy: true, error: null });
    try {
      const snapshot = await discoverBrowser();
      set({
        ...snapshot,
        selectedId: snapshot.devices.some((d) => d.id === get().selectedId)
          ? get().selectedId
          : null,
      });
    } catch (error) {
      set({ error: message(error) });
    } finally {
      set({ busy: false });
    }
  },
  connect: async () => {
    // The browser chooser must open while the click still counts as a user
    // gesture, so ask first; a quiet discovery still running is awaited
    // only afterwards.
    let granted: string[];
    try {
      granted = await requestHidAccess();
    } catch (error) {
      set({ error: message(error) });
      return null;
    }
    while (get().busy) await new Promise((r) => setTimeout(r, 20));
    set({ busy: true, error: null });
    try {
      const snapshot = await discoverBrowser();
      // The browser may grant one product as several interfaces; they are
      // listed as one device, so match by product rather than by object.
      const products = granted.map(productOf);
      const chosen =
        snapshot.devices.find(
          (d) =>
            d.source === "webhid" &&
            products.some(
              (p) =>
                p && p.vendorId === d.vendorId && p.productId === d.productId,
            ),
        ) ?? null;
      set({
        ...snapshot,
        selectedId: chosen
          ? chosen.id
          : snapshot.devices.some((d) => d.id === get().selectedId)
            ? get().selectedId
            : null,
      });
      if (chosen) useSaved.getState().remember(chosen);
      return chosen;
    } catch (error) {
      set({ error: message(error) });
      return null;
    } finally {
      set({ busy: false });
    }
  },
}));
