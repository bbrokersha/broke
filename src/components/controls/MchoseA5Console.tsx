import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  MCHOSE_A5_DEBOUNCE,
  MCHOSE_A5_DPI,
  MCHOSE_A5_PROFILES,
  MCHOSE_A5_SLEEP,
  MCHOSE_A5_STAGES,
  applyMchoseA5,
  mchoseA5Interface,
  mchoseA5Model,
  readMchoseA5,
  type MchoseA5Change,
  type MchoseA5Hid,
  type MchoseA5State,
} from "@/services/hardware/mchoseA5";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";
const minutes = (v: number) => (v % 60 === 0 ? `${v / 60} min` : `${v} s`);

/** MCHOSE A5 Pro Max, first generation (mchoseA5.ts). */
export function MchoseA5Console({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<MchoseA5State | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: MchoseA5State, pick = x.active) => {
    const at = Math.min(pick, x.stages.length);
    setS(x);
    setStage(at);
    setDpi(String(x.stages[at - 1]));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, mchoseA5Interface);
    if (!granted || !mchoseA5Interface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as MchoseA5Hid;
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
    void run(async () => adopt(await readMchoseA5(await raw())));
  const apply = (change: MchoseA5Change, label: string, pick?: number) =>
    void run(async () => {
      const x = await applyMchoseA5(await raw(), change);
      adopt(x, pick ?? x.active);
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1];
  const validDpi =
    Number.isInteger(value) &&
    value >= MCHOSE_A5_DPI.min &&
    value <= MCHOSE_A5_DPI.max &&
    value % MCHOSE_A5_DPI.step === 0;
  const toggles = [
    ["motionSync", "Motion sync"],
    ["angleSnap", "Angle snapping"],
    ["ripple", "Ripple control"],
  ] as const;
  const model = s?.model ?? mchoseA5Model(device);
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
              ? `MCHOSE · ${s.model.link} · profile ${s.profile}`
              : "MCHOSE · onboard memory"}
          </p>
          <h2>{model?.name ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        First-generation A5 Pro Max. DPI, the stage in use and debounce belong
        to the active profile; polling, lift-off, the switches and sleep apply
        to the whole mouse. Every change is read back. Built from OpenMouse,
        which ran these commands on an A5 Pro Max by cable and 1K receiver; not
        yet checked by BROKE. Buttons and lighting stay in the MCHOSE app.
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
      {s && (
        <Choice
          index={2}
          title="Profile"
          part={PCB}
          current={s.profile}
          options={Array.from({ length: MCHOSE_A5_PROFILES }, (_, i) => i + 1)}
          show={(v) => `Profile ${v}`}
          label="Switch profile"
          busy={busy}
          onApply={(v) => apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s && cur !== undefined && (
        <ConsoleModule
          index="03"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active - 1]}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={3}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1]));
            }}
            options={s.stages.map((d, i) => ({
              value: i + 1,
              label: String(d),
              name: `Stage ${i + 1}: ${d} DPI`,
              note: `Stage ${i + 1}`,
              live: i + 1 === s.active,
            }))}
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={MCHOSE_A5_DPI.min}
              max={MCHOSE_A5_DPI.max}
              step={MCHOSE_A5_DPI.step}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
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
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`, stage)
            }
          />
          <ApplyRow
            from={`Stage ${s.active}`}
            to={`stage ${stage}`}
            label="Use this stage"
            changed={stage !== s.active}
            busy={busy}
            onApply={() => apply({ kind: "active", value: stage }, "DPI stage")}
          />
          <p className="module-caption">
            {MCHOSE_A5_DPI.min}–{MCHOSE_A5_DPI.max} in steps of{" "}
            {MCHOSE_A5_DPI.step}; X and Y together.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={4}
          title="Stages in cycle"
          part={SENSOR}
          current={s.stages.length}
          options={Array.from({ length: MCHOSE_A5_STAGES }, (_, i) => i + 1)}
          show={(v) => `${v}`}
          label="Apply stage count"
          busy={busy}
          onApply={(v) => apply({ kind: "count", value: v }, "Stage count")}
        />
      )}
      {s && s.hertz !== null && (
        <Choice
          index={5}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={s.model.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.lod !== null && (
        <Choice
          index={6}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={[1, 2]}
          show={(v) => (v === 1 ? "Low" : "High")}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s &&
        toggles.map(
          ([key, name], i) =>
            s[key] !== null && (
              <Choice
                key={key}
                index={7 + i}
                title={name}
                part={SENSOR}
                current={Number(s[key])}
                options={[0, 1]}
                show={(v) => (v ? "On" : "Off")}
                label={`Apply ${name.toLowerCase()}`}
                busy={busy}
                onApply={(v) => apply({ kind: key, value: v === 1 }, name)}
              />
            ),
        )}
      {s && s.debounce !== null && (
        <Choice
          index={10}
          title="Debounce"
          part={PCB}
          current={s.debounce}
          options={MCHOSE_A5_DEBOUNCE}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={busy}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
        />
      )}
      {s && s.sleep !== null && (
        <Choice
          index={11}
          title="Sleep"
          part="B02_GROUP_Battery"
          current={s.sleep}
          options={MCHOSE_A5_SLEEP}
          show={minutes}
          label="Apply sleep time"
          busy={busy}
          onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep time")}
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
