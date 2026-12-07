import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  MCHOSE_DEBOUNCE,
  MCHOSE_SLEEP,
  applyMchose,
  mchoseInterface,
  mchoseLimits,
  mchoseModelFor,
  readMchose,
  validMchoseDpi,
  type MchoseChange,
  type MchoseHid,
  type MchoseState,
} from "@/services/hardware/mchose";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** MCHOSE newer-generation mice (mchose.ts). */
export function MchoseConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<MchoseState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: MchoseState) => {
    setS(x);
    setStage(x.active);
    setDpi(String(x.stages[x.active - 1].x));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, mchoseInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as MchoseHid;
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
  const read = () => void run(async () => adopt(await readMchose(await raw())));
  const apply = (change: MchoseChange, label: string) =>
    void run(async () => {
      adopt(await applyMchose(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const current = s?.stages[s.active - 1];
  const limits = s ? mchoseLimits(s.model) : null;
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
            MCHOSE · onboard memory
          </p>
          <h2>
            {s?.model.name ??
              mchoseModelFor({ ...device, productName: device.name })?.name ??
              "MCHOSE mouse"}
          </h2>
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
        Each change is confirmed by reading the mouse again. Built from MCHOSE’s
        web hub; not yet checked on this mouse by BROKE. Buttons, macros,
        profiles, sensor and glass modes stay in M HUB.
        {s && ` Firmware ${s.firmware}, profile ${s.profile}.`}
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
      {s && current && limits && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={current.x}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(s.stages.length, 3)}
            value={stage}
            disabled={busy}
            onChange={setStage}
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
            Stage {s.active} DPI
            <input
              type="number"
              min={limits.min}
              max={limits.max}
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
            changed={
              validMchoseDpi(s.model, value) &&
              (value !== current.x || value !== current.y)
            }
            busy={busy}
            onApply={() => apply({ kind: "dpi", value }, "DPI value")}
          />
          <p className="module-caption">
            {limits.min}–{limits.max}; edits the active stage, X and Y together.
          </p>
        </ConsoleModule>
      )}
      {s && s.hertz !== null && limits && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={limits.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s && s.lod !== null && limits && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod}
          options={limits.lod}
          show={(v) => `${v} mm`}
          label="Apply lift-off"
          busy={busy}
          onApply={(v) => apply({ kind: "lod", value: v }, "Lift-off distance")}
        />
      )}
      {s?.glass && (
        <p className="console-note">
          Glass mode is on, so lift-off is left to M HUB.
        </p>
      )}
      {s &&
        (
          [
            ["motionSync", "Motion sync"],
            ["angleSnap", "Angle snapping"],
            ["ripple", "Ripple control"],
          ] as const
        ).map(([key, name], i) => (
          <Choice
            key={key}
            index={5 + i}
            title={name}
            part={SENSOR}
            current={Number(s[key])}
            options={[0, 1]}
            show={(v) => (v ? "On" : "Off")}
            label={`Apply ${name.toLowerCase()}`}
            busy={busy}
            onApply={(v) => apply({ kind: key, value: v === 1 }, name)}
          />
        ))}
      {s &&
        (
          [
            ["leftDebounce", "Left debounce"],
            ["rightDebounce", "Right debounce"],
          ] as const
        ).map(([key, name], i) => {
          const now = s[key];
          return now === null ? null : (
            <Choice
              key={key}
              index={8 + i}
              title={name}
              part="B02_GROUP_MainPCB"
              current={now}
              options={MCHOSE_DEBOUNCE}
              show={(v) => `${v} ms`}
              label={`Apply ${name.toLowerCase()}`}
              busy={busy}
              onApply={(v) => apply({ kind: key, value: v }, name)}
            />
          );
        })}
      {s && s.sleep !== null && (
        <Choice
          index={10}
          title="Sleep"
          part="B02_GROUP_Battery"
          current={s.sleep}
          options={MCHOSE_SLEEP}
          show={(v) => (v ? `${v} min` : "Never")}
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
