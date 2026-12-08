import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  M690_DPI,
  M690_EFFECTS,
  M690_RATES,
  applyRedragonM690,
  m690Actions,
  m690Interface,
  m690Snap,
  m690Wireless,
  readRedragonM690,
  type M690Change,
  type M690Hid,
  type M690Light,
  type M690State,
} from "@/services/hardware/redragonM690";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";
const show = (v: number | null) => (v === null ? "—" : String(v));
const BRIGHTNESS = ["25%", "50%", "75%", "100%"];
type Draft = {
  mode: (typeof M690_EFFECTS)[number];
  color: string;
  speed: number;
  brightness: number;
};
const draftOf = (l: M690Light): Draft => ({
  mode: l.mode ?? "Static",
  color: l.color,
  speed: l.speed ?? 3,
  brightness: l.brightness ?? 2,
});

/** Redragon M690 PRO, cable and receiver (redragonM690.ts). */
export function RedragonM690Console({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<M690State | null>(null);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [button, setButton] = useState(0);
  const [pick, setPick] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const wireless = m690Wireless(device);
  const adopt = (x: M690State) => {
    setS(x);
    setPick((x.buttons[button] ?? x.buttons[0]).action);
    setDraft(draftOf(x.light));
    setDpi(String(x.stages[stage - 1] ?? ""));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, m690Interface);
    if (!granted || !m690Interface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as M690Hid;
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
    void run(async () => adopt(await readRedragonM690(await raw())));
  const apply = (change: M690Change, label: string) =>
    void run(async () => {
      adopt(await applyRedragonM690(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1] ?? null;
  const min = M690_DPI[0];
  const max = M690_DPI[M690_DPI.length - 1];
  const snapped =
    Number.isFinite(value) && value >= min && value <= max
      ? m690Snap(value)
      : null;
  const bound = s?.buttons[button];
  const actions = m690Actions();
  const light = s?.light;
  const lightChanged =
    !!draft &&
    !!light &&
    (draft.mode !== light.mode ||
      (draft.mode === "Static" &&
        (draft.color.toLowerCase() !== light.color ||
          draft.brightness !== light.brightness)) ||
      ((draft.mode === "Wave" || draft.mode === "Breathing") &&
        (draft.speed !== light.speed ||
          draft.brightness !== light.brightness)));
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
            Redragon · {wireless ? "2.4 GHz receiver" : "cable"}
          </p>
          <h2>Redragon M690 PRO</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written, then read back from the mouse. Built from notes
        in which these settings were written and read back on three physical
        M690 PRO mice in Chrome; not yet checked by BROKE. The cable and the
        receiver keep separate settings. Battery is not shown: the mouse does
        not give it to a browser. Macros stay in the Redragon software.
        {wireless &&
          " Wake the mouse before a change: the receiver accepts changes while the mouse is off, and the mouse undoes them when it reconnects."}
      </p>

      {s && (
        <ConsoleModule
          index="01"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active - 1] ?? 0}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={3}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1] ?? ""));
            }}
            options={s.stages.map((v, i) => ({
              value: i + 1,
              label: show(v),
              name: `Stage ${i + 1}: ${show(v)} DPI`,
              note: `Stage ${i + 1}`,
              live: s.active === i + 1,
            }))}
          />
          <ApplyRow
            from={`Stage ${s.active}`}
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
              min={min}
              max={max}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={show(cur)}
            to={snapped === null ? dpi : String(snapped)}
            label="Apply DPI"
            changed={snapped !== null && snapped !== cur}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "dpi", stage, value: snapped! },
                `Stage ${stage} DPI`,
              )
            }
          />
          <p className="module-caption">
            250–8,000; the value snaps to the nearest of the 24 steps the
            Redragon software offers.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={2}
          title="Polling rate"
          part={PCB}
          current={s.hertz ?? 0}
          options={M690_RATES.map(([hz]) => hz)}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}

      {s && bound && (
        <ConsoleModule
          index="03"
          title="Buttons"
          part="B02_GROUP_LeftButton"
          value={bound.action}
        >
          <Segmented
            label="Button"
            columns={3}
            value={button}
            disabled={busy}
            onChange={(v) => {
              setButton(v);
              setPick(s.buttons[v].action);
            }}
            options={s.buttons.map((b, i) => ({
              value: i,
              label: b.name,
              name: `${b.name}: ${b.action}`,
              note: b.action,
            }))}
          />
          <label className="setting-field">
            {bound.name} does
            <select
              value={pick}
              disabled={busy}
              aria-label={`Action for ${bound.name}`}
              onChange={(e) => setPick(e.target.value)}
            >
              {!actions.includes(bound.action) && (
                <option value={bound.action}>{bound.action}</option>
              )}
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <ApplyRow
            from={bound.action}
            to={pick}
            label="Apply button"
            changed={pick !== bound.action && actions.includes(pick)}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "button", index: button, action: pick },
                `${bound.name} button`,
              )
            }
          />
          <p className="module-caption">
            Left click must stay on at least one button. Macros and other vendor
            actions are shown and left as they are.
          </p>
        </ConsoleModule>
      )}
      {s && light && draft && (
        <ConsoleModule
          index="04"
          title="Lighting"
          part={PCB}
          value={light.mode ?? "Unknown"}
        >
          <Segmented
            label="Effect"
            columns={4}
            value={M690_EFFECTS.indexOf(draft.mode)}
            disabled={busy}
            onChange={(i) => setDraft({ ...draft, mode: M690_EFFECTS[i] })}
            options={M690_EFFECTS.map((e, i) => ({
              value: i,
              label: e,
              name: `Lighting: ${e}`,
              live: e === light.mode,
            }))}
          />
          {draft.mode === "Static" && (
            <label className="setting-field">
              Colour
              <input
                type="color"
                value={draft.color}
                disabled={busy}
                aria-label="Lighting colour"
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </label>
          )}
          {(draft.mode === "Wave" || draft.mode === "Breathing") && (
            <Segmented
              label="Effect speed"
              columns={5}
              value={draft.speed}
              disabled={busy}
              onChange={(v) => setDraft({ ...draft, speed: v })}
              options={[1, 2, 3, 4, 5].map((v) => ({
                value: v,
                label: String(v),
                name: `Speed ${v}`,
              }))}
            />
          )}
          {draft.mode !== "Off" && (
            <Segmented
              label="Brightness"
              columns={4}
              value={draft.brightness}
              disabled={busy}
              onChange={(v) => setDraft({ ...draft, brightness: v })}
              options={BRIGHTNESS.map((b, i) => ({
                value: i + 1,
                label: b,
                name: `Brightness ${b}`,
              }))}
            />
          )}
          <ApplyRow
            from={light.mode ?? "Unknown"}
            to={draft.mode}
            label="Apply lighting"
            changed={lightChanged}
            busy={busy}
            onApply={() => apply({ kind: "light", ...draft }, "Lighting")}
          />
          <p className="module-caption">
            Speed 5 is the fastest. Off keeps the Static colour for later.
          </p>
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
