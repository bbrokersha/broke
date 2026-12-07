import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  DAREU_DPI,
  DAREU_LED_MODES,
  DAREU_RATES,
  DAREU_SLEEP,
  applyDareu,
  dareuInterface,
  readDareu,
  validDareuDpi,
  type DareuChange,
  type DareuHid,
  type DareuState,
} from "@/services/hardware/dareu";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";
const timer = (v: number) =>
  v === 0 ? "Never" : v < 60 ? `${v} s` : `${v / 60} min`;

/** Dareu A950 PRO Mg through its TM265 receiver (dareu.ts). */
export function DareuConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<DareuState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: DareuState) => {
    setS(x);
    const shown = x.stages[stage - 1] ? stage : 1;
    setStage(shown);
    setDpi(String(x.stages[shown - 1]));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, dareuInterface);
    if (!granted || !dareuInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the receiver again.",
      );
    return granted as unknown as DareuHid;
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
  const read = () => void run(async () => adopt(await readDareu(await raw())));
  const apply = (change: DareuChange, label: string) =>
    void run(async () => {
      adopt(await applyDareu(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1];
  const led = s?.led;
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
            Dareu · 2.4 GHz receiver
            {s?.battery != null &&
              ` · ${s.battery}%${s.charging ? " charging" : ""}`}
            {s?.firmware && ` · firmware ${s.firmware}`}
          </p>
          <h2>Dareu A950 PRO Mg</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written, then read back from the mouse. Built from notes
        in which these settings were written and read back on a physical A950
        PRO Mg through its receiver; not yet checked by BROKE. Buttons, profiles
        and macros stay in the Dareu software.
      </p>

      {s && (
        <Choice
          index={1}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={DAREU_RATES}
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
          value={s.stages[s.active - 1]}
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
            from={`Stage ${s.active}`}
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
              min={DAREU_DPI.min}
              max={DAREU_DPI.max}
              step={DAREU_DPI.step}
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
            changed={validDareuDpi(value) && value !== cur}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            100–26,000 in steps of 50; both axes get the same value.
          </p>
        </ConsoleModule>
      )}
      {s && s.sleep !== null && (
        <Choice
          index={3}
          title="Sleep"
          part={PCB}
          current={s.sleep}
          options={DAREU_SLEEP}
          show={timer}
          label="Apply sleep"
          busy={busy}
          onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep")}
        />
      )}
      {s && led && (
        <>
          <Choice
            index={4}
            title="DPI indicator"
            part={PCB}
            current={led.mode}
            options={[0, 1, 2]}
            show={(v) => DAREU_LED_MODES[v]}
            label="Apply indicator mode"
            busy={busy}
            onApply={(v) =>
              apply(
                { kind: "led", value: { ...led, mode: v as 0 | 1 | 2 } },
                "Indicator mode",
              )
            }
          />
          {led.mode !== 0 && (
            <>
              <Choice
                index={5}
                title="Indicator brightness"
                part={PCB}
                current={led.brightness}
                options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}
                show={String}
                label="Apply brightness"
                busy={busy}
                onApply={(v) =>
                  apply(
                    { kind: "led", value: { ...led, brightness: v } },
                    "Indicator brightness",
                  )
                }
              />
              <Choice
                index={6}
                title="Indicator speed"
                part={PCB}
                current={led.speed}
                options={[1, 2, 3, 4, 5]}
                show={String}
                label="Apply speed"
                busy={busy}
                onApply={(v) =>
                  apply(
                    { kind: "led", value: { ...led, speed: v } },
                    "Indicator speed",
                  )
                }
              />
            </>
          )}
        </>
      )}
      {s && s.ledSleep !== null && (
        <Choice
          index={7}
          title="Indicator sleep"
          part={PCB}
          current={s.ledSleep}
          options={DAREU_SLEEP}
          show={timer}
          label="Apply indicator sleep"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "ledSleep", value: v }, "Indicator sleep")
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
