import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  GLORIOUS_DEBOUNCE,
  GLORIOUS_DPI,
  GLORIOUS_LOD,
  GLORIOUS_RATES,
  applyGlorious,
  gloriousInterface,
  readGlorious,
  type GloriousChange,
  type GloriousHid,
  type GloriousState,
} from "@/services/hardware/gloriousModelI";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BOARD = "B02_GROUP_MainPCB";

/** Glorious Model I (gloriousModelI.ts). */
export function GloriousConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<GloriousState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: GloriousState) => {
    setS(x);
    const shown = x.stages[stage - 1] ? stage : 1;
    setStage(shown);
    setDpi(String(x.stages[shown - 1].x));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, gloriousInterface);
    if (!granted || !gloriousInterface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as GloriousHid;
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
    void run(async () => adopt(await readGlorious(await raw())));
  const apply = (change: GloriousChange, label: string) =>
    void run(async () => {
      adopt(await applyGlorious(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1];
  const valid =
    Number.isInteger(value) &&
    value >= GLORIOUS_DPI.min &&
    value <= GLORIOUS_DPI.max &&
    value % GLORIOUS_DPI.step === 0;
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
            Glorious · Model I protocol
          </p>
          <h2>Glorious Model I</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Polling rate, debounce, lift-off and the DPI table are written together,
        as Glorious CORE does, and confirmed by reading the profile again. Built
        from notes in which each of these was checked on a physical Model I; not
        yet checked by BROKE. Buttons, macros and lighting stay in CORE.
        {s && ` Profile ${s.profile}.`}
      </p>

      {s && (
        <Choice
          index={1}
          title="Onboard profile"
          part={BOARD}
          current={s.profile}
          options={[1, 2, 3]}
          show={(v) => `Profile ${v}`}
          label="Apply profile"
          busy={busy}
          onApply={(v) => apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s && (
        <Choice
          index={2}
          title="Polling rate"
          part={BOARD}
          current={s.hertz}
          options={Object.keys(GLORIOUS_RATES).map(Number)}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && cur && (
        <ConsoleModule
          index="03"
          title="Sensitivity"
          part={SENSOR}
          value={s.active ? s.stages[s.active - 1].x : cur.x}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(s.stages.length, 3)}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1].x));
            }}
            options={s.stages.map((st, i) => ({
              value: i + 1,
              label: String(st.x),
              name: `Stage ${i + 1}: ${st.x} DPI`,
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
              min={GLORIOUS_DPI.min}
              max={GLORIOUS_DPI.max}
              step={GLORIOUS_DPI.step}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={cur.x}
            to={dpi}
            label="Apply DPI"
            changed={valid && (value !== cur.x || value !== cur.y)}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            100–19,000 in steps of 50; both axes get the same value.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={4}
          title="Debounce"
          part="B02_GROUP_LeftButton"
          current={s.debounce}
          options={GLORIOUS_DEBOUNCE}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={busy}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
        />
      )}
      {s && (
        <Choice
          index={5}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={GLORIOUS_LOD}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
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
