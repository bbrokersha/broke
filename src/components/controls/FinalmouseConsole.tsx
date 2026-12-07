import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  FM_LOD,
  FM_RATES,
  SLX_LOD,
  applyFinalmouse,
  finalmouseInterface,
  finalmouseModelFor,
  readFinalmouse,
  validFmDpi,
  type FinalmouseChange,
  type FinalmouseHid,
  type FinalmouseState,
} from "@/services/hardware/finalmouse";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** Finalmouse Ultralight X and Starlight X (finalmouse.ts). */
export function FinalmouseConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<FinalmouseState | null>(null);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const model = finalmouseModelFor(device);
  const adopt = (x: FinalmouseState) => {
    setS(x);
    setDpi(String(x.dpi));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, finalmouseInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as FinalmouseHid;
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
    void run(async () => adopt(await readFinalmouse(await raw())));
  const apply = (change: FinalmouseChange, label: string) =>
    void run(async () => {
      adopt(await applyFinalmouse(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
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
            Finalmouse · Xpanel protocol
          </p>
          <h2>
            {model
              ? `Finalmouse ${model.name}${model.receiver ? " dongle" : ""}`
              : device.name}
          </h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is one command, confirmed by reading the mouse again. Built
        from notes on Xpanel; not yet checked on this mouse by BROKE. Profile
        contents, click modes and dongle lights stay in Xpanel.
        {s?.firmware && ` Firmware ${s.firmware}.`}
        {s?.rssi != null && ` Signal ${s.rssi} dBm.`}
      </p>

      {s && s.battery !== null && (
        <ConsoleModule
          index="01"
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery}
          unit="%"
        />
      )}
      {s && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.dpi}
          unit="DPI"
        >
          <label className="setting-field">
            DPI
            <input
              type="number"
              min={400}
              max={12800}
              step={100}
              value={dpi}
              disabled={busy}
              aria-label="DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={s.dpi}
            to={dpi}
            label="Apply DPI"
            changed={validFmDpi(value) && value !== s.dpi}
            busy={busy}
            onApply={() => apply({ kind: "dpi", value }, "DPI")}
          />
          <p className="module-caption">400–12800 in steps of 100.</p>
        </ConsoleModule>
      )}
      {s && s.hertz !== null && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={FM_RATES}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.lod !== null && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={s.model.family === "ulx" ? FM_LOD : SLX_LOD}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s && s.profile && (
        <Choice
          index={6}
          title="Profile"
          part="B02_GROUP_MainPCB"
          current={s.profile.active}
          options={Array.from({ length: s.profile.count }, (_, i) => i)}
          show={(v) => `Profile ${v + 1}`}
          label="Apply profile"
          busy={busy}
          onApply={(v) => apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s && s.motionSync !== null && (
        <Choice
          index={5}
          title="Motion sync"
          part={SENSOR}
          current={Number(s.motionSync)}
          options={[0, 1]}
          show={(v) => (v ? "On" : "Off")}
          label="Apply motion sync"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "motionSync", value: v === 1 }, "Motion sync")
          }
        />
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
