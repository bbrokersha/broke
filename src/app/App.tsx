import { MouseConsole } from "@/components/controls/MouseConsole";
import { HeadsetConsole } from "@/components/controls/HeadsetConsole";
import { LogitechHeadsetConsole } from "@/components/controls/LogitechHeadsetConsole";
import { isCenturionProduct } from "@/services/hardware/logitechCenturion";
import { AtkConsole } from "@/components/controls/AtkConsole";
import { AtkNkConsole } from "@/components/controls/AtkNkConsole";
import { XviConsole } from "@/components/controls/XviConsole";
import { xviModelFor } from "@/services/hardware/xvi";
import { RapooConsole } from "@/components/controls/RapooConsole";
import { rapooModelFor } from "@/services/hardware/rapoo";
import { FinalmouseConsole } from "@/components/controls/FinalmouseConsole";
import { VaxeeConsole } from "@/components/controls/VaxeeConsole";
import { CorsairConsole } from "@/components/controls/CorsairConsole";
import { GloriousConsole } from "@/components/controls/GloriousConsole";
import { GearhubConsole } from "@/components/controls/GearhubConsole";
import { EightBitDoConsole } from "@/components/controls/EightBitDoConsole";
import { DareuConsole } from "@/components/controls/DareuConsole";
import { RedragonConsole } from "@/components/controls/RedragonConsole";
import { ZaunkoenigConsole } from "@/components/controls/ZaunkoenigConsole";
import { isVaxee } from "@/services/hardware/vaxee";
import { isCorsairBragi } from "@/services/hardware/corsair";
import { isGloriousModelI } from "@/services/hardware/gloriousModelI";
import { isGearhub } from "@/services/hardware/gearhub";
import { isEightBitDo } from "@/services/hardware/eightBitDo";
import { isDareu } from "@/services/hardware/dareu";
import { isRedragon } from "@/services/hardware/redragon";
import { isRedragonM690 } from "@/services/hardware/redragonM690";
import { RedragonM690Console } from "@/components/controls/RedragonM690Console";
import { isAmkette } from "@/services/hardware/amkette";
import { AmketteConsole } from "@/components/controls/AmketteConsole";
import { isLogitechG600 } from "@/services/hardware/logitechG600";
import { LogitechG600Console } from "@/components/controls/LogitechG600Console";
import { nxpModelFor } from "@/services/hardware/corsairNxp";
import { CorsairNxpConsole } from "@/components/controls/CorsairNxpConsole";
import { hidpp10ModelFor } from "@/services/hardware/logitechHidpp10";
import { LogitechHidpp10Console } from "@/components/controls/LogitechHidpp10Console";
import { zaunkoenigModelFor } from "@/services/hardware/zaunkoenig";
import { finalmouseModelFor } from "@/services/hardware/finalmouse";
import { GWolvesConsole } from "@/components/controls/GWolvesConsole";
import { isGWolves } from "@/services/hardware/gwolves";
import { PulsarConsole } from "@/components/controls/PulsarConsole";
import { isPulsarFamily } from "@/services/hardware/pulsar";
import { MchoseConsole } from "@/components/controls/MchoseConsole";
import { isMchose } from "@/services/hardware/mchose";
import { isMchoseV2 } from "@/services/hardware/mchoseV2";
import { MchoseV2Console } from "@/components/controls/MchoseV2Console";
import { isMchoseA5 } from "@/services/hardware/mchoseA5";
import { MchoseA5Console } from "@/components/controls/MchoseA5Console";
import { EggConsole } from "@/components/controls/EggConsole";
import { isEgg } from "@/services/hardware/endgame";
import { KeychronMouseConsole } from "@/components/controls/KeychronMouseConsole";
import { keychronModelFor } from "@/services/hardware/keychronMouse";
import { isAtkMouse } from "@/services/hardware/atk";
import { isAtkNk } from "@/services/hardware/atkNk";
import { isArctisNova5 } from "@/services/hardware/arctis";
import { isMayaX } from "@/services/hardware/maya";
import { MouseSettings } from "@/components/controls/MouseSettings";
import { KeyboardSettings } from "@/components/controls/KeyboardSettings";
import { KeyTester } from "@/components/controls/KeyTester";
import { ViaConsole } from "@/components/controls/ViaConsole";
import { LogitechConsole } from "@/components/controls/LogitechConsole";
import { RazerConsole } from "@/components/controls/RazerConsole";
import { RazerKeyboardConsole } from "@/components/controls/RazerKeyboardConsole";
import { razerKeyboardModel } from "@/services/hardware/razerKeyboard";
import { isAulaF75 } from "@/services/hardware/aulaF75";
import { isAulaHe } from "@/services/hardware/aulaHe";
import { isAulaHero84 } from "@/services/hardware/aulaHero84";
import {
  AulaF75Console,
  AulaHeConsole,
  AulaHero84Console,
} from "@/components/controls/AulaConsole";
import { HeadsetSpecConsole } from "@/components/controls/HeadsetSpecConsole";
import { SteelMouseConsole } from "@/components/controls/SteelMouseConsole";
import { steelMouseSpecFor } from "@/services/hardware/steelseriesMice";
import { AsusConsole } from "@/components/controls/AsusConsole";
import { asusModelFor } from "@/services/hardware/asus";
import { SinoConsole } from "@/components/controls/SinoConsole";
import { sinoProductFor } from "@/services/hardware/sinowealth";
import { headsetSpecFor } from "@/services/hardware/headsets";
import { FnGuide } from "@/components/controls/FnGuide";
import { k3Variant } from "@/services/hardware/keychron";
import { DeviceDetails } from "@/components/controls/DeviceDetails";
import { PixelText } from "@/components/PixelText";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { PersistentDevices } from "@/components/PersistentDevices";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useReducedMotion,
} from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Headphones,
  Keyboard,
  LoaderCircle,
  Mouse,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { DeviceChoice, choices } from "@/components/DeviceChoice";
