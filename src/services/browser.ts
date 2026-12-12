import { isMayaX } from "./hardware/maya";
import { isArctisNova5 } from "./hardware/arctis";
import { isCenturionHeadset } from "./hardware/logitechCenturion";
import { isAtkMouse } from "./hardware/atk";
import { isAtkNk } from "./hardware/atkNk";
import { xviModelFor } from "./hardware/xvi";
import { rapooModelFor } from "./hardware/rapoo";
import { finalmouseModelFor } from "./hardware/finalmouse";
import { isGWolves } from "./hardware/gwolves";
import { isPulsarFamily } from "./hardware/pulsar";
import { isMchose } from "./hardware/mchose";
import { isMchoseV2 } from "./hardware/mchoseV2";
import { isMchoseA5 } from "./hardware/mchoseA5";
import { razerKeyboardModel } from "./hardware/razerKeyboard";
import { isAulaF75 } from "./hardware/aulaF75";
import { isAulaHe } from "./hardware/aulaHe";
import { isAulaHero84 } from "./hardware/aulaHero84";
import { isEgg } from "./hardware/endgame";
import { keychronModelFor } from "./hardware/keychronMouse";
import { isVaxee } from "./hardware/vaxee";
import { isCorsairBragi } from "./hardware/corsair";
import { isGloriousModelI } from "./hardware/gloriousModelI";
import { isGearhub } from "./hardware/gearhub";
import { isEightBitDo } from "./hardware/eightBitDo";
import { isDareu } from "./hardware/dareu";
import { isRedragon } from "./hardware/redragon";
import { isRedragonM690 } from "./hardware/redragonM690";
import { amketteInterface, isAmkette } from "./hardware/amkette";
import { isLogitechG600 } from "./hardware/logitechG600";
import { nxpModelFor } from "./hardware/corsairNxp";
import { isZaunkoenig } from "./hardware/zaunkoenig";
import { viaInterface } from "./hardware/via";
import { hidppInterface } from "./hardware/logitech";
import { razerInterface } from "./hardware/razer";
import { headsetSpecFor } from "./hardware/headsets";
import { steelMouseSpecFor } from "./hardware/steelseriesMice";
import { asusModelFor } from "./hardware/asus";
import { sinoProductFor } from "./hardware/sinowealth";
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
    filters: HidFilter[];
    exclusionFilters?: HidFilter[];
  }): Promise<BrowserHidDevice[]>;
}
type HidFilter = {
  vendorId?: number;
  productId?: number;
  usagePage?: number;
  usage?: number;
};
/**
 * What the browser chooser offers: makers BROKE has drivers for, plus any
 * ordinary mouse or keyboard (recognised, explained if not configurable).
 * The Mac's own sensors, keyboard and trackpad report vendor 0 and are left
 * out, so the list is only real peripherals.
 */
