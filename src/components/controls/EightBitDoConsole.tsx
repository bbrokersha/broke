import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  EIGHTBITDO_DPI,
  applyEightBitDo,
  eightBitDoInterface,
  readEightBitDo,
  validEightBitDoDpi,
  type EightBitDoChange,
  type EightBitDoHid,
  type EightBitDoState,
} from "@/services/hardware/eightBitDo";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** 8BitDo Retro R8 through its receiver (eightBitDo.ts). */
export function EightBitDoConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<EightBitDoState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: EightBitDoState) => {
    setS(x);
    const shown = x.stages[stage - 1] ? stage : 1;
    setStage(shown);
    setDpi(String(x.stages[shown - 1]));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, eightBitDoInterface);
    if (!granted || !eightBitDoInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the receiver again.",
      );
    return granted as unknown as EightBitDoHid;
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
    void run(async () => adopt(await readEightBitDo(await raw())));
  const apply = (change: EightBitDoChange, label: string) =>
    void run(async () => {
      adopt(await applyEightBitDo(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1];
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
            8BitDo · 2.4 GHz receiver
          </p>
          <h2>8BitDo Retro R8{s?.edition ? ` (${s.edition})` : ""}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is confirmed by the mouse and by reading it again. Built
        from notes in which these settings were written and read back on a
        physical R8; not yet checked by BROKE. The receiver does not report the
        battery; over Bluetooth the system shows it. Buttons, macros and the
        wheel stay in 8BitDo Ultimate Software.
      </p>

      {s && (
        <Choice
          index={1}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && cur !== undefined && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.active ? s.stages[s.active - 1] : cur}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(s.stages.length, 3)}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1]));
            }}
            options={s.stages.map((v, i) => ({
              value: i + 1,
              label: String(v),
              name: `Stage ${i + 1}: ${v} DPI`,
              note: `Stage ${i + 1}`,
              live: s.active === i + 1,
            }))}
          />
          <ApplyRow
            from={s.active ? `Stage ${s.active}` : "Unknown stage"}
            to={`stage ${stage}`}
            label="Make this stage active"
            changed={s.active !== stage}
            busy={busy}
            onApply={() =>
              apply({ kind: "active", value: stage }, "Active stage")
            }
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={EIGHTBITDO_DPI.min}
              max={EIGHTBITDO_DPI.max}
              step={EIGHTBITDO_DPI.step}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={cur}
            to={dpi}
            label="Apply DPI"
            changed={validEightBitDoDpi(value) && value !== cur}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            50–26,000 in steps of 50; both axes get the same value.
          </p>
        </ConsoleModule>
      )}
      {s && s.lod !== null && (
        <Choice
          index={3}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={[1, 2]}
          show={(v) => (v === 1 ? "Lower" : "Higher")}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "lod", value: v as 1 | 2 }, "Lift-off distance")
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
