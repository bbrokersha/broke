import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  MCHOSE_V2_DEBOUNCE,
  MCHOSE_V2_DPI,
  MCHOSE_V2_MODES,
  MCHOSE_V2_SLEEP,
  MCHOSE_V2_STAGES,
  applyMchoseV2,
  mchoseV2CableModel,
  mchoseV2Interface,
  readMchoseV2,
  type MchoseV2Change,
  type MchoseV2Hid,
  type MchoseV2State,
} from "@/services/hardware/mchoseV2";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";

/** MCHOSE A7 V2 generation (mchoseV2.ts). */
export function MchoseV2Console({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<MchoseV2State | null>(null);
  const [stage, setStage] = useState(0);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: MchoseV2State, pick = x.stage) => {
    setS(x);
    setStage(pick);
    setDpi(String(x.stages[pick]));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, mchoseV2Interface);
    if (!granted || !mchoseV2Interface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as MchoseV2Hid;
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
    void run(async () => adopt(await readMchoseV2(await raw())));
  const apply = (change: MchoseV2Change, label: string, pick?: number) =>
    void run(async () => {
      const x = await applyMchoseV2(await raw(), change);
      adopt(x, pick ?? x.stage);
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage];
  const validDpi =
    !!s &&
    Number.isInteger(value) &&
    value >= MCHOSE_V2_DPI.min &&
    value <= s.model.max &&
    value % MCHOSE_V2_DPI.step === 0;
  const toggles = [
    ["motionSync", "Motion sync"],
    ["angleSnap", "Angle snapping"],
    ["ripple", "Ripple control"],
  ] as const;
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
            {s
              ? `MCHOSE · ${s.link} · profile ${s.profile}`
              : "MCHOSE · onboard memory"}
          </p>
          <h2>
            {s?.model.name ?? mchoseV2CableModel(device)?.name ?? device.name}
          </h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Changes go to the active onboard profile, then are read back. Polling
        rate and the stage in use are kept per connection; this page changes the
        one you are using. Built from OpenMouse, which checked these writes on
        A7 V2 and L7 Pro+ mice; not yet checked by BROKE. Buttons, macros,
        profiles and angle tuning stay in M HUB.
        {s?.firmware && ` Firmware ${s.firmware}.`}
      </p>

      {s?.battery && (
        <ConsoleModule
          index="01"
          title="Battery"
          part="B02_GROUP_Battery"
          value={s.battery.percent}
          unit="%"
        >
          <p className="module-caption">
            {s.battery.charging ? "Charging" : "Not charging"}
          </p>
        </ConsoleModule>
      )}
      {s && cur !== undefined && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.stage]}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={3}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v]));
            }}
            options={s.stages.map((d, i) => ({
              value: i,
              label: String(d),
              name: `Stage ${i + 1}: ${d} DPI${i < s.count ? "" : ", not in cycle"}`,
              note: i < s.count ? `Stage ${i + 1}` : `Stage ${i + 1} · off`,
              live: i === s.stage,
            }))}
          />
          <label className="setting-field">
            Stage {stage + 1} DPI
            <input
              type="number"
              min={MCHOSE_V2_DPI.min}
              max={s.model.max}
              step={MCHOSE_V2_DPI.step}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage + 1} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={String(cur)}
            to={dpi}
            label="Apply DPI"
            changed={validDpi && value !== cur}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "dpi", stage, value },
                `Stage ${stage + 1} DPI`,
                stage,
              )
            }
          />
          <ApplyRow
            from={`Stage ${s.stage + 1}`}
            to={`stage ${stage + 1}`}
            label="Use this stage"
            changed={stage !== s.stage && stage < s.count}
            busy={busy}
            onApply={() => apply({ kind: "stage", value: stage }, "DPI stage")}
          />
          <p className="module-caption">
            {MCHOSE_V2_DPI.min}–{s.model.max} in steps of {MCHOSE_V2_DPI.step};
            X and Y together. The DPI button cycles the first {s.count}{" "}
            {s.count === 1 ? "stage" : "stages"}.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={3}
          title="Stages in cycle"
          part={SENSOR}
          current={s.count}
          options={Array.from({ length: MCHOSE_V2_STAGES }, (_, i) => i + 1)}
          show={(v) => `${v}`}
          label="Apply stage count"
          busy={busy}
          onApply={(v) => apply({ kind: "count", value: v }, "Stage count")}
        />
      )}
      {s && s.hertz !== null && (
        <Choice
          index={4}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && (
        <Choice
          index={5}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lift ?? 0}
          options={s.model.lift}
          show={(v) => (v ? `${v} mm` : "Unknown")}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "lift", value: v }, "Lift-off distance")
          }
        />
      )}
      {s &&
        toggles.map(([key, name], i) => (
          <Choice
            key={key}
            index={6 + i}
            title={name}
            part={SENSOR}
            current={Number(s[key])}
            options={[0, 1]}
            show={(v) => (v ? "On" : "Off")}
            label={`Apply ${name.toLowerCase()}`}
            busy={busy}
            onApply={(v) => apply({ kind: key, on: v === 1 }, name)}
          />
        ))}
      {s && (
        <Choice
          index={9}
          title="Performance mode"
          part={SENSOR}
          current={s.mode}
          options={[1, 2, 3]}
          show={(v) => MCHOSE_V2_MODES[v - 1]}
          label="Apply performance mode"
          busy={busy}
          onApply={(v) => apply({ kind: "mode", value: v }, "Performance mode")}
        />
      )}
      {s && (
        <Choice
          index={10}
          title="Debounce"
          part={PCB}
          current={s.debounce}
          options={Array.from(
            { length: MCHOSE_V2_DEBOUNCE.max - MCHOSE_V2_DEBOUNCE.min + 1 },
            (_, i) => MCHOSE_V2_DEBOUNCE.min + i,
          )}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={busy}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
        />
      )}
      {s && (
        <Choice
          index={11}
          title="Sleep"
          part="B02_GROUP_Battery"
          current={s.sleep}
          options={
            MCHOSE_V2_SLEEP.includes(s.sleep)
              ? MCHOSE_V2_SLEEP
              : [...MCHOSE_V2_SLEEP, s.sleep].sort((a, b) => a - b)
          }
          show={(v) => (v ? `${v} min` : "Never")}
          label="Apply sleep time"
          busy={busy}
          onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep time")}
        />
      )}
      {s && (
        <p className="console-note">
          Lift-off, the switches above and the mode take about two seconds to
          apply; sleep about one and a half.
        </p>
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
