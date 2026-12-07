import { useEffect, useRef, useState } from "react";
import { ApplyRow, ConsoleModule, Segmented } from "./console";
import { MacroEditor } from "./MacroEditor";
import { findGrantedHid, getHid } from "@/services/browser";
import {
  applyAtk,
  ATK_ACTIONS,
  ATK_BUTTONS,
  ATK_MACRO_MAX,
  ATK_MACRO_MODES,
  ATK_MACRO_SLOTS,
  atkActionLabel,
  atkInterface,
  atkModelName,
  debounceSteps,
  pollingCodes,
  readAtk,
  readAtkExtras,
  readAtkMacro,
  sensorModes,
  setAtkButton,
  setAtkMacro,
  setAtkProfile,
  sleepSteps,
  validAtkDpi,
  type AtkChange,
  type AtkExtras,
  type AtkHid,
  type AtkReading,
  type MacroStep,
} from "@/services/hardware/atk";
import type { Device } from "@/types/device";

const PART = "B02_GROUP_MainPCB";
const rates = Object.keys(pollingCodes).map(Number);
const sleepName = (t: number) =>
  t < 6 ? `${t * 10} s` : `${Math.round((t * 10) / 60)} min`;
const onOff = (v: boolean) => (v ? "On" : "Off");
const dpiText = (r: AtkReading) => {
  const d = r.dpi[r.active - 1];
  if (!d) return `Stage ${r.active}`;
  return d.y === d.x ? `${d.x}` : `${d.x} / ${d.y}`;
};

/**
 * ATK / VXE mouse panel (ff04 family). Reads when opened; each change is
 * one block write confirmed by reading back (atk.ts). Built from
 * community-reverse-engineered sources, not yet checked on a physical
 * ATK/VXE mouse — said so in the panel.
 */
