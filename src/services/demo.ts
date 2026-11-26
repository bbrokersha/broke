import fixtures from "../../fixtures/demo-devices.json";
import type { Device, Snapshot } from "@/types/device";
export function createDemoSnapshot(): Snapshot {
  return {
    devices: structuredClone(fixtures) as Device[],
    demo: true,
    integrations: [
      {
        id: "demo",
        name: "Demo provider",
        state: "demo",
        message: "Five simulated devices. No hardware access.",
      },
    ],
  };
}