export const chooserFilters: {
  filters: HidFilter[];
  exclusionFilters: HidFilter[];
} = {
  filters: [
    { vendorId: 0x373e }, // LAMZU, RAWM
    { vendorId: 0x37b0 }, // LAMZU
    { vendorId: 0x36a7 }, // WLmouse
    { vendorId: 0x3770 }, // Hitscan
    { vendorId: 0x24ae }, // Rapoo
    { vendorId: 0x361d }, // Finalmouse
    { vendorId: 0x33e4 }, // G-Wolves
    { vendorId: 0x3710 }, // Pulsar
    { vendorId: 0x3837 }, // MCHOSE
    { vendorId: 0x2023, productId: 0xf019 }, // MCHOSE A5 Pro Max cable
    { vendorId: 0x2023, productId: 0xf013 }, // MCHOSE A5 Pro Max 1K receiver
    { vendorId: 0x3367 }, // Endgame Gear
    { vendorId: 0x3057 }, // VAXEE
    { vendorId: 0x0483, productId: 0xa462 }, // Zaunkoenig M3K
    { vendorId: 0x0483, productId: 0xa3cf }, // Zaunkoenig M2K
    { vendorId: 0x3434 }, // Keychron (VIA)
    { vendorId: 0x1038 }, // SteelSeries
    { vendorId: 0x373b }, // ATK / VXE
    { vendorId: 0x3554 }, // CompX (VXE R1, Dragonfly)
    { vendorId: 0x046d }, // Logitech (HID++)
    { vendorId: 0x1532 }, // Razer
    { vendorId: 0x03f0 }, // HP / HyperX headsets
    { vendorId: 0x1b1c }, // Corsair
    { vendorId: 0x0b05 }, // ASUS ROG / TUF mice
    { vendorId: 0x258a }, // SinoWealth (Glorious, Machenike, Marvo, AULA F75)
    { vendorId: 0x0c45, productId: 0x80a2 }, // AULA MINI 60 HE PRO
    { vendorId: 0x0c45, productId: 0x80b2 }, // AULA MINI 60 HE PRO
    { vendorId: 0x372e }, // ByteTech (AULA HERO84 HE)
    { vendorId: 0x3794 }, // Glorious (Model O Eternal)
    { vendorId: 0x22d4, productId: 0x1503 }, // Glorious Model I
    { vendorId: 0x3151, productId: 0x402d }, // GearHub-V5 receiver (AJAZZ, Attack Shark, Lingbao)
    { vendorId: 0x3151, productId: 0x5007 }, // GearHub-V5 8K receiver
    { vendorId: 0x3151, productId: 0x4026 }, // GearHub-V5 mouse on its cable
    { vendorId: 0x2dc8, productId: 0x5206 }, // 8BitDo Retro R8 receiver
    { vendorId: 0x260d, productId: 0x1114 }, // Dareu A950 PRO Mg receiver
    { vendorId: 0x04d9, productId: 0xfc61 }, // Redragon Predator M612
    { vendorId: 0x04d9, productId: 0xfc7a }, // Redragon K1NG 1K M724
    { vendorId: 0x04d9, productId: 0xfc5e }, // Redragon M901 Perdition
    { vendorId: 0x04f3, productId: 0x026e, usagePage: 0x0a }, // Amkette XS cable
    { vendorId: 0x04f3, productId: 0x026f, usagePage: 0x0a }, // Amkette XS receiver
    { usagePage: 0x01, usage: 0x02 }, // any mouse
    { usagePage: 0x01, usage: 0x06 }, // any keyboard
  ],
  exclusionFilters: [{ vendorId: 0 }],
};
export function getHid(): BrowserHid | undefined {
  return (navigator as Navigator & { hid?: BrowserHid }).hid;
}
export function canConnectHid() {
  return window.isSecureContext && !!getHid();
}
const identities = new WeakMap<BrowserHidDevice, string>();
let counter = 0;
const anonymousAudioIds = new WeakMap<MediaDeviceInfo, string>();
// Which product an id belongs to, so the same product is found again after
// a replug or through another of its interfaces.
const models = new Map<string, { vendorId: number; productId: number }>();
function identify(device: BrowserHidDevice) {
  let id = identities.get(device);
  if (!id) {
    id = `webhid:${++counter}`;
    identities.set(device, id);
    models.set(id, { vendorId: device.vendorId, productId: device.productId });
  }
  return id;
}
const sameProduct = (a: BrowserHidDevice, b: BrowserHidDevice) =>
  a.vendorId === b.vendorId &&
  a.productId === b.productId &&
  a.productName === b.productName;
/**
 * One physical product can appear as several HIDDevice objects, one per USB
 * interface (the MAYA X 8K dongle shows three in Chrome). Present it once:
 * keep the interface that says what the product is (mouse or keyboard).
 */
// Interfaces of one product differ in what they carry; two identical
// products repeat the same interfaces. So an interface joins a group only
// if the group has no interface of the same shape yet.
const shape = (d: BrowserHidDevice) =>
  d.collections.map((c) => `${c.usagePage}:${c.usage}`).join(",");
