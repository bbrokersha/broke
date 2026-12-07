import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  RAPOO_DEBOUNCE,
  RAPOO_FAMILIES,
  RAPOO_RATES,
  RAPOO_SLEEP,
  applyRapoo,
  rapooInterface,
  rapooModelFor,
  rapooName,
  readRapoo,
  validRapooDpi,
  type RapooChange,
  type RapooHid,
  type RapooState,
} from "@/services/hardware/rapoo";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const onOff = (v: number) => (v ? "On" : "Off");

/** Rapoo VT mice (rapoo.ts): one setting per change, then a full read. */
export function RapooConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<RapooState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const model = rapooModelFor(device);
  const adopt = (x: RapooState) => {
    setS(x);
    setStage(x.active);
    setDpi(String(x.stages[x.active - 1].x));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, rapooInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as RapooHid;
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
  const read = () => void run(async () => adopt(await readRapoo(await raw())));
  const apply = (change: RapooChange, label: string) =>
    void run(async () => {
      adopt(await applyRapoo(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const current = s?.stages[stage - 1];
  const dpiChanged =
    !!s &&
    !!current &&
    validRapooDpi(s.model, value) &&
    (value !== current.x || value !== current.y);
  const family = model ? RAPOO_FAMILIES[model.family] : null;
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
            Rapoo · onboard memory
          </p>
          <h2>{model ? rapooName(model) : device.name}</h2>
        </div>
        {error && !busy && (
          <button
            type="button"
            className="console-read"
            onClick={read}
          >
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written to the mouse and read back. Built from notes on
        Rapoo&rsquo;s web configurator; not yet checked on this mouse by BROKE.
        Buttons, macros, profiles and trigger settings stay in Rapoo AHUB.
        {s && ` Onboard profile ${s.profile + 1}.`}
      </p>

      {s && current && family && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active - 1].x}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(s.stages.length, 4)}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1].x));
            }}
            options={s.stages.map((d, i) => ({
              value: i + 1,
              label: String(d.x),
              name: `Stage ${i + 1}: ${d.x} / ${d.y} DPI`,
              note: `Stage ${i + 1}`,
              live: i + 1 === s.active,
            }))}
          />
          <ApplyRow
            from={`Stage ${s.active}`}
            to={`stage ${stage}`}
            label="Apply DPI stage"
            changed={stage !== s.active}
            busy={busy}
            onApply={() => apply({ kind: "active", value: stage }, "DPI stage")}
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={family.min}
              max={family.max}
              value={dpi}
              disabled={busy}
              aria-label="Stage DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={current.x}
            to={dpi}
            label="Apply DPI value"
            changed={dpiChanged}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            {family.min}–{family.max}, {family.step}; sets X and Y together.
          </p>
        </ConsoleModule>
      )}
      {s && family && (
        <>
          <Choice
            index={2}
            title="Polling rate"
            part="B02_GROUP_MainPCB"
            current={s.hertz ?? 0}
            options={Object.keys(RAPOO_RATES).map(Number)}
            show={(v) => (v ? `${v} Hz` : "—")}
            label="Apply polling rate"
            busy={busy}
            onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
          />
          <Choice
            index={3}
            title="Lift-off distance"
            part={SENSOR}
            current={s.lod ?? 0}
            options={family.lod}
            show={(v) => (v ? `${v.toFixed(1)} mm` : "—")}
            label="Apply lift-off"
            busy={busy}
            onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off")}
          />
          {(
            [
              ["motionSync", "Motion sync"],
              ["angleSnap", "Angle snapping"],
              ["ripple", "Ripple control"],
              ["glass", "Glass tracking"],
            ] as const
          ).map(([key, title], i) => (
            <Choice
              key={key}
              index={4 + i}
              title={title}
              part={SENSOR}
              current={Number(s[key])}
              options={[0, 1]}
              show={onOff}
              label={`Apply ${title.toLowerCase()}`}
              busy={busy}
              onApply={(v) => apply({ kind: key, value: v === 1 }, title)}
            />
          ))}
          {(
            [
              ["press", "Press debounce"],
              ["release", "Release debounce"],
            ] as const
          ).map(([key, title], i) => (
            <Choice
              key={key}
              index={8 + i}
              title={title}
              part="B02_GROUP_LeftButton"
              current={s[key]}
              options={RAPOO_DEBOUNCE}
              show={(v) => `${v} ms`}
              label={`Apply ${title.toLowerCase()}`}
              busy={busy}
              onApply={(v) => apply({ kind: key, value: v }, title)}
            />
          ))}
          <Choice
            index={10}
            title="Sleep"
            part="B02_GROUP_Battery"
            current={s.sleep}
            options={RAPOO_SLEEP}
            show={(v) => (v === 255 ? "Never" : `${v} min`)}
            label="Apply sleep time"
            busy={busy}
            onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep time")}
          />
        </>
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
