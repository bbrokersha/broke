import { isMayaX } from "./hardware/maya";
import { k3Variant, type HidReport } from "./hardware/keychron";
import type { Device, Integration, Snapshot, Category } from "@/types/device";

// Discovery remains read-only. A separate allowlisted driver opens supported devices.
export interface BrowserHidDevice {
  productName: string;
  vendorId: number;
  productId: number;
  collections: {
    usagePage: number;
    usage: number;
    inputReports?: HidReport[];
    outputReports?: HidReport[];
    featureReports?: HidReport[];
  }[];
}
export interface BrowserHid extends EventTarget {
  getDevices(): Promise<BrowserHidDevice[]>;
  requestDevice(options: {
    filters: Record<string, never>[];
  }): Promise<BrowserHidDevice[]>;
}
export function getHid(): BrowserHid | undefined {
  return (navigator as Navigator & { hid?: BrowserHid }).hid;
}
export function canConnectHid() {
  return window.isSecureContext && !!getHid();
}
const identities = new WeakMap<BrowserHidDevice, string>();
let counter = 0;
const anonymousAudioIds = new WeakMap<MediaDeviceInfo, string>();
function identify(device: BrowserHidDevice) {
  let id = identities.get(device);
  if (!id) {
    id = `webhid:${++counter}`;
    identities.set(device, id);
  }
  return id;
}
export function normalizeHid(device: BrowserHidDevice): Device {
  const usages = device.collections
    .filter((c) => c.usagePage === 1)
    .map((c) => c.usage);
  const category: Category = k3Variant(device)
    ? "keyboard"
    : isMayaX(device) || usages.includes(2)
      ? "mouse"
      : usages.includes(6)
        ? "keyboard"
        : "other";
  return {
    id: identify(device),
    name: device.productName.trim() || "Unnamed HID device",
    manufacturer: null,
    model: device.productName.trim() || null,
    category,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: null,
    connected: true,
    source: "webhid",
    capabilities:
      category === "mouse"
        ? [
            {
              kind: "dpi_control",
              state: "requires_integration",
              reason: isMayaX(device)
                ? "Read, switch and edit active DPI presets in MAYA X controls. Physical compatibility is pending."
                : "No verified driver is available for this model. Browser permission alone does not enable DPI control.",
              value: null,
            },
            {
              kind: "polling_rate_control",
              state: "requires_integration",
              reason: isMayaX(device)
                ? "Use MAYA X controls to validate the interface and read the current rate before applying a change. Physical compatibility is not yet confirmed."
                : "Changing this setting requires a verified write driver for this model.",
              value: null,
            },
          ]
        : [],
  };
}
export function normalizeAudio(device: MediaDeviceInfo): Device {
  const isInput = device.kind === "audioinput";
  let endpointId = device.deviceId;
  if (!endpointId) {
    endpointId = anonymousAudioIds.get(device) ?? `anonymous:${++counter}`;
    anonymousAudioIds.set(device, endpointId);
  }
  return {
    id: `media:${device.kind}:${endpointId}`,
    name:
      device.label.trim() ||
      (isInput
        ? "Microphone · name hidden by browser"
        : "Audio output · name hidden by browser"),
    manufacturer: null,
    model: null,
    category: isInput ? "microphone" : "audio_output",
    vendorId: null,
    productId: null,
    connection: null,
    connected: true,
    source: "browser_audio",
    capabilities: [
      {
        kind: "volume_control",
        state: "unavailable",
        reason:
          "Websites cannot change system-wide endpoint volume. This device is listed for information only.",
        value: null,
      },
    ],
  };
}
export async function discoverBrowser(): Promise<Snapshot> {
  const devices: Device[] = [];
  const integrations: Integration[] = [];
  // Independent provider failures must not hide another provider's results.
  await Promise.all([
    (async () => {
      const hid = getHid();
      if (!canConnectHid() || !hid) {
        integrations.push({
          id: "webhid",
          name: "WebHID",
          state: "unavailable",
          message:
            "WebHID is unavailable here. Use a supporting desktop browser over HTTPS or localhost.",
        });
        return;
      }
      try {
        const granted = await hid.getDevices();
        devices.push(...granted.map(normalizeHid));
        integrations.push({
          id: "webhid",
          name: "WebHID",
          state: "ready",
          message:
            "Read-only information for devices you allow. Standard keyboard and mouse input is protected by the browser.",
        });
      } catch {
        integrations.push({
          id: "webhid",
          name: "WebHID",
          state: "unavailable",
          message:
            "Browser policy or device permissions blocked HID discovery.",
        });
      }
    })(),
    (async () => {
      if (!navigator.mediaDevices?.enumerateDevices) {
        integrations.push({
          id: "audio",
          name: "Browser audio",
          state: "unavailable",
          message:
            "Audio device information is unavailable in this browser context.",
        });
        return;
      }
      try {
        const endpoints = await navigator.mediaDevices.enumerateDevices();
        devices.push(
          ...endpoints
            .filter((d) => ["audioinput", "audiooutput"].includes(d.kind))
            .map(normalizeAudio),
        );
        integrations.push({
          id: "audio",
          name: "Browser audio",
          state: "ready",
          message:
            "Only endpoints exposed by your browser. Names may be hidden; system volume is not accessible. No microphone recording is requested.",
        });
      } catch {
        integrations.push({
          id: "audio",
          name: "Browser audio",
          state: "unavailable",
          message: "Your browser did not allow audio device enumeration.",
        });
      }
    })(),
  ]);
  integrations.push({
    id: "lighting",
    name: "Lighting & displays",
    state: "unavailable",
    message:
      "No verified RGB or monitor driver is included. Browser access does not grant OpenRGB or DDC/CI control.",
  });
  return {
    devices: [...new Map(devices.map((d) => [d.id, d])).values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
    integrations: integrations.sort((a, b) => a.id.localeCompare(b.id)),
    demo: false,
  };
}
export async function requestHidAccess(): Promise<string[]> {
  const hid = getHid();
  if (!canConnectHid() || !hid)
    throw new Error(
      "WebHID needs a supporting desktop browser over HTTPS or localhost.",
    );
  // Called directly from a user gesture. Never automatically request permission.
  try {
    return (await hid.requestDevice({ filters: [] })).map(identify);
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError")
      return [];
    throw error;
  }
}
export function subscribeToDevices(onChange: () => void): () => void {
  const hid = getHid();
  const media = navigator.mediaDevices;
  hid?.addEventListener("connect", onChange);
  hid?.addEventListener("disconnect", onChange);
  media?.addEventListener?.("devicechange", onChange);
  return () => {
    hid?.removeEventListener("connect", onChange);
    hid?.removeEventListener("disconnect", onChange);
    media?.removeEventListener?.("devicechange", onChange);
  };
}

export async function findGrantedHid(id: string) {
  const devices = (await getHid()?.getDevices()) ?? [];
  return devices.find((device) => identify(device) === id);
}
