import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  KEYCHRON_DEBOUNCE,
  applyKeychronMouse,
  keychronModelFor,
  keychronMouseInterface,
  readKeychronMouse,
  validKeychronDpi,
  type KeychronChange,
  type KeychronHid,
  type KeychronState,
} from "@/services/hardware/keychronMouse";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";

/** Keychron M-series mice by cable (keychronMouse.ts). */
export function KeychronMouseConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<KeychronState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: KeychronState) => {
    setS(x);
    if (x.dpi) {
      setStage(x.dpi.active);
      setDpi(String(x.dpi.stages[x.dpi.active - 1]));
    }
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, keychronMouseInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as KeychronHid;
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
    void run(async () => adopt(await readKeychronMouse(await raw())));
  const apply = (change: KeychronChange, label: string) =>
    void run(async () => {
      adopt(await applyKeychronMouse(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const table = s?.dpi;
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
            Keychron · onboard memory
          </p>
          <h2>
            {s?.model.name ??
              keychronModelFor(device)?.name ??
              "Keychron mouse"}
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
        Each change is confirmed by reading the mouse again. Built from the
        OpenMouse project’s protocol notes; not yet checked on this mouse by
        BROKE. Buttons, lighting, sleep and profiles stay in Keychron Launcher.
        {s && ` Profile ${s.profile}.`}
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
      {s && table && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={table.stages[table.active - 1]}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={Math.min(table.stages.length, 3)}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(table.stages[v - 1]));
            }}
            options={table.stages.map((d, i) => ({
              value: i + 1,
              label: String(d),
              name: `Stage ${i + 1}: ${d} DPI`,
              note: `Stage ${i + 1}`,
              live: i + 1 === table.active,
            }))}
          />
          <ApplyRow
            from={`Stage ${table.active}`}
            to={`stage ${stage}`}
            label="Apply DPI stage"
            changed={stage !== table.active}
            busy={busy}
            onApply={() => apply({ kind: "active", value: stage }, "DPI stage")}
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={s.model.min}
              max={table.max}
              step={50}
              value={dpi}
              disabled={busy}
              aria-label="Stage DPI"
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={table.stages[stage - 1]}
            to={dpi}
            label="Apply DPI value"
            changed={
              validKeychronDpi(s.model, table.max, value) &&
              value !== table.stages[stage - 1]
            }
            busy={busy}
            onApply={() => apply({ kind: "dpi", stage, value }, "DPI value")}
          />
          <p className="module-caption">
            {s.model.min}–{table.max} in steps of 50.
          </p>
        </ConsoleModule>
      )}
      {s && !table && (
        <p className="console-note">
          This firmware keeps DPI separately, so it is left to Launcher.
        </p>
      )}
      {s?.polling && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.polling.hertz}
          options={s.polling.rates}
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
          options={s.model.lod.map(([, mm]) => mm).sort((a, b) => a - b)}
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
      {s && (
        <Choice
          index={7}
          title="Debounce"
          part="B02_GROUP_MainPCB"
          current={s.debounce}
          options={KEYCHRON_DEBOUNCE}
          show={(v) => `${v} ms`}
          label="Apply debounce"
          busy={busy}
          onApply={(v) => apply({ kind: "debounce", value: v }, "Debounce")}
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
