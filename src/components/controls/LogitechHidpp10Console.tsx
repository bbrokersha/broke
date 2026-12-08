import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import type { LogiHid } from "@/services/hardware/logitech";
import {
  applyHidpp10Dpi,
  hidpp10Choices,
  hidpp10Interface,
  hidpp10ModelFor,
  readHidpp10,
  type Hidpp10State,
} from "@/services/hardware/logitechHidpp10";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";

/** Older Logitech mice on HID++ 1.0 (logitechHidpp10.ts). */
export function LogitechHidpp10Console({ device }: { device: Device }) {
  const model = hidpp10ModelFor(device);
  const choices = model ? hidpp10Choices(model) : [];
  const busyRef = useRef(false);
  const [s, setS] = useState<Hidpp10State | null>(null);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: Hidpp10State) => {
    setS(x);
    setDpi(x.dpi === null ? "" : String(x.dpi));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, hidpp10Interface);
    if (!granted || !hidpp10Interface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as LogiHid;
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
      setError(e instanceof Error ? e.message : "The mouse did not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const read = () =>
    void run(async () => adopt(await readHidpp10(await raw())));
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const typed = Number(dpi);
  const min = choices[0];
  const max = choices[choices.length - 1];
  const snapped =
    Number.isFinite(typed) && typed >= min && typed <= max
      ? choices.reduce((b, v) =>
          Math.abs(v - typed) < Math.abs(b - typed) ? v : b,
        )
      : null;
  return (
    <section
      className="mouse-console"
      aria-label="Mouse controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={s ? "" : undefined} />
            Logitech · HID++ 1.0
          </p>
          <h2>{model?.name ?? "Logitech mouse"}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        This mouse speaks the older HID++ 1.0. BROKE sets its current DPI and
        reads it back; the value is not stored, so a DPI button press or a
        replug returns the mouse to its profile. Profiles, buttons and lighting
        live in flash memory and stay in Logitech Gaming Software. Built from
        libratbag; not yet checked by BROKE.
      </p>

      {s && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={s.dpi ?? 0}
          unit="DPI"
        >
          <label className="setting-field">
            Current DPI
            <input
              type="number"
              min={min}
              max={max}
              value={dpi}
              disabled={busy}
              aria-label="Current DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={s.dpi === null ? "Unknown" : String(s.dpi)}
            to={snapped === null ? dpi : String(snapped)}
            label="Apply DPI"
            changed={snapped !== null && snapped !== s.dpi}
            busy={busy}
            onApply={() =>
              void run(async () => {
                adopt(await applyHidpp10Dpi(await raw(), snapped!));
                setDone("DPI applied and read back from the mouse.");
              })
            }
          />
          <p className="module-caption">
            {min}–{max}; the value snaps to the nearest step the mouse knows.
            {s.dpiY !== null &&
              ` Y is now ${s.dpiY}; BROKE sets X and Y together.`}
          </p>
        </ConsoleModule>
      )}
      {s && (
        <ConsoleModule
          index="02"
          title="Polling rate"
          part={PCB}
          value={s.hertz ?? "—"}
          unit={s.hertz === null ? undefined : "Hz"}
        >
          <p className="module-caption">
            Shown as the mouse reports it. Change it in Logitech Gaming
            Software: the open-source driver BROKE follows never wrote it.
          </p>
        </ConsoleModule>
      )}

      <div
        className="console-status"
        data-state={error ? "error" : done ? "ok" : undefined}
      >
        {busy && <p role="status">Talking to the mouse…</p>}
        {!busy && done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
