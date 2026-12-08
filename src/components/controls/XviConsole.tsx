import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import type { BatteryHid } from "@/services/hardware/maya";
import { hidKeyName, hidUsage } from "@/services/hardware/hidKeys";
import {
  XVI_KEY_FN,
  XVI_MODIFIERS,
  XVI_DEBOUNCE,
  xviButtonRates,
  xviSleepOptions,
  applyXvi,
  readXvi,
  validXviDpi,
  xviInterface,
  xviModelFor,
  xviActionFor,
  xviActionsFor,
  xviButtonsFor,
  xviName,
  type XviModel,
  type XviBinding,
  type XviChange,
  type XviState,
} from "@/services/hardware/xvi";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const BATTERY = "B02_GROUP_Battery";
const onOff = (v: number) => (v ? "On" : "Off");

const bindingLabel = (b: XviBinding) => {
  const a = xviActionFor(b);
  if (a) return a.label;
  if (b.fn === XVI_KEY_FN && b.data.length === 2)
    return [
      ...XVI_MODIFIERS.filter((m) => b.data[0] & m.bit).map((m) => m.label),
      ...(b.data[1] ? [hidKeyName(b.data[1])] : []),
    ].join(" + ");
  return `Other (function ${b.fn})`;
};

/** One button at a time: a listed action, or a key with modifiers. */
function XviButtons({
  model,
  buttons,
  busy,
  onApply,
}: {
  model: XviModel;
  buttons: XviBinding[];
  busy: boolean;
  onApply: (index: number, binding: XviBinding, label: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [action, setAction] = useState("left");
  const [key, setKey] = useState<XviBinding | null>(null);
  const names = xviButtonsFor(model);
  const actions = xviActionsFor(model);
  // LunaFury keeps Left as left click; macros there stay as they are.
  const locked =
    model.brand === "LunaFury" &&
    (index === 0 ||
      (!xviActionFor(buttons[index]) && buttons[index].fn !== XVI_KEY_FN));
  const current = buttons[index];
  const pick = (i: number) => {
    setIndex(i);
    const b = buttons[i];
    const a = xviActionFor(b);
    setAction(
      a && actions.includes(a) ? a.id : b.fn === XVI_KEY_FN ? "key" : "left",
    );
    setKey(b.fn === XVI_KEY_FN ? b : null);
  };
  useEffect(() => pick(index), [buttons]); // eslint-disable-line react-hooks/exhaustive-deps
  const next =
    action === "key" ? key : actions.find((a) => a.id === action)!.binding;
  const changed =
    !!next &&
    !locked &&
    (next.fn !== current.fn ||
      next.data.length !== current.data.length ||
      next.data.some((v, i) => v !== current.data[i]));
  return (
    <ConsoleModule
      index="12"
      title="Buttons"
      part="B02_GROUP_LeftButton"
      value={bindingLabel(current)}
    >
      <Segmented
        label="Button"
        columns={3}
        value={index}
        disabled={busy}
        onChange={pick}
        options={names.map((b, i) => ({
          value: i,
          label: b.name,
          name: `${b.name}: ${bindingLabel(buttons[i])}`,
        }))}
      />
      <label className="setting-field">
        Action
        <select
          value={action}
          disabled={busy || locked}
          aria-label={`Action for ${names[index].name}`}
          onChange={(e) => setAction(e.target.value)}
        >
          {actions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
          <option value="key">Keyboard key…</option>
        </select>
      </label>
      {action === "key" && (
        <label className="setting-field">
          Key (press it here, with Ctrl, Shift, Alt or Win if needed)
          <input
            readOnly
            className="macro-capture"
            disabled={busy}
            value={key ? bindingLabel(key) : ""}
            placeholder="Press a key"
            aria-label="Key for the button"
            onKeyDown={(e) => {
              e.preventDefault();
              const usage = hidUsage(e.code);
              // A modifier on its own waits for the key it goes with.
              if (usage === null || usage >= 0xe0) return;
              const mods =
                (e.ctrlKey ? 1 : 0) |
                (e.shiftKey ? 2 : 0) |
                (e.altKey ? 4 : 0) |
                (e.metaKey ? 8 : 0);
              setKey({ fn: XVI_KEY_FN, data: [mods, usage] });
            }}
          />
        </label>
      )}
      <ApplyRow
        from={bindingLabel(current)}
        to={next ? bindingLabel(next) : "a key"}
        label="Apply button"
        changed={changed}
        busy={busy}
        onApply={() =>
          next && onApply(index, next, `${names[index].name} button`)
        }
      />
      {locked && (
        <p className="module-caption">
          {index === 0
            ? "Left stays left click on this mouse."
            : "This button holds a macro or an action set in the vendor app; it is left as it is."}
        </p>
      )}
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
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is one command, confirmed by reading the mouse again. Built
        from notes on the maker&rsquo;s web configurator; not yet checked on
        this mouse by BROKE.{" "}
        {s?.buttons
          ? "Macros and lighting stay in the maker’s software."
          : "Buttons, macros and lighting stay in the maker’s software."}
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
      {s && s.buttonRate != null && (
        <Choice
          index={4}
          title="Button scan rate"
          part="B02_GROUP_LeftButton"
          current={s.buttonRate}
          options={xviButtonRates(s.model)}
          show={(v) => `${v} Hz`}
          label="Apply button scan rate"
          busy={busy}
          onApply={(v) =>
            apply({ kind: "buttonRate", value: v }, "Button scan rate")
          }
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
            ["tracking", "20K FPS"],
          ] as const
        ).map(([key, title], i) =>
          s[key] == null ? null : (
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
          index={9}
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
          index={10}
          title="Sleep"
          part={BATTERY}
          current={s.sleep}
          options={xviSleepOptions(s.model)}
          show={(v) => (v === 0 || v === 0xffff ? "Never" : `${v / 60} min`)}
          label="Apply sleep time"
          busy={busy}
          onApply={(v) => apply({ kind: "sleep", value: v }, "Sleep time")}
        />
      )}
      {s && s.profiles !== null && (
        <Choice
          index={11}
          title="Onboard profile"
          part="B02_GROUP_MainPCB"
          current={s.profile}
          options={Array.from({ length: s.profiles }, (_, i) => i + 1)}
          show={(v) => `Profile ${v}`}
          label="Apply profile"
          busy={busy}
          onApply={(v) => apply({ kind: "profile", value: v }, "Profile")}
        />
      )}
      {s?.buttons && (
        <XviButtons
          model={s.model}
          buttons={s.buttons}
          busy={busy}
          onApply={(index, binding, label) =>
            apply({ kind: "button", index, binding }, label)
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