import { DeviceSpecs } from "@/components/DeviceSpecs";
import { type DeviceKind } from "@/components/DeviceSculpture";
import { useDevices } from "@/stores/devices";
import { liveDevice, pageFor, savedKey, useSaved } from "@/stores/saved";
import { canConnectHid, subscribeToDevices } from "@/services/browser";
import type { Device } from "@/types/device";
// The K3 Pro keeps its own, physically designed keymap panel.
const isK3Pro = (d: Device) =>
  d.vendorId !== null &&
  d.productId !== null &&
  !!k3Variant({ vendorId: d.vendorId, productId: d.productId });
export function matchesKind(device: Device, kind: DeviceKind) {
  return kind === "headphones"
    ? ["headset", "audio_output"].includes(device.category)
    : device.category === kind;
}
function DeviceSelection({
  kind,
  onBack,
}: {
  kind: DeviceKind;
  onBack: () => void;
}) {
  const {
    devices,
    integrations,
    busy,
    error,
    selectedId,
    select,
    connect,
    refresh,
  } = useDevices();
  const reduce = useReducedMotion();
  const choice = choices.find((c) => c.kind === kind)!;
  const exact = devices.filter((d) => matchesKind(d, kind));
  // A recognised headset says more than the browser's anonymous audio
  // outputs, so when one is shared it is the only entry.
  const headsets = exact.filter((d) => d.source === "webhid");
  const others =
    kind === "headphones"
      ? []
      : devices.filter((d) => d.source === "webhid" && d.category === "other");
  const visible =
    kind === "headphones" && headsets.length ? headsets : [...exact, ...others];
  const selected = visible.find((d) => d.id === selectedId);
  // One recognised device: open it straight away (no extra click).
  const only = visible.length === 1 && visible[0].category !== "other";
  useEffect(() => {
    if (only && !selected) select(visible[0].id);
  }, [only, selected, visible, select]);
  const integration = integrations.find(
    (i) => i.id === (kind === "headphones" ? "audio" : "webhid"),
  );
  return (
    <motion.section
      className={`selection-view selection-${kind}`}
      aria-label={`${choice.label} selection`}
      initial={false}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -14 }}
      transition={{ duration: 0 }}
    >
      <button
        className="back-button"
        onClick={onBack}
        // Move focus only after in-app navigation; a direct link keeps the
        // page's natural focus start instead of showing a stray focus ring.
        autoFocus={document.documentElement.classList.contains("has-navigated")}
      >
        <ArrowLeft size={16} />
        All devices<span>ESC</span>
      </button>
      <div className="selection-body">
        <div
          className="selected-art configuration-model-slot"
          aria-label="Interactive device presentation"
        >
          <span className="slot-word" aria-hidden="true">
            {kind}
          </span>
        </div>
        <motion.div
          className="selection-content"
          initial={reduce ? false : { clipPath: "inset(0 100% 0 0)", x: 24 }}
          animate={{ clipPath: "inset(0 0% 0 0)", x: 0 }}
          transition={{
            duration: reduce ? 0 : 0.6,
            delay: reduce ? 0 : 0.18,
            ease: [0.22, 1, 0.36, 1],
          }}
        >
          {selected && (
            <span className="selection-eyebrow">{choice.label}</span>
          )}
          <h1>{selected ? selected.name : choice.label}</h1>
          {!selected && (
            <p className="selection-description">
              {kind === "headphones"
                ? "Choose an audio output available to this browser."
                : "Choose your device. Keep everything else simple."}
            </p>
          )}
          <div className="device-picker" aria-busy={busy}>
            <div className="picker-heading">
              <span>{busy ? "Looking for devices…" : "Available devices"}</span>
              <button
                className="refresh-button"
                aria-label="Refresh devices"
                title="Refresh devices"
                onClick={refresh}
                disabled={busy}
              >
                <RotateCcw size={14} className={busy ? "spin" : ""} />
              </button>
            </div>
            {visible.length > 0 ? (
              <div className="available-list">
                {visible.map((device) => (
                  <button
                    className="available-device"
                    key={device.id}
                    onClick={() => select(device.id)}
                    aria-pressed={selectedId === device.id}
                  >
                    <span className="device-indicator" />
                    <span>
                      <strong>{device.name}</strong>
                      <small>
                        {device.category === "audio_output"
                          ? "Browser audio output"
                          : device.category === "other"
                            ? "HID device · type not reported"
                            : "Permitted HID device"}
                      </small>
                    </span>
                    {selectedId === device.id ? (
                      <Check size={17} />
                    ) : (
                      <ChevronRight size={17} />
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div className="picker-empty">
                <span className="empty-orbit" aria-hidden="true" />
                <p>{busy ? "One moment." : "No available devices yet."}</p>
              </div>
            )}
          </div>
          {error && (
            <p className="selection-error" role="alert">
              {error}
            </p>
          )}
          {selected ? (
            <p className="selection-confirmation" role="status">
              <Check size={14} />
              <span>
                {kind === "keyboard" ||
                (kind === "mouse" && isMayaX(selected)) ||
                (kind === "headphones" && isArctisNova5(selected)) ||
                (kind === "mouse" && isAtkMouse(selected)) ||
                (kind === "mouse" && isAtkNk(selected)) ||
                (kind === "mouse" && xviModelFor(selected)) ||
                (kind === "mouse" && rapooModelFor(selected)) ||
                (kind === "mouse" && finalmouseModelFor(selected)) ||
                (kind === "mouse" && isGWolves(selected)) ||
                (kind === "mouse" && isPulsarFamily(selected)) ||
                (kind === "mouse" && isMchose(selected)) ||
                (kind === "mouse" && isMchoseV2(selected)) ||
                (kind === "mouse" && isMchoseA5(selected)) ||
                (kind === "mouse" && isEgg(selected)) ||
                (kind === "mouse" && keychronModelFor(selected)) ||
                (kind === "mouse" && isVaxee(selected)) ||
                (kind === "mouse" && zaunkoenigModelFor(selected)) ||
                (kind === "mouse" && isCorsairBragi(selected)) ||
                (kind === "mouse" && isGloriousModelI(selected)) ||
                (kind === "mouse" && isGearhub(selected)) ||
                (kind === "mouse" && isEightBitDo(selected)) ||
                (kind === "mouse" && isDareu(selected)) ||
                (kind === "mouse" && isRedragon(selected)) ||
                (kind === "mouse" && isRedragonM690(selected)) ||
                (kind === "mouse" && isAmkette(selected)) ||
                (kind === "mouse" && isLogitechG600(selected)) ||
                (kind === "mouse" && nxpModelFor(selected))
                  ? "Selected in BROKE. See configuration status below."
                  : "Selected in BROKE. Device settings are unchanged."}
              </span>
            </p>
          ) : null}
          {kind === "mouse" &&
            selected &&
            selected.vendorId !== null &&
            selected.productId !== null &&
            isMayaX({
              vendorId: selected.vendorId,
              productId: selected.productId,
            }) && <MouseConsole key={selected.id} device={selected} />}
          {kind === "headphones" && selected && headsetSpecFor(selected) && (
            <HeadsetSpecConsole key={selected.id} device={selected} />
          )}
          {kind === "headphones" && selected && isArctisNova5(selected) && (
            <HeadsetConsole key={selected.id} device={selected} />
          )}
          {kind === "headphones" &&
            selected &&
            isCenturionProduct(selected) && (
              <LogitechHeadsetConsole key={selected.id} device={selected} />
            )}
          {(kind === "mouse" || kind === "keyboard") &&
            selected?.razer &&
            !(kind === "keyboard" && razerKeyboardModel(selected)) && (
              <RazerConsole key={selected.id} device={selected} />
            )}
          {kind === "keyboard" && selected && razerKeyboardModel(selected) && (
            <RazerKeyboardConsole key={selected.id} device={selected} />
          )}
          {(kind === "mouse" || kind === "keyboard") &&
            selected?.hidpp &&
            !hidpp10ModelFor(selected) && (
              <LogitechConsole key={selected.id} device={selected} />
            )}
          {kind === "mouse" && selected && hidpp10ModelFor(selected) && (
            <LogitechHidpp10Console key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && steelMouseSpecFor(selected) && (
            <SteelMouseConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && asusModelFor(selected) && (
            <AsusConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && sinoProductFor(selected) && (
            <SinoConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isAtkMouse(selected) && (
            <AtkConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isAtkNk(selected) && (
            <AtkNkConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && xviModelFor(selected) && (
            <XviConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isGWolves(selected) && (
            <GWolvesConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isMchose(selected) && (
            <MchoseConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isMchoseV2(selected) && (
            <MchoseV2Console key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isMchoseA5(selected) && (
            <MchoseA5Console key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && keychronModelFor(selected) && (
            <KeychronMouseConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isEgg(selected) && (
            <EggConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isPulsarFamily(selected) && (
            <PulsarConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && finalmouseModelFor(selected) && (
            <FinalmouseConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && rapooModelFor(selected) && (
            <RapooConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isVaxee(selected) && (
            <VaxeeConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && zaunkoenigModelFor(selected) && (
            <ZaunkoenigConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isCorsairBragi(selected) && (
            <CorsairConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isGloriousModelI(selected) && (
            <GloriousConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isGearhub(selected) && (
            <GearhubConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isEightBitDo(selected) && (
            <EightBitDoConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isDareu(selected) && (
            <DareuConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isRedragon(selected) && (
            <RedragonConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isRedragonM690(selected) && (
            <RedragonM690Console key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isAmkette(selected) && (
            <AmketteConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && isLogitechG600(selected) && (
            <LogitechG600Console key={selected.id} device={selected} />
          )}
          {kind === "mouse" && selected && nxpModelFor(selected) && (
            <CorsairNxpConsole key={selected.id} device={selected} />
          )}
          {kind === "mouse" &&
            !(
              selected &&
              (isMayaX(selected) ||
                selected.hidpp ||
                selected.razer ||
                steelMouseSpecFor(selected) ||
                asusModelFor(selected) ||
                sinoProductFor(selected) ||
                isAtkMouse(selected) ||
                isAtkNk(selected) ||
                xviModelFor(selected) ||
                rapooModelFor(selected) ||
                finalmouseModelFor(selected) ||
                isGWolves(selected) ||
                isPulsarFamily(selected) ||
                isMchose(selected) ||
                isMchoseV2(selected) ||
                isMchoseA5(selected) ||
                isEgg(selected) ||
                keychronModelFor(selected) ||
                isVaxee(selected) ||
                zaunkoenigModelFor(selected) ||
                isCorsairBragi(selected) ||
                isGloriousModelI(selected) ||
                isGearhub(selected) ||
                isEightBitDo(selected) ||
                isDareu(selected) ||
                isRedragon(selected) ||
                isRedragonM690(selected) ||
                isAmkette(selected) ||
                isLogitechG600(selected) ||
                nxpModelFor(selected))
            ) && <MouseSettings />}
          {kind === "keyboard" && selected && isAulaF75(selected) && (
            <AulaF75Console key={selected.id} device={selected} />
          )}
          {kind === "keyboard" && selected && isAulaHe(selected) && (
            <AulaHeConsole key={selected.id} device={selected} />
          )}
          {kind === "keyboard" && selected && isAulaHero84(selected) && (
            <AulaHero84Console key={selected.id} device={selected} />
          )}
          {selected &&
            kind === "keyboard" &&
            !selected.hidpp &&
            !selected.razer &&
            !isAulaF75(selected) &&
            !isAulaHe(selected) &&
            !isAulaHero84(selected) &&
            (selected.via && !isK3Pro(selected) ? (
              <ViaConsole key={selected.id} device={selected} />
            ) : (
              <KeyboardSettings key={selected.id} device={selected} />
            ))}
          {kind === "keyboard" && <KeyTester />}
          {kind === "keyboard" &&
            selected &&
            /keychron k3/i.test(selected.name) &&
            !(
              selected.vendorId !== null &&
              selected.productId !== null &&
              k3Variant({
                vendorId: selected.vendorId,
                productId: selected.productId,
              })
            ) && <FnGuide />}
          {selected && (
            <DeviceDetails
              device={selected}
              showCapabilities={kind !== "keyboard"}
            />
          )}
          {kind !== "headphones" && (
            <button
              className="connect-button"
              disabled={busy || !canConnectHid()}
              onClick={connect}
            >
              {busy ? <LoaderCircle size={16} className="spin" /> : null}Choose
              in browser
              <ArrowRight size={16} />
            </button>
          )}
          <p className="permission-note">
            {kind === "headphones"
              ? "The browser may hide output names. Selecting here does not change your system audio."
              : !canConnectHid()
                ? "Device access needs a browser with WebHID, such as desktop Chrome or Edge."
                : "Your browser asks before sharing a device. Some standard mice and keyboards are protected."}
          </p>
          {integration?.state === "unavailable" && (
            <p className="provider-note">{integration.message}</p>
          )}
        </motion.div>
      </div>
    </motion.section>
  );
}
const order: DeviceKind[] = ["headphones", "mouse", "keyboard"];
/** One device's time on the home stage: its show (stageShow.ts, about
 *  5.5 s) and a short look at the finished device. */
const TURN_MS = 6000;
/** One of these opens the home page; picked once per visit. */
const headlines = [
  "Tune every device you own.",
  "Your gear, set up your way.",
  "Every setting, one place.",
  "Plug in. Make it yours.",
  "Small changes, big difference.",
  "Made to fit your hands.",
  "Your desk, finely tuned.",
  "Quiet tools for loud setups.",
];
const headline = headlines[Math.floor(Math.random() * headlines.length)];
const kindIcon: Record<DeviceKind, typeof Mouse> = {
  mouse: Mouse,
  keyboard: Keyboard,
  headphones: Headphones,
};
/**
 * The one way in: the browser asks which device to share, BROKE works out
 * what it is and opens its controls. Devices opened before are kept in this
 * browser (stores/saved.ts) and listed under the button; one still shared
 * opens without any prompt (getDevices).
 */
function ConnectBar({
  onOpen,
  buttonRef,
}: {
  onOpen: (kind: DeviceKind) => void;
  buttonRef: (element: HTMLButtonElement | null) => void;
}) {
  const { devices, error, connect, select } = useDevices();
  const { saved, forget } = useSaved();
  // Only the visitor's own request shows progress; the quiet look for
  // devices shared before (on arrival) must not flicker the button.
  const [busy, setBusy] = useState(false);
  const reduce = useReducedMotion();
  const [note, setNote] = useState<string | null>(null);
  const open = (device: Device) => {
    select(device.id);
    onOpen(pageFor(device)!);
  };
  const ask = async () => {
    setNote(null);
    setBusy(true);
    const device = await connect().finally(() => setBusy(false));
    if (!device) return;
    if (pageFor(device)) open(device);
    else
      setNote(
        `${device.name} is shared, but BROKE cannot tell what it is. Nothing was changed.`,
      );
  };
  const supported = canConnectHid();
  // Saved devices first (most recent first), then recognised devices this
  // browser already shares that were never opened here.
  const shared = devices.filter((d) => d.source === "webhid" && pageFor(d));
  const entries = [
    ...saved.map((entry) => ({
      key: entry.key,
      name: entry.name,
      kind: entry.kind,
      live: liveDevice(entry, shared),
      saved: true,
    })),
    ...shared
      .filter(
        (d) =>
          d.vendorId === null ||
          d.productId === null ||
          !saved.some((e) => e.key === savedKey(d.vendorId!, d.productId!)),
      )
      .map((d) => ({
        key: d.id,
        name: d.name,
        kind: pageFor(d)!,
        live: d,
        saved: false,
      })),
  ];
  return (
    <motion.div
      className="connect-bar"
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.55, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
    >
      <button
        ref={buttonRef}
        className="connect-hero"
        disabled={busy || !supported}
        aria-describedby="connect-note"
        onClick={() => void ask()}
      >
        {busy ? (
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
        ) : (
          <Plus size={16} aria-hidden="true" className="connect-plus" />
        )}
        <span className="connect-label">Add device</span>
      </button>
      <p id="connect-note" className="connect-note">
        {!supported
          ? "Device access needs desktop Chrome or Edge. Everything else works here."
          : "Use a cable or the 2.4 GHz receiver. BROKE tells what it is and opens its controls."}
      </p>
      <div className="connect-links">
        <button type="button" onClick={() => onOpen("headphones")}>
          Headphones? See audio outputs
        </button>
      </div>
      {(note || error) && (
        <p className="connect-error" role="alert">
          {note ?? error}
        </p>
      )}
      {entries.length > 0 && (
        <section className="saved-devices" aria-label="Your devices">
          <h2>Your devices</h2>
          <ul>
            {entries.map((entry) => {
              const Icon = kindIcon[entry.kind];
              return (
                <li key={entry.key} className="saved-device">
                  <button
                    type="button"
                    className="saved-open"
                    aria-label={`Open ${entry.name}`}
                    data-live={entry.live ? "" : undefined}
                    disabled={busy || (!entry.live && !supported)}
                    onClick={() => void (entry.live ? open(entry.live) : ask())}
                  >
                    <span className="saved-icon" aria-hidden="true">
                      <Icon size={18} strokeWidth={1.5} />
                    </span>
                    <span className="saved-text">
                      <strong>{entry.name}</strong>
                      <small>
                        <i aria-hidden="true" />
                        {entry.live ? "Ready" : "Not connected"}
                      </small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                  {entry.saved && (
                    <button
                      type="button"
                      className="saved-forget"
                      aria-label={`Forget ${entry.name}`}
                      title="Forget on this browser"
                      onClick={() => forget(entry.key)}
                    >
                      <X size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </motion.div>
  );
}
export function App() {
  const fromHash = () => {
    const value = location.hash.slice(1);
    return (
      ["headphones", "mouse", "keyboard"].includes(value) ? value : null
    ) as DeviceKind | null;
  };
  const [kind, updateKind] = useState<DeviceKind | null>(fromHash);
  // The device shown on the home stage; follows hover/focus on the name list.
  const [current, setCurrent] = useState<DeviceKind>(
    () => fromHash() ?? "headphones",
  );
  // The desktop split view pins the model to the viewport. Start every
  // transition from the top so page and viewport coordinates coincide.
  const alignForSplit = () => {
    // Remember where the page was so the opening starts from the card as seen.
    document.documentElement.dataset.fromScroll = String(window.scrollY);
    if (window.matchMedia("(min-width: 901px)").matches && window.scrollY)
      window.scrollTo(0, 0);
  };
  const setKind = (value: DeviceKind | null) => {
    document.documentElement.classList.add("has-navigated");
    alignForSplit();
    if (value) setCurrent(value);
    history.pushState(
      null,
      "",
      value ? `#${value}` : location.pathname + location.search,
    );
    updateKind(value);
  };
  useEffect(() => {
    const sync = () => {
      alignForSplit();
      const next = fromHash();
      if (next) setCurrent(next);
      updateKind(next);
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const restoreFocus = useRef<DeviceKind | null>(null);
  const reduce = useReducedMotion();
  const refresh = useDevices((s) => s.refresh);
  useEffect(() => {
    if (reduce) return;
    const echo = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || document.hidden) return;
      document
        .querySelectorAll<HTMLElement>(".keycap")
        .forEach((key, index) => {
          key.getAnimations().forEach((a) => a.cancel());
          key.animate(
            [
              { transform: "translateY(0)" },
              { transform: "translateY(-3px)", offset: 0.4 },
              { transform: "translateY(0)" },
            ],
            { duration: 280, delay: (index % 12) * 12, easing: "ease-out" },
          );
        });
    };
    window.addEventListener("keydown", echo);
    return () => window.removeEventListener("keydown", echo);
  }, [reduce]);
  const back = () => {
    restoreFocus.current = kind;
    setKind(null);
  };
  // Home: the stage changes device on its own, like a showreel; nobody
  // picks what is shown. Resting the pointer on the device holds it (that is
  // also where a click opens it), and so does keyboard focus on it. With
  // reduced motion the devices still take turns, only without the show, so
  // every page stays reachable.
  const [held, setHeld] = useState(false);
  // A pause keeps what is left of the turn (the bar stops where it is).
  const turnLeft = useRef(TURN_MS),
    turnOf = useRef(current);
  const step = (by: number) =>
    setCurrent(
      (c) => order[(order.indexOf(c) + by + order.length) % order.length],
    );
  useEffect(() => {
    if (turnOf.current !== current || kind) {
      turnOf.current = current;
      turnLeft.current = TURN_MS;
    }
    if (kind || held) return;
    // A turn counts from the moment its device is on screen: its model is
    // loaded and its show ready (or it has an illustration instead), so a
    // slow first load never eats the first device's turn.
    const seen = () => {
      const device = document.querySelector(
        `[data-persistent-device="${current}"]`,
      );
      return (
        !device ||
        !!device.querySelector("[data-fallback]") ||
        !!device.querySelector(
          '.device-viewer[data-ready="true"] canvas:not([data-waiting="true"])',
        )
      );
    };
    let started = 0,
      timer = 0;
    const tick = () => {
      if (!started) {
        if (!seen()) {
          timer = window.setTimeout(tick, 250);
          return;
        }
        started = performance.now();
        timer = window.setTimeout(tick, turnLeft.current);
        return;
      }
      // A device still flying back from its page finishes first.
      if (document.querySelector(".persistent-device.is-split"))
        timer = window.setTimeout(tick, 1000);
      else step(1);
    };
    tick();
    return () => {
      window.clearTimeout(timer);
      if (started)
        turnLeft.current = Math.max(
          300,
          turnLeft.current - (performance.now() - started),
        );
    };
  }, [kind, held, current]);
  // The arrows (and ←/→ on the home page) move the showreel by hand.
  useEffect(() => {
    if (kind) return;
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [kind]);
  useEffect(() => {
    if (kind) setHeld(false);
  }, [kind]);
  // Recognise devices shared on an earlier visit (no permission prompt).
  useEffect(() => {
    if (!kind) void refresh();
  }, [kind, refresh]);
  useEffect(() => {
    document.title = "BROKE — Choose your device";
    document.documentElement.dataset.theme = "dark";
  }, []);
  useEffect(() => {
    if (!kind) return;
    void refresh();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        restoreFocus.current = kind;
        setKind(null);
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [kind, refresh]);
  useEffect(() => {
    if (!kind) return;
    let pending = false;
    let disposed = false;
    const flush = () => {
      if (disposed || !pending || document.hidden || useDevices.getState().busy)
        return;
      pending = false;
      void refresh();
    };
    const removeEvents = subscribeToDevices(() => {
      pending = true;
      flush();
    });
    const removeStore = useDevices.subscribe(flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      disposed = true;
      removeEvents();
      removeStore();
      document.removeEventListener("visibilitychange", flush);
    };
  }, [kind, refresh]);
  return (
    <MotionConfig reducedMotion="user">
      <div className="minimal-app">
        <header className="site-header">
          <a
            className="wordmark"
            href="#"
            aria-label="BROKE home"
            onClick={(event) => {
              event.preventDefault();
              if (kind) back();
            }}
          >
            <svg
              width="27"
              height="27"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M5 4h12v4h5v6h-5v2h5v7h-5v2H5V4Zm5 5v4h7V9h-7Zm0 9v3h7v-3h-7Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            BROKE
          </a>
        </header>
        <main className="main-stage">
          <>
            {kind ? (
              <DeviceSelection key={kind} kind={kind} onBack={back} />
            ) : (
              <motion.section
                key="chooser"
                className="chooser"
                aria-labelledby="chooser-title"
                initial={false}
                animate={{ opacity: 1 }}
                exit={
                  reduce
                    ? { opacity: 0 }
                    : { opacity: 0, y: -20, filter: "blur(0px)" }
                }
                transition={{ duration: reduce ? 0 : 0.22 }}
              >
                <div className="intro">
                  <h1 id="chooser-title">
                    <motion.span
                      initial={reduce ? false : { y: "110%", rotate: 3 }}
                      animate={{ y: 0, rotate: 0 }}
                      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <PixelText text={headline} />
                    </motion.span>
                  </h1>
                  <motion.p
                    className="intro-subtitle"
                    initial={reduce ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.2, duration: 0.7 }}
                  >
                    Plug it in. BROKE works out the rest.
                  </motion.p>
                </div>
                <DeviceSpecs
                  key={current}
                  kind={current}
                  className="stage-specs"
                />
                <div className="device-choices">
                  {choices.map((choice, index) => (
                    <DeviceChoice
                      {...choice}
                      index={index}
                      key={choice.kind}
                      current={current === choice.kind}
                    />
                  ))}
                </div>
                {/* Arrows on either side of the stage move the showreel. */}
                <div className="stage-nav">
                  <button
                    type="button"
                    className="stage-arrow"
                    aria-label="Previous device"
                    onClick={() => step(-1)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M10 3 5 8l5 5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="stage-arrow"
                    aria-label="Next device"
                    onClick={() => step(1)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="m6 3 5 5-5 5" />
                    </svg>
                  </button>
                </div>
                <ConnectBar
                  onOpen={setKind}
                  buttonRef={(element) => {
                    if (element && restoreFocus.current) {
                      element.focus({ preventScroll: true });
                      restoreFocus.current = null;
                    }
                  }}
                />
              </motion.section>
            )}
          </>
        </main>
        <PersistentDevices selected={kind} current={current} onHold={setHeld} />
      </div>
    </MotionConfig>
  );
}
