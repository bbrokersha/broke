import { useEffect, useRef, useState } from "react";
import { ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  headsetInterface,
  headsetSpecFor,
  readHeadset,
  sendHeadset,
  type HeadsetHid,
  type HeadsetSend,
  type HeadsetStatus,
} from "@/services/hardware/headsets";
import type { Device } from "@/types/device";

const PART = "headphones";

/**
 * Headsets described from HeadsetControl. Battery and ChatMix are read;
 * every other setting is write-only on these headsets and is marked as
 * sent, not confirmed.
 */
export function HeadsetSpecConsole({ device }: { device: Device }) {
  const spec = headsetSpecFor(device)!;
  const busyRef = useRef(false);
  const [status, setStatus] = useState<HeadsetStatus | null>(null);
  const [sidetone, setSidetone] = useState(0);
  const [minutes, setMinutes] = useState(spec.inactive?.minutes[3] ?? 0);
  const [lights, setLights] = useState(1);
  const [voice, setVoice] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const raw = async () => {
    const granted = await findGrantedHid(device.id, headsetInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the headset again.",
      );
    return granted as HeadsetHid;
  };
  const run = async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setDone("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The headset did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const read = () =>
    void run(async () => setStatus(await readHeadset(await raw())));
  const send = (setting: HeadsetSend, label: string) =>
    void run(async () => {
      await sendHeadset(await raw(), setting);
      if (setting.kind === "inactive" && spec.inactive?.read) {
        setStatus((old) => (old ? { ...old, inactive: setting.minutes } : old));
        setDone(`${label} applied and read back from the headset.`);
      } else
        setDone(
          `${label} sent. This headset does not report it back, so it cannot be confirmed.`,
        );
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);
  const b = status?.battery;
  let n = 0;
  const idx = () => String(++n).padStart(2, "0");
  const sendRow = (label: string, onSend: () => void, confirmed = false) => (
    <div className="apply-row">
      <span className="apply-diff">
        {confirmed ? "Read back after sending" : "Not confirmed by the headset"}
      </span>
      <button
        type="button"
        className="apply-button"
        disabled={busy}
        onClick={onSend}
      >
        {label}
      </button>
    </div>
  );
  return (
    <section
      className="mouse-console headset-console"
      aria-label="Headset controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={status ? "" : undefined} />
            {spec.name}
          </p>
          <h2>{device.name}</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={read}
        >
          {busy ? "Working…" : "Read again"}
        </button>
      </header>
      <p className="console-note">
        Battery{spec.chatmix ? " and ChatMix are" : " is"} read from the
        headset. The other settings can only be sent: this headset never reports
        them. Built from HeadsetControl; not yet checked on this physical
        headset by BROKE.
      </p>
      {spec.battery && (
        <ConsoleModule
          index={idx()}
          title="Battery"
          part={PART}
          value={
            b === "offline" ? "Off" : (b?.percent ?? (status ? "—" : undefined))
          }
          unit={b && b !== "offline" && b.percent !== null ? "%" : undefined}
        >
          {status && (
            <p className="module-caption">
              {b === "offline"
                ? "The headset is off or out of range."
                : b?.charging
                  ? "Charging"
                  : "Not charging"}
            </p>
          )}
        </ConsoleModule>
      )}
      {status?.chatmix && (
        <ConsoleModule
          index={idx()}
          title="ChatMix"
          part={PART}
          value={`${status.chatmix.game} / ${status.chatmix.chat}`}
        >
          <p className="module-caption">
            Game / chat volume, set with the dial on the headset.
          </p>
        </ConsoleModule>
      )}
      {spec.sidetone && (
        <ConsoleModule index={idx()} title="Sidetone" part={PART} value="—">
          <label className="via-range">
            Level{" "}
            <b>
              {sidetone === 0 ? "Off" : `${sidetone} / ${spec.sidetone.steps}`}
            </b>
            <input
              type="range"
              className="dpi-slider"
              min={0}
              max={spec.sidetone.steps}
              value={sidetone}
              disabled={busy}
              aria-label="Sidetone level"
              onChange={(e) => setSidetone(Number(e.target.value))}
            />
          </label>
          {sendRow("Send sidetone", () =>
            send({ kind: "sidetone", step: sidetone }, "Sidetone"),
          )}
        </ConsoleModule>
      )}
      {spec.inactive && (
        <ConsoleModule
          index={idx()}
          title="Auto-off"
          part={PART}
          value={
            status?.inactive === null || status?.inactive === undefined
              ? "—"
              : status.inactive === 0
                ? "Never"
                : `${status.inactive} min`
          }
        >
          <Segmented
            label="Auto-off"
            columns={Math.min(spec.inactive.minutes.length, 4)}
            value={minutes}
            disabled={busy}
            onChange={setMinutes}
            options={spec.inactive.minutes.map((m) => ({
              value: m,
              label: m === 0 ? "Never" : `${m}m`,
              name: m === 0 ? "Never switch off" : `${m} minutes`,
            }))}
          />
          {sendRow(
            "Send auto-off",
            () => send({ kind: "inactive", minutes }, "Auto-off"),
            !!spec.inactive.read,
          )}
        </ConsoleModule>
      )}
      {spec.lights && (
        <ConsoleModule index={idx()} title="Lights" part={PART} value="—">
          <Segmented
            label="Lights"
            value={lights}
            disabled={busy}
            onChange={setLights}
            options={[
              { value: 0, label: "Off", name: "Lights off" },
              { value: 1, label: "On", name: "Lights on" },
            ]}
          />
          {sendRow("Send lights", () =>
            send({ kind: "lights", on: !!lights }, "Lights"),
          )}
        </ConsoleModule>
      )}
      {spec.voicePrompts && (
        <ConsoleModule
          index={idx()}
          title="Voice prompts"
          part={PART}
          value="—"
        >
          <Segmented
            label="Voice prompts"
            value={voice}
            disabled={busy}
            onChange={setVoice}
            options={[
              { value: 0, label: "Off", name: "Voice prompts off" },
              { value: 1, label: "On", name: "Voice prompts on" },
            ]}
          />
          {sendRow("Send voice prompts", () =>
            send({ kind: "voicePrompts", on: !!voice }, "Voice prompts"),
          )}
        </ConsoleModule>
      )}
      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the headset…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
