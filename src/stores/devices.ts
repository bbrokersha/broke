import { create } from "zustand";
import { discoverBrowser, requestHidAccess } from "@/services/browser";
import type { Snapshot } from "@/types/device";
interface DeviceState extends Snapshot {
  busy: boolean;
  error: string | null;
  selectedId: string | null;
  refresh: () => Promise<void>;
  connect: () => Promise<void>;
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
    if (get().devices.some((d) => d.id === id)) set({ selectedId: id });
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
    if (get().busy) return;
    set({ busy: true, error: null });
    try {
      const granted = await requestHidAccess();
      const snapshot = await discoverBrowser();
      set({
        ...snapshot,
        selectedId:
          granted.length === 1 &&
          snapshot.devices.some((d) => d.id === granted[0])
            ? granted[0]
            : snapshot.devices.some((d) => d.id === get().selectedId)
              ? get().selectedId
              : null,
      });
    } catch (error) {
      set({ error: message(error) });
    } finally {
      set({ busy: false });
    }
  },
}));