function groupProducts(granted: BrowserHidDevice[]) {
  const groups: BrowserHidDevice[][] = [];
  for (const device of [...new Set(granted)]) {
    const group = groups.find(
      (g) =>
        sameProduct(g[0], device) &&
        !g.some((member) => shape(member) === shape(device)),
    );
    if (group) group.push(device);
    else groups.push([device]);
  }
  return groups.map((group) => {
    const shown =
      group.find((d) => normalizeHid(d).category !== "other") ?? group[0];
    const device = normalizeHid(shown);
    // The VIA raw HID channel is usually its own interface of the product.
    if (group.some(viaInterface)) {
      device.via = true;
      if (device.category === "other") device.category = "keyboard";
    }
    // Razer: the 90-byte control report. Its name tells mouse/keyboard.
    if (group.some(razerInterface)) {
      device.razer = true;
      // A known keyboard id wins: some also carry a mouse collection.
      if (razerKeyboardModel(device)) device.category = "keyboard";
      else if (device.category === "other")
        device.category =
          /blackwidow|huntsman|ornata|cynosa|deathstalker|keyboard|tartarus|orbweaver/i.test(
            device.name,
          )
            ? "keyboard"
            : "mouse";
    }
    // AULA: the vendor interface alone says nothing; the ids do.
    if (isAulaF75(device) || isAulaHe(device) || isAulaHero84(device))
      device.category = "keyboard";
    // Logitech HID++ (also its receivers, whose name says nothing).
    if (group.some(hidppInterface)) {
      device.hidpp = true;
      if (device.category === "other")
        device.category = /keyboard|keys|craft|\bk\d/i.test(device.name)
          ? "keyboard"
          : "mouse";
    }
    return device;
  });
}
/**
 * Chrome removes protected collections (typing, pointing) from a shared
 * device, so a plain keyboard such as the Keychron K3 arrives with only its
 * media-key collection. Its name is then the only hint left. Used for
 * choosing the page only; drivers still check exact IDs and interfaces.
 */
function nameCategory(name: string): Category {
  if (/keychron|keyboard/i.test(name)) return "keyboard";
  if (/\bmouse\b/i.test(name)) return "mouse";
  if (/headset|headphone|arctis/i.test(name)) return "headset";
  return "other";
}
export function normalizeHid(device: BrowserHidDevice): Device {
  const usages = device.collections
    .filter((c) => c.usagePage === 1)
    .map((c) => c.usage);
  const category: Category =
    isArctisNova5(device) ||
    headsetSpecFor(device) ||
    isCenturionHeadset(device)
      ? "headset"
      : k3Variant(device)
        ? "keyboard"
        : isMayaX(device) ||
            steelMouseSpecFor(device) ||
            asusModelFor(device) ||
            sinoProductFor(device) ||
            isAtkMouse(device) ||
            isAtkNk(device) ||
            xviModelFor(device) ||
            rapooModelFor(device) ||
            finalmouseModelFor(device) ||
            isGWolves(device) ||
            isPulsarFamily(device) ||
            isMchose(device) ||
            isMchoseV2(device) ||
            isMchoseA5(device) ||
            isEgg(device) ||
            keychronModelFor(device) ||
            isVaxee(device) ||
            isZaunkoenig(device) ||
            isCorsairBragi(device) ||
            isGloriousModelI(device) ||
            isGearhub(device) ||
            isEightBitDo(device) ||
            isDareu(device) ||
            isRedragon(device) ||
            isRedragonM690(device) ||
            (isAmkette(device) && amketteInterface(device)) ||
            isLogitechG600(device) ||
            nxpModelFor(device) ||
            usages.includes(2)
          ? "mouse"
          : usages.includes(6)
            ? "keyboard"
            : nameCategory(device.productName);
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
        devices.push(...groupProducts(granted));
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
    return (await hid.requestDevice(chooserFilters)).map(identify);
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

/**
 * The granted interface for a listed device. `prefer` picks the interface a
 * driver needs among all interfaces of the same product (for example the
 * MAYA X vendor interface rather than its mouse interface); the listed object
 * itself comes next, then the same product found again after a replug.
 */
export async function findGrantedHid(
  id: string,
  prefer?: (device: BrowserHidDevice) => boolean,
) {
  const devices = (await getHid()?.getDevices()) ?? [];
  const model = models.get(id);
  const product = devices.filter(
    (d) =>
      identify(d) === id ||
      (model &&
        d.vendorId === model.vendorId &&
        d.productId === model.productId),
  );
  return (
    (prefer && product.find(prefer)) ??
    product.find((d) => identify(d) === id) ??
    product[0]
  );
}
/** The product (vendor and product id) behind a device id. */
export function productOf(id: string) {
  return models.get(id) ?? null;
}
