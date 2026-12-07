import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  ZK_RATES,
  applyZaunkoenig,
  readZaunkoenig,
  zaunkoenigInterface,
  zaunkoenigModelFor,
  type ZaunkoenigChange,
  type ZaunkoenigHid,
  type ZaunkoenigState,
} from "@/services/hardware/zaunkoenig";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BOARD = "B02_GROUP_MainPCB";

/** Zaunkoenig M3K and M2K (zaunkoenig.ts). */
export function ZaunkoenigConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<ZaunkoenigState | null>(null);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const model = zaunkoenigModelFor(device);
  const adopt = (x: ZaunkoenigState) => {
    setS(x);
    setDpi(String(x.dpi));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, zaunkoenigInterface);
    if (!granted || !zaunkoenigInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as ZaunkoenigHid;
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
    void run(async () => adopt(await readZaunkoenig(await raw())));
  const apply = (change: ZaunkoenigChange, label: string) =>
    void run(async () => {
      adopt(await applyZaunkoenig(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const m = s?.model;
  const valid =
    !!m &&
    Number.isInteger(value) &&
    value >= m.step &&
    value <= m.max &&
    value % m.step === 0;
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
            Zaunkoenig · Zaunkoenfigurator protocol
          </p>
          <h2>{model ? `Zaunkoenig ${model.name}` : device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        The mouse keeps all settings in one word; each change rewrites it with
        only that setting changed and reads it back. Built from notes on
        Zaunkoenfigurator; not yet checked on this mouse by BROKE. Factory reset
        stays in Zaunkoenfigurator.
        {s && ` Firmware ${s.firmware}.`}
      </p>

      {s && m && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={s.dpi}
          unit="DPI"
        >
          <label className="setting-field">
            DPI
            <input
              type="number"
              min={m.step}
              max={m.max}
              step={m.step}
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
            changed={valid && value !== s.dpi}
            busy={busy}
            onApply={() => apply({ kind: "dpi", value }, "DPI")}
          />
          <p className="module-caption">
            {m.step}–{m.max} in steps of {m.step}.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={2}
          title="USB speed"
          part={BOARD}
          current={Number(s.highSpeed)}
          options={[1, 0]}
          show={(v) => (v ? "High-speed" : "Full-speed (1000 Hz)")}
          label="Apply USB speed"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "highSpeed", value: v === 1 }, "USB speed")
          }
        />
      )}
      {s && s.highSpeed && (
        <Choice
          index={3}
          title="Polling rate"
          part={BOARD}
          current={s.hertz}
          options={[...ZK_RATES].reverse()}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && m && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={m.lod}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s && (
        <Choice
          index={5}
          title="Angle snapping"
          part={SENSOR}
          current={Number(s.angleSnap)}
          options={[0, 1]}
          show={(v) => (v ? "On" : "Off")}
          label="Apply angle snapping"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "angleSnap", value: v === 1 }, "Angle snapping")
          }
        />
      )}
      {s && (
        <Choice
          index={6}
          title="Primary button"
          part={BOARD}
          current={Number(s.rightHanded)}
          options={[1, 0]}
          show={(v) => (v ? "Left (right-handed)" : "Right (left-handed)")}
          label="Apply primary button"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "rightHanded", value: v === 1 }, "Primary button")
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
