export type Category =
  | "mouse"
  | "keyboard"
  | "audio_output"
  | "headset"
  | "microphone"
  | "monitor"
  | "rgb_controller"
  | "other";
export type CapabilityState =
  | "supported"
  | "read_only"
  | "unsupported"
  | "requires_integration"
  | "unavailable";
export type CapabilityKind =
  | "rgb_control"
  | "brightness_control"
  | "volume_control"
  | "microphone_mute"
  | "dpi_control"
  | "polling_rate_control"
  | "battery_level"
  | "button_remapping";
export interface Capability {
  kind: CapabilityKind;
  state: CapabilityState;
  reason: string;
  value: number | null;
}
export interface Device {
  id: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  category: Category;
  vendorId: number | null;
  productId: number | null;
  connection: string | null;
  connected: boolean;
  source: string;
  capabilities: Capability[];
  /** Has a VIA (QMK raw HID) configuration interface. */
  via?: boolean;
  /** Has a Logitech HID++ interface (device or its receiver). */
  hidpp?: boolean;
  /** Has the Razer 90-byte control report. */
  razer?: boolean;
}
export interface Integration {
  id: string;
  name: string;
  state: "ready" | "unavailable" | "planned" | "demo";
  message: string;
}
export interface Snapshot {
  devices: Device[];
  integrations: Integration[];
  demo: boolean;
}
export interface AppSettings {
  theme: "dark" | "light" | "system";
  refreshInterval: number;
}
export interface AppError {
  code: string;
  message: string;
}
export const categoryLabels: Record<Category, string> = {
  mouse: "Mouse",
  keyboard: "Keyboard",
  headset: "Headset",
  audio_output: "Audio output",
  microphone: "Microphone",
  monitor: "Monitor",
  rgb_controller: "RGB controller",
  other: "Other device",
};
export const capabilityLabels: Record<CapabilityKind, string> = {
  rgb_control: "Lighting",
  brightness_control: "Brightness",
  volume_control: "Volume",
  microphone_mute: "Microphone mute",
  dpi_control: "DPI",
  polling_rate_control: "Polling rate",
  battery_level: "Battery",
  button_remapping: "Button mapping",
};
export const stateLabels: Record<CapabilityState, string> = {
  supported: "Supported",
  read_only: "Read only",
  unsupported: "Unsupported",
  requires_integration: "Requires integration",
  unavailable: "Unavailable",
};
export function isControllable(device: Device) {
  return device.capabilities.some((c) => c.state === "supported");
}
