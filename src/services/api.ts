import { createDemoSnapshot } from "./demo";
import { discoverBrowser, requestHidAccess } from "./browser";
import type { AppSettings, Device, Snapshot } from "@/types/device";
export const defaultSettings: AppSettings = {
  theme: "dark",
  refreshInterval: 0,
};
let snapshot: Snapshot = { devices: [], integrations: [], demo: false };
const settingsKey = "gearflow.web.settings.v1";
export function validateSettings(value: unknown): AppSettings {
  const settings = value as AppSettings;
  if (
    !settings ||
    !["dark", "light", "system"].includes(settings.theme) ||
    !Number.isInteger(settings.refreshInterval) ||
    (settings.refreshInterval !== 0 &&
      (settings.refreshInterval < 30 || settings.refreshInterval > 3600))
  )
    throw new Error(
      "Saved preferences could not be read. Defaults are active; choose your preferences to save them again.",
    );
  return { theme: settings.theme, refreshInterval: settings.refreshInterval };
}
export const api = {
  getDevices: async (): Promise<Snapshot> => structuredClone(snapshot),
  refresh: async (): Promise<Snapshot> => {
    if (!snapshot.demo) snapshot = await discoverBrowser();
    return structuredClone(snapshot);
  },
  connect: async (): Promise<Snapshot> => {
    if (snapshot.demo)
      throw new Error("Leave Demo Mode before connecting hardware.");
    await requestHidAccess();
    snapshot = await discoverBrowser();
    return structuredClone(snapshot);
  },
  setDemo: async (enabled: boolean): Promise<Snapshot> => {
    snapshot = enabled ? createDemoSnapshot() : await discoverBrowser();
    return structuredClone(snapshot);
  },
  getDetails: async (id: string): Promise<Device> => {
    const device = snapshot.devices.find((d) => d.id === id);
    if (!device)
      throw new Error("Device no longer available. Refresh your devices.");
    return structuredClone(device);
  },
  getSettings: async (): Promise<AppSettings> => {
    const raw = localStorage.getItem(settingsKey);
    return raw ? validateSettings(JSON.parse(raw)) : { ...defaultSettings };
  },
  saveSettings: async (settings: AppSettings): Promise<AppSettings> => {
    const valid = validateSettings(settings);
    localStorage.setItem(settingsKey, JSON.stringify(valid));
    return valid;
  },
  setVolume: async (id: string, value: number): Promise<Device> => {
    if (!Number.isFinite(value) || value < 0 || value > 100)
      throw new Error("Volume must be between 0 and 100.");
    if (!snapshot.demo || !id.startsWith("demo:"))
      throw new Error("System volume control is unavailable on this website.");
    const device = snapshot.devices.find(
      (d) => d.id === id && d.source === "demo",
    );
    const capability = device?.capabilities.find(
      (c) => c.kind === "volume_control" && c.state === "supported",
    );
    if (!device || !capability)
      throw new Error("Feature unavailable for this device.");
    capability.value = value;
    return structuredClone(device);
  },
};
export function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return "Device access was not allowed. You can try again when you are ready.";
  return error instanceof Error
    ? error.message
    : "The operation could not be completed. Please try again.";
}