export function AtkConsole({ device }: { device: Device }) {
  const task = useRef<AbortController | null>(null);
  const raw = useRef<AtkHid | null>(null);
  const [r, setR] = useState<AtkReading | null>(null);
  const [hertz, setHertz] = useState(1000);
  const [active, setActive] = useState(1);
  const [stage, setStage] = useState(1);
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [debounce, setDebounce] = useState(8);
  const [toggles, setToggles] = useState({
    motionSync: 0,
    angleSnap: 0,
    ripple: 0,
  });
  const [sleep, setSleep] = useState(6);
  const [sensor, setSensor] = useState(0);
  const [extras, setExtras] = useState<AtkExtras | null>(null);
  const [profile, setProfile] = useState(1);
  const [button, setButton] = useState(0);
  const [action, setAction] = useState("left");
  const [macroButton, setMacroButton] = useState(3);
  const [slot, setSlot] = useState(0);
  const [mode, setMode] = useState<number>(0);
  const [steps, setSteps] = useState<MacroStep[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const adopt = (x: AtkReading) => {
    setR(x);
    setHertz(x.hertz);
    setActive(x.active);
    setStage((s) => Math.min(s, x.stages));
    const st = x.dpi[Math.min(stage, x.stages) - 1];
    setDx(st ? String(st.x) : "");
    setDy(st ? String(st.y) : "");
    setDebounce(x.debounce);
    setToggles({
      motionSync: +x.motionSync,
      angleSnap: +x.angleSnap,
      ripple: +x.ripple,
    });
    setSleep(x.sleep);
    setSensor(x.sensor);
  };
  const run = async (
    work: (hid: AtkHid, signal: AbortSignal) => Promise<void>,
  ) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const granted = await findGrantedHid(device.id, atkInterface);
      if (controller.signal.aborted) return;
      if (!granted)
        throw new Error(
          "Device permission is no longer available. Connect the mouse again.",
        );
      raw.current = granted as AtkHid;
      await work(raw.current, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "The mouse operation failed.",
        );
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(false);
      }
    }
  };
  // Buttons and profiles are read apart from the main settings: a model
  // whose tables do not check out keeps every other control.
  const readAll = async (hid: AtkHid, signal: AbortSignal) => {
    const x = await readAtk(hid, signal);
    if (signal.aborted) return;
    adopt(x);
    const e = await readAtkExtras(hid, signal).catch((): AtkExtras => ({
      buttons: null,
      profile: null,
    }));
    if (signal.aborted) return;
    setExtras(e);
    if (e.profile) setProfile(e.profile);
    if (e.buttons) pickButton(button, e.buttons);
  };
  const read = () => void run(readAll);
  const pickButton = (i: number, list = extras?.buttons) => {
    setButton(i);
    const cur = list?.[i];
    const match = cur
      ? ATK_ACTIONS.find(
          (a) => a.action.klass === cur.klass && a.action.v1 === cur.v1,
        )
      : undefined;
    if (match) setAction(match.id);
  };
  const apply = (change: AtkChange, label: string) =>
    void run(async (hid, signal) => {
      if (!r) return;
      try {
        const s = await applyAtk(hid, r, change, signal);
        if (signal.aborted) return;
        adopt({ ...r, ...s });
        setDone(`${label} applied and read back from the mouse.`);
      } catch (e) {
        setR(null);
        throw e;
      }
    });
  const chosen = ATK_ACTIONS.find((a) => a.id === action)!;
  const current = extras?.buttons?.[button];
  const applyButton = () =>
    void run(async (hid, signal) => {
      const list = await setAtkButton(hid, button, chosen.action, signal);
      if (signal.aborted) return;
      setExtras((e) => (e ? { ...e, buttons: list } : e));
      setDone(
        `${ATK_BUTTONS[button]} button set to ${chosen.label} and read back.`,
      );
    });
  const applyProfile = () =>
    void run(async (hid, signal) => {
      await setAtkProfile(hid, profile, signal);
      if (signal.aborted) return;
      // Every setting belongs to the profile, so all of it is read again.
      await readAll(hid, signal);
      if (!signal.aborted)
        setDone(`Profile ${profile} is active; its settings were read.`);
    });
  const loadMacro = () =>
    void run(async (hid, signal) => {
      const list = await readAtkMacro(hid, slot, signal);
      if (signal.aborted) return;
      setSteps(list);
      setDone(
        list.length
          ? `Macro slot ${slot + 1} loaded from the mouse.`
          : `Macro slot ${slot + 1} is empty.`,
      );
    });
  const saveMacro = () =>
    void run(async (hid, signal) => {
      const list = await setAtkMacro(
        hid,
        macroButton,
        slot,
        mode,
        steps,
        signal,
      );
      if (signal.aborted) return;
      setExtras((e) => (e ? { ...e, buttons: list } : e));
      setDone(
        `Macro saved to slot ${slot + 1}, bound to ${ATK_BUTTONS[macroButton]} and read back.`,
      );
    });
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      setR(null);
      setExtras(null);
      setBusy(false);
      setError("Mouse disconnected. Reconnect and read again.");
    };
    getHid()?.addEventListener("disconnect", disconnect);
    read();
    return () => {
      task.current?.abort();
      task.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pickStage = (s: number) => {
    setStage(s);
    if (r?.dpi[s - 1]) {
      setDx(String(r.dpi[s - 1].x));
      setDy(String(r.dpi[s - 1].y));
    }
  };
  const x = Number(dx),
    y = Number(dy);
  const cur = r?.dpi[stage - 1];
  const dpiChanged =
    !!cur && validAtkDpi(x) && validAtkDpi(y) && (x !== cur.x || y !== cur.y);
  const toggle = (
    key: "motionSync" | "angleSnap" | "ripple",
    title: string,
    index: string,
    note: string,
  ) => (
    <ConsoleModule
      index={index}
      title={title}
      part={PART}
      value={r ? onOff(r[key]) : undefined}
    >
      {r && (
        <>
          <p className="module-caption">{note}</p>
          <Segmented
            label={title}
            value={toggles[key]}
            disabled={busy}
            onChange={(v) => setToggles((t) => ({ ...t, [key]: v }))}
            options={[0, 1].map((v) => ({
              value: v,
              label: onOff(!!v),
              name: `${title} ${onOff(!!v).toLowerCase()}`,
              live: +r[key] === v,
            }))}
          />
          <ApplyRow
            from={onOff(r[key])}
            to={onOff(!!toggles[key])}
            label={`Apply ${title.toLowerCase()}`}
            changed={toggles[key] !== +r[key]}
            busy={busy}
            onApply={() =>
              apply({ kind: key, value: toggles[key] === 1 }, title)
            }
          />
        </>
      )}
    </ConsoleModule>
  );
  return (
    <section
      className="mouse-console"
      aria-label="ATK controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span className="console-led" data-on={r ? "" : undefined} />
            ATK · VXE
          </p>
          <h2>{atkModelName(device) ?? device.name}</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Read when this panel opens; each change is written once and confirmed by
        reading the mouse again. The protocol comes from community reverse
        engineering of the ATK hub and has not yet been checked on a physical
        ATK/VXE mouse by BROKE. Use a cable or the 2.4 GHz receiver — not
        Bluetooth.
      </p>

      <ConsoleModule
        index="01"
        title="Battery"
        part="B02_GROUP_Battery"
        value={r?.battery ? `${r.battery.percent}` : r ? "—" : undefined}
        unit={r?.battery ? "%" : undefined}
      >
        {r && (
          <p className="module-caption">
            {r.battery
              ? r.battery.charging
                ? "Charging"
                : "Not charging"
              : "This connection did not report a battery."}
          </p>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="02"
        title="Polling rate"
        part={PART}
        value={r ? `${r.hertz}` : undefined}
        unit="Hz"
      >
        {r && (
          <>
            <Segmented
              label="Polling rate"
              columns={4}
              value={hertz}
              disabled={busy}
              onChange={setHertz}
              options={rates.map((h) => ({
                value: h,
                label: h >= 1000 ? `${h / 1000}K` : String(h),
                name: `${h} Hz`,
                live: h === r.hertz,
                level: rates.indexOf(h) / (rates.length - 1),
              }))}
            />
            <p className="module-caption">
              Above 1000 Hz needs the high-rate receiver.
            </p>
            <ApplyRow
              from={`${r.hertz} Hz`}
              to={`${hertz} Hz`}
              label="Apply polling rate"
              changed={hertz !== r.hertz}
              busy={busy}
              onApply={() =>
                apply({ kind: "hertz", value: hertz }, "Polling rate")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="03"
        title="Sensitivity"
        part="B02_GROUP_Sensor"
        value={r ? dpiText(r) : undefined}
        unit={r?.dpiFormat ? "DPI" : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Active DPI stage"
              columns={Math.min(r.stages, 4)}
              value={active}
              disabled={busy}
              onChange={(v) => {
                setActive(v);
                pickStage(v);
              }}
              options={Array.from({ length: r.stages }, (_, i) => {
                const d = r.dpi[i];
                return {
                  value: i + 1,
                  label: d ? `${d.x}` : String(i + 1),
                  name: d
                    ? `Stage ${i + 1}: ${d.x} / ${d.y} DPI`
                    : `Stage ${i + 1}`,
                  note: `Stage ${i + 1}`,
                  live: i + 1 === r.active,
                };
              })}
            />
            <ApplyRow
              from={`Stage ${r.active}`}
              to={`stage ${active}`}
              label="Apply DPI stage"
              changed={active !== r.active}
              busy={busy}
              onApply={() =>
                apply({ kind: "active", value: active }, "DPI stage")
              }
            />
            {!r.dpiFormat && (
              <p className="module-caption">
                DPI values are stored differently from sensor to sensor, and
                BROKE does not know this model&rsquo;s format, so it neither
                shows nor changes them. Use hub.atk.pro for DPI.
              </p>
            )}
            <fieldset
              className="dpi-editor"
              disabled={busy}
              hidden={!r.dpiFormat}
            >
              <legend className="module-caption">
                Edit stage {stage} (50–30,000, steps of 50)
              </legend>
              <div className="dpi-fields">
                <label>
                  X
                  <input
                    type="number"
                    min={50}
                    max={30000}
                    step={50}
                    value={dx}
                    aria-label="X sensitivity"
                    onChange={(e) => setDx(e.target.value)}
                  />
                </label>
                <label>
                  Y
                  <input
                    type="number"
                    min={50}
                    max={30000}
                    step={50}
                    value={dy}
                    aria-label="Y sensitivity"
                    onChange={(e) => setDy(e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            {r.dpiFormat && (
              <ApplyRow
                from={cur ? `${cur.x} / ${cur.y}` : ""}
                to={`${dx} / ${dy}`}
                label="Apply DPI values"
                changed={dpiChanged}
                busy={busy}
                onApply={() =>
                  apply({ kind: "dpi", stage, x, y }, `Stage ${stage} DPI`)
                }
              />
            )}
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="04"
        title="Debounce"
        part="B02_GROUP_LeftButton"
        value={r ? `${r.debounce}` : undefined}
        unit="ms"
      >
        {r && (
          <>
            <Segmented
              label="Debounce"
              columns={debounceSteps.length}
              value={debounce}
              disabled={busy}
              onChange={setDebounce}
              options={debounceSteps.map((ms) => ({
                value: ms,
                label: String(ms),
                name: `${ms} ms`,
                live: ms === r.debounce,
              }))}
            />
            <ApplyRow
              from={`${r.debounce} ms`}
              to={`${debounce} ms`}
              label="Apply debounce"
              changed={debounce !== r.debounce}
              busy={busy}
              onApply={() =>
                apply({ kind: "debounce", value: debounce }, "Debounce")
              }
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="05"
        title="Sensor mode"
        part="B02_GROUP_Sensor"
        value={r ? sensorModes[r.sensor] : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Sensor mode"
              value={sensor}
              disabled={busy}
              onChange={setSensor}
              options={sensorModes.map((name, v) => ({
                value: v,
                label: name,
                name: `Sensor ${name}`,
                live: v === r.sensor,
              }))}
            />
            <ApplyRow
              from={sensorModes[r.sensor]}
              to={sensorModes[sensor]}
              label="Apply sensor mode"
              changed={sensor !== r.sensor}
              busy={busy}
              onApply={() =>
                apply({ kind: "sensor", value: sensor }, "Sensor mode")
              }
            />
          </>
        )}
      </ConsoleModule>

      {toggle(
        "motionSync",
        "Motion sync",
        "06",
        "Aligns sensor reports with USB polling.",
      )}
      {toggle(
        "angleSnap",
        "Angle snapping",
        "07",
        "Straightens near-straight movements.",
      )}
      {toggle(
        "ripple",
        "Ripple control",
        "08",
        "Smooths sensor jitter at high DPI.",
      )}

      <ConsoleModule
        index="09"
        title="Sleep"
        part="B02_GROUP_Battery"
        value={r ? sleepName(r.sleep) : undefined}
      >
        {r && (
          <>
            <Segmented
              label="Sleep after"
              columns={4}
              value={sleep}
              disabled={busy}
              onChange={setSleep}
              options={sleepSteps.map((t) => ({
                value: t,
                label: sleepName(t),
                name: `Sleep after ${sleepName(t)}`,
                live: t === r.sleep,
              }))}
            />
            <ApplyRow
              from={sleepName(r.sleep)}
              to={sleepName(sleep)}
              label="Apply sleep time"
              changed={sleep !== r.sleep}
              busy={busy}
              onApply={() =>
                apply({ kind: "sleep", value: sleep }, "Sleep time")
              }
            />
          </>
        )}
      </ConsoleModule>

      {extras?.profile && (
        <ConsoleModule
          index="10"
          title="Onboard profile"
          part={PART}
          value={`${extras.profile}`}
        >
          <Segmented
            label="Onboard profile"
            columns={4}
            value={profile}
            disabled={busy}
            onChange={setProfile}
            options={[1, 2, 3, 4].map((p) => ({
              value: p,
              label: String(p),
              name: `Profile ${p}`,
              live: p === extras.profile,
            }))}
          />
          <p className="module-caption">
            Each profile keeps its own DPI, rate and buttons; the panel reads
            them again after the switch.
          </p>
          <ApplyRow
            from={`Profile ${extras.profile}`}
            to={`profile ${profile}`}
            label="Apply profile"
            changed={profile !== extras.profile}
            busy={busy}
            onApply={applyProfile}
          />
        </ConsoleModule>
      )}

      {extras && (
        <ConsoleModule
          index="11"
          title="Buttons"
          part="B02_GROUP_LeftButton"
          value={current ? atkActionLabel(current) : "—"}
        >
          {extras.buttons ? (
            <>
              <Segmented
                label="Button"
                columns={3}
                value={button}
                disabled={busy}
                onChange={(i) => pickButton(i)}
                options={ATK_BUTTONS.map((name, i) => ({
                  value: i,
                  label: name,
                  name: `${name}: ${atkActionLabel(extras.buttons![i])}`,
                }))}
              />
              <label className="setting-field">
                Action
                <select
                  value={action}
                  disabled={busy}
                  aria-label={`Action for ${ATK_BUTTONS[button]}`}
                  onChange={(e) => setAction(e.target.value)}
                >
                  {ATK_ACTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
              <ApplyRow
                from={current ? atkActionLabel(current) : ""}
                to={chosen.label}
                label="Apply button"
                changed={
                  !!current &&
                  (current.klass !== chosen.action.klass ||
                    current.v1 !== chosen.action.v1 ||
                    current.v2 !== 0)
                }
                busy={busy}
                onApply={applyButton}
              />
            </>
          ) : (
            <p className="module-caption">
              This model&rsquo;s button table did not check out, so BROKE does
              not change buttons or macros on it.
            </p>
          )}
        </ConsoleModule>
      )}

      {extras?.buttons && (
        <ConsoleModule
          index="12"
          title="Macros"
          part={PART}
          value={atkActionLabel(extras.buttons[macroButton])}
        >
          <p className="module-caption">
            A macro is stored in one of {ATK_MACRO_SLOTS} slots on the mouse and
            played by the button it is bound to. Keys are captured only while
            the record box has focus and live only in this macro.
          </p>
          <Segmented
            label="Macro button"
            columns={3}
            value={macroButton}
            disabled={busy}
            onChange={setMacroButton}
            options={ATK_BUTTONS.map((name, i) => ({
              value: i,
              label: name,
              name: `Bind macro to ${name}`,
            }))}
          />
          <label className="setting-field">
            Slot
            <select
              value={slot}
              disabled={busy}
              aria-label="Macro slot"
              onChange={(e) => setSlot(Number(e.target.value))}
            >
              {Array.from({ length: ATK_MACRO_SLOTS }, (_, i) => (
                <option key={i} value={i}>
                  Slot {i + 1}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="console-read"
            disabled={busy}
            onClick={loadMacro}
          >
            Load slot {slot + 1}
          </button>
          <Segmented
            label="Play mode"
            columns={2}
            value={mode}
            disabled={busy}
            onChange={setMode}
            options={ATK_MACRO_MODES.map((m) => ({
              value: m.value,
              label: m.label,
              name: `Play ${m.label.toLowerCase()}`,
            }))}
          />
          <MacroEditor
            steps={steps}
            onChange={setSteps}
            max={ATK_MACRO_MAX}
            disabled={busy}
          />
          <ApplyRow
            from={atkActionLabel(extras.buttons[macroButton])}
            to={`macro in slot ${slot + 1}`}
            label="Save macro to button"
            changed={steps.length > 0}
            busy={busy}
            onApply={saveMacro}
          />
        </ConsoleModule>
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
