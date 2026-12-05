import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import type { BatteryHid } from "@/services/hardware/maya";
import {
  XVI_DEBOUNCE,
  XVI_SLEEP,
  applyXvi,
  readXvi,
  validXviDpi,
  xviInterface,
  xviModelFor,
  xviName,
  type XviChange,
  type XviState,
} from "@/services/hardware/xvi";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BATTERY = "B02_GROUP_Battery";
const onOff = (v: number) => (v ? "On" : "Off");

/** One setting chosen from a short list: segments plus Apply. */
function Choice({
  index,
  title,
  part,
  current,
  options,
  show,
  label,
  busy,
  onApply,
}: {
  index: number;
  title: string;
  part: string;
  current: number;
  options: number[];
  show: (v: number) => string;
  label: string;
  busy: boolean;
  onApply: (v: number) => void;
}) {
  const [picked, setPicked] = useState(current);
  useEffect(() => setPicked(current), [current]);
  return (
    <ConsoleModule
      index={String(index).padStart(2, "0")}
      title={title}
      part={part}
      value={show(current)}
    >
      <Segmented
        label={title}
        columns={Math.min(options.length, 4)}
        value={picked}
        disabled={busy}
        onChange={setPicked}
        options={options.map((v) => ({
          value: v,
          label: show(v),
          name: `${title} ${show(v)}`,
          live: v === current,
        }))}
      />
      <ApplyRow
        from={show(current)}
        to={show(picked)}
        label={label}
        changed={picked !== current}
        busy={busy}
        onApply={() => onApply(picked)}
      />
    </ConsoleModule>
  );
}

/**
 * WLmouse, LAMZU and Hitscan mice (xvi.ts). Each change is one command
 * confirmed by reading everything back.
 */
export function XviConsole({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<XviState | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const model = xviModelFor(device);
  const adopt = (x: XviState) => {
    setS(x);
    const shown = x.active ?? (x.stages[stage - 1] ? stage : 1);
    setStage(shown);
    setDpi(String(x.stages[shown - 1].x));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, xviInterface);
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as BatteryHid;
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
  const read = () => void run(async () => adopt(await readXvi(await raw())));
  const apply = (change: XviChange, label: string) =>
    void run(async () => {
      adopt(await applyXvi(await raw(), change));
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
    validXviDpi(value, s.model.maxDpi) &&
    (value !== current.x || value !== current.y);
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
            {model?.brand} · 64-byte protocol
          </p>
          <h2>{model ? xviName(model) : device.name}</h2>
        </div>
        <button
          type="button"
          className="console-read"
          disabled={busy}
          onClick={read}
        >
          {busy ? "Working…" : "Read all"}
        </button>
      </header>
      <p className="console-note">
        Each change is one command, confirmed by reading the mouse again. Built
        from notes on the maker&rsquo;s web configurator; not yet checked on
        this mouse by BROKE. Buttons, macros and lighting stay in the
        maker&rsquo;s software.
        {model &&
          model.models.length > 1 &&
          ` This receiver is shared by: ${model.models.join(", ")}.`}
        {s && ` Firmware ${s.firmware}, profile ${s.profile}.`}
      </p>

      {s?.battery && (
        <ConsoleModule
          index="01"
          title="Battery"
          part={BATTERY}
          value={s.battery.percent}
          unit="%"
        >
          <p className="module-caption">
            {s.battery.charging ? "Charging" : "Not charging"}
          </p>
        </ConsoleModule>
      )}
      {s && current && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[(s.active ?? stage) - 1].x}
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
          {s.active !== null && (
            <ApplyRow
              from={`Stage ${s.active}`}
              to={`stage ${stage}`}
              label="Apply DPI stage"
              changed={stage !== s.active}
              busy={busy}
              onApply={() =>
                apply({ kind: "active", value: stage }, "DPI stage")
              }
            />
          )}
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={50}
              max={s.model.maxDpi}
              step={50}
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
            50–{s.model.maxDpi} in steps of 50; sets X and Y together.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={3}
          title="Polling rate"
          part="B02_GROUP_MainPCB"
          current={s.hertz ?? 0}
          options={s.model.rates}
          show={(v) => (v ? `${v} Hz` : "—")}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}
      {s?.lod && s.model.lod.length > 0 && (
        <Choice
          index={4}
          title="Lift-off distance"
          part={SENSOR}
          current={s.lod.mm}
          options={s.model.lod}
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
        ).map(([key, title], i) =>
          s[key] === null ? null : (
            <Choice
              key={key}
              index={5 + i}
              title={title}
              part={SENSOR}
              current={Number(s[key])}
              options={[0, 1]}
              show={onOff}
              label={`Apply ${title.toLowerCase()}`}
              busy={busy}
              onApply={(v) => apply({ kind: key, value: v === 1 }, title)}
            />
          ),
        )}
      {s && s.debounce !== null && (
        <Choice
          index={8}
          title="Debounce"
          part="B02_GROUP_LeftButton"
          current={s.debounce}
          options={XVI_DEBOUNCE}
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
          part={BATTERY}
          current={s.sleep}
          options={XVI_SLEEP}
          show={(v) => (v === 0xffff ? "Never" : `${v / 60} min`)}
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
