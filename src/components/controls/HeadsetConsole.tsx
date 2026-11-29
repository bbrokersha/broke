import { useEffect, useRef, useState } from "react";
import { ConsoleModule } from "./console";
import { findGrantedHid, getHid } from "@/services/browser";
import {
  novaInterface,
  readNova,
  type HeadsetHid,
  type HeadsetStatus,
} from "@/services/hardware/arctis";
import type { Device } from "@/types/device";

/**
 * Arctis Nova 5 panel: reads the base station once when opened and on
 * request. Read only; nothing here changes a headset setting.
 */
export function HeadsetConsole({ device }: { device: Device }) {
  const task = useRef<AbortController | null>(null);
  const raw = useRef<HeadsetHid | null>(null);
  const [status, setStatus] = useState<HeadsetStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const read = async () => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    try {
      const granted = await findGrantedHid(device.id, novaInterface);
      if (controller.signal.aborted) return;
      if (!granted)
        throw new Error(
          "Device permission is no longer available. Connect the headset again.",
        );
      raw.current = granted as HeadsetHid;
      const result = await readNova(raw.current, controller.signal);
      if (!controller.signal.aborted) setStatus(result);
    } catch (e) {
      if (!controller.signal.aborted) {
        setStatus(null);
        setError(
          e instanceof Error ? e.message : "The headset could not be read.",
        );
      }
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      setStatus(null);
      setBusy(false);
      setError("Base station disconnected. Plug it in and read again.");
    };
    getHid()?.addEventListener("disconnect", disconnect);
    void read();
    return () => {
      task.current?.abort();
      task.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mix = status ? status.game - status.chat : 0;
  return (
    <section
      className="mouse-console headset-console"
      aria-label="Arctis Nova 5 controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={status ? "" : undefined} />
            SteelSeries · Base station
          </p>
          <h2>Arctis Nova 5</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={() => void read()}
        >
          {busy ? "Reading…" : "Read again"}
        </button>
      </header>
      <p className="console-note">
        Read from the base station when this panel opens. Nothing here changes a
        headset setting.
      </p>
      <ConsoleModule
        index="01"
        title="Battery"
        part="headphones"
        value={status ? `${status.battery}%` : undefined}
      >
        {status && (
          <>
            <div
              className="battery-meter"
              aria-hidden="true"
              style={{ ["--level" as string]: status.battery / 100 }}
            >
              {Array.from({ length: 20 }, (_, i) => (
                <i
                  key={i}
                  data-on={i < Math.round(status.battery / 5) ? "" : undefined}
                />
              ))}
            </div>
            <p className="module-caption">
              {status.charging ? "Charging" : "Not charging"}
            </p>
          </>
        )}
      </ConsoleModule>
      <ConsoleModule
        index="02"
        title="ChatMix"
        part="headphones"
        value={
          status
            ? mix === 0
              ? "Balanced"
              : mix > 0
                ? "Game"
                : "Chat"
            : undefined
        }
      >
        {status && (
          <div className="chatmix" aria-hidden="true">
            <span>Game {status.game}</span>
            <span className="chatmix-track">
              <i style={{ ["--mix" as string]: (mix + 100) / 200 }} />
            </span>
            <span>Chat {status.chat}</span>
          </div>
        )}
      </ConsoleModule>
      <ConsoleModule
        index="03"
        title="Sidetone"
        part="headphones"
        value={
          status
            ? status.sidetone === 0
              ? "Off"
              : `${status.sidetone} / 10`
            : undefined
        }
      >
        {status && (
          <p className="module-caption">
            How much of your own voice you hear through the microphone.
          </p>
        )}
      </ConsoleModule>
      <div className="console-status" data-state={error ? "error" : undefined}>
        {busy && <p role="status">Reading the base station…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
