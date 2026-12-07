import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  PULSAR_SLEEP,
  applyPulsar,
  pulsarInterface,
  pulsarDebounce,
  pulsarLimits,
  readPulsar,
  validPulsarDpi,
  type PulsarChange,
  type PulsarHid,
  type PulsarState,
} from "@/services/hardware/pulsar";
import { isScyrox } from "@/services/hardware/scyrox";
import { isZaopin } from "@/services/hardware/zaopin";
import { isLamzuAtlantis } from "@/services/hardware/lamzu";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const title = (name: string) =>
  /^(Pulsar|Scyrox)/.test(name) ? name : `Pulsar ${name}`;

/** Pulsar mice of the main configurator, and Scyrox (pulsar.ts). */
export function PulsarConsole({ device }: { device: Device }) {
  const brand = isScyrox(device)
    ? "Scyrox"
    : isZaopin(device)
      ? "Zaopin"
      : isLamzuAtlantis(device)
        ? "Lamzu"
        : "Pulsar";
  const scyrox = brand !== "Pulsar";
  const busyRef = useRef(false);
  const [s, setS] = useState<PulsarState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: PulsarState) => {
    setS(x);
    setStage(x.active);
    setDpi(String(x.stages[x.active - 1].x));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, pulsarInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as PulsarHid;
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
  const read = () => void run(async () => adopt(await readPulsar(await raw())));
  const apply = (change: PulsarChange, label: string) =>
    void run(async () => {
      adopt(await applyPulsar(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const current = s?.stages[stage - 1];
  const limits = s ? pulsarLimits(s.model) : null;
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
            {brand} · onboard memory
          </p>
          <h2>{s ? title(s.model.name) : `${brand} mouse`}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is confirmed by reading the mouse again. Built from{" "}
        {scyrox
          ? "the OpenMouse project’s protocol notes"
          : "Pulsar’s web configurator"}
        ; not yet checked on this mouse by BROKE. Buttons, macros, lighting and
        sensor modes stay in {brand}’s own software.
        {s &&
          ` Firmware ${s.firmware}, ${s.wired ? "cable" : "wireless receiver"}.`}
        {s?.model.fixedRate &&
          " Over this receiver the polling rate is shown only: after a rate change the receiver can reconnect, so change it on the cable."}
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
              min={limits.min}
              max={limits.max}
              step={limits.step}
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
              validPulsarDpi(s.model, value) &&
              (value !== current.x || value !== current.y)
            }
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            {limits.min}–{limits.max}; the step grows at high DPI. Sets X and Y
            together.
          </p>
        </ConsoleModule>
      )}
      {s && s.hertz !== null && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz}
          options={s.rates}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy || !!s.model.fixedRate}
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
      {s &&
        (
          [
            ["motionSync", "Motion sync"],
            ["angleSnap", "Angle snapping"],
            ["ripple", "Ripple control"],
          ] as const
        ).map(([key, name], i) =>
          s[key] === null ? null : (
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
          ),
        )}
      {s && s.debounce !== null && (
        <Choice
          index={8}
          title="Debounce"
          part="B02_GROUP_MainPCB"
          current={s.debounce}
          options={pulsarDebounce(s.model)}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={busy}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
        />
      )}
      {s && s.sleep !== null && (
        <Choice
          index={9}
          title="Sleep"
          part="B02_GROUP_Battery"
          current={s.sleep}
          options={PULSAR_SLEEP}
          show={(v) => (v < 60 ? `${v} s` : `${v / 60} min`)}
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
