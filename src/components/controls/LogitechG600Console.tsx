import { useEffect, useRef, useState } from "react";
import { ApplyRow, Choice, ConsoleModule, Segmented } from "./console";
import { findGrantedHid } from "@/services/browser";
import {
  G600_DPI,
  G600_EFFECTS,
  G600_RATES,
  applyLogitechG600,
  g600Actions,
  g600Interface,
  readLogitechG600,
  type G600Change,
  type G600Hid,
  type G600Light,
  type G600State,
} from "@/services/hardware/logitechG600";
import type { Device } from "@/types/device";

const SENSOR = "B02_GROUP_Sensor";
const PCB = "B02_GROUP_MainPCB";
const show = (v: number | null) => (v === null ? "Off" : String(v));
type Draft = {
  mode: (typeof G600_EFFECTS)[number];
  color: string;
  seconds: number;
};
const draftOf = (l: G600Light): Draft => ({
  mode: l.mode ?? "Solid",
  color: l.mode === "Off" ? "#ffffff" : l.color,
  seconds: l.seconds >= 1 && l.seconds <= 15 ? l.seconds : 4,
});

/** Logitech G600 on-board profiles (logitechG600.ts). */
export function LogitechG600Console({ device }: { device: Device }) {
  const busyRef = useRef(false);
  const [s, setS] = useState<G600State | null>(null);
  const [profile, setProfile] = useState(1);
  const [stage, setStage] = useState(1);
  const [dpi, setDpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [button, setButton] = useState(0);
  const [pick, setPick] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const adopt = (x: G600State) => {
    setS(x);
    setProfile(x.profile);
    setPick(x.buttons[button] ?? x.buttons[0]);
    setDraft(draftOf(x.light));
    setDpi(String(x.stages[stage - 1] ?? ""));
  };
  const raw = async () => {
    const granted = await findGrantedHid(device.id, g600Interface);
    if (!granted || !g600Interface(granted))
      throw new Error(
        "Device permission is no longer available. Connect the mouse again.",
      );
    return granted as unknown as G600Hid;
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
    void run(async () => adopt(await readLogitechG600(await raw())));
  const apply = (change: G600Change, label: string) =>
    void run(async () => {
      adopt(await applyLogitechG600(await raw(), change));
      setDone(`${label} applied and read back from the mouse.`);
    });
  useEffect(() => {
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.id]);

  const value = Number(dpi);
  const cur = s?.stages[stage - 1] ?? null;
  const validDpi =
    Number.isInteger(value) &&
    value >= G600_DPI.min &&
    value <= G600_DPI.max &&
    value % G600_DPI.step === 0;
  const bound = s?.buttons[button];
  const actions = g600Actions();
  const light = s?.light;
  const lightChanged =
    !!draft &&
    !!light &&
    (draft.mode !== light.mode ||
      (draft.mode !== "Off" && draft.color.toLowerCase() !== light.color) ||
      ((draft.mode === "Breathe" || draft.mode === "Cycle") &&
        draft.seconds !== light.seconds));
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
            Logitech · on-board profile {s?.profile ?? "—"}
          </p>
          <h2>Logitech G600</h2>
        </div>
        {error && !busy && (
          <button type="button" className="console-read" onClick={read}>
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Each change is written to the profile in use, then read back from the
        mouse. Built from libratbag&apos;s G600 driver; not yet checked by
        BROKE. The G-shift layer, the DPI shift value and macros stay as they
        are. Logitech G HUB or Gaming Software can hold the mouse: close it
        first.
      </p>

      {s && (
        <ConsoleModule
          index="01"
          title="Profile"
          part={PCB}
          value={`Profile ${s.profile}`}
        >
          <Segmented
            label="Profile"
            columns={3}
            value={profile}
            disabled={busy}
            onChange={setProfile}
            options={[1, 2, 3].map((v) => ({
              value: v,
              label: String(v),
              name: `Profile ${v}`,
              live: s.profile === v,
            }))}
          />
          <ApplyRow
            from={`Profile ${s.profile}`}
            to={`profile ${profile}`}
            label="Switch profile"
            changed={profile !== s.profile}
            busy={busy}
            onApply={() =>
              apply({ kind: "profile", value: profile }, "Profile")
            }
          />
          <p className="module-caption">
            The mouse starts a profile at its default stage. Settings below
            belong to the profile in use.
          </p>
        </ConsoleModule>
      )}

      {s && (
        <ConsoleModule
          index="02"
          title="Sensitivity"
          part={SENSOR}
          value={s.stages[s.active - 1] ?? 0}
          unit="DPI"
        >
          <Segmented
            label="DPI stage"
            columns={4}
            value={stage}
            disabled={busy}
            onChange={(v) => {
              setStage(v);
              setDpi(String(s.stages[v - 1] ?? ""));
            }}
            options={s.stages.map((v, i) => ({
              value: i + 1,
              label: show(v),
              name: `Stage ${i + 1}: ${show(v)}${v === null ? "" : " DPI"}`,
              note: s.start === i + 1 ? `${i + 1} · default` : `Stage ${i + 1}`,
              live: s.active === i + 1,
            }))}
          />
          <ApplyRow
            from={`Stage ${s.active}`}
            to={`stage ${stage}`}
            label="Make this stage active"
            changed={s.active !== stage && cur !== null}
            busy={busy}
            onApply={() =>
              apply({ kind: "active", value: stage }, "Active stage")
            }
          />
          <ApplyRow
            from={`Stage ${s.start}`}
            to={`stage ${stage}`}
            label="Make this stage the default"
            changed={s.start !== stage && cur !== null}
            busy={busy}
            onApply={() =>
              apply({ kind: "start", value: stage }, "Default stage")
            }
          />
          <label className="setting-field">
            Stage {stage} DPI
            <input
              type="number"
              min={G600_DPI.min}
              max={G600_DPI.max}
              step={G600_DPI.step}
              value={dpi}
              disabled={busy}
              aria-label={`Stage ${stage} DPI`}
              onChange={(e) => setDpi(e.target.value)}
            />
          </label>
          <ApplyRow
            from={show(cur)}
            to={dpi}
            label="Apply DPI"
            changed={validDpi && value !== cur}
            busy={busy}
            onApply={() =>
              apply({ kind: "dpi", stage, value }, `Stage ${stage} DPI`)
            }
          />
          <p className="module-caption">
            200–8,200 in steps of 50. A stage that is off can be given a value
            here; BROKE does not turn stages off.
          </p>
        </ConsoleModule>
      )}
      {s && (
        <Choice
          index={3}
          title="Polling rate"
          part={PCB}
          current={s.hertz}
          options={G600_RATES}
          show={(v) => `${v} Hz`}
          label="Apply polling rate"
          busy={busy}
          onApply={(v) => apply({ kind: "hertz", value: v }, "Polling rate")}
        />
      )}

      {s && bound !== undefined && (
        <ConsoleModule
          index="04"
          title="Buttons"
          part="B02_GROUP_LeftButton"
          value={bound}
        >
          <label className="setting-field">
            Button
            <select
              value={button}
              disabled={busy}
              aria-label="Button"
              onChange={(e) => {
                const v = Number(e.target.value);
                setButton(v);
                setPick(s.buttons[v]);
              }}
            >
              {s.buttons.map((b, i) => (
                <option key={i} value={i}>
                  {`Button ${i + 1}: ${b}`}
                </option>
              ))}
            </select>
          </label>
          <label className="setting-field">
            Button {button + 1} does
            <select
              value={pick}
              disabled={busy}
              aria-label={`Action for button ${button + 1}`}
              onChange={(e) => setPick(e.target.value)}
            >
              {!actions.includes(bound) && (
                <option value={bound}>{bound}</option>
              )}
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <ApplyRow
            from={bound}
            to={pick}
            label="Apply button"
            changed={pick !== bound && actions.includes(pick)}
            busy={busy}
            onApply={() =>
              apply(
                { kind: "button", index: button, action: pick },
                `Button ${button + 1}`,
              )
            }
          />
          <p className="module-caption">
            Buttons are numbered as the mouse stores them; the current action
            shows which is which. Left click must stay on at least one button.
            Key combinations and other actions are shown and left as they are.
          </p>
        </ConsoleModule>
      )}
      {s && light && draft && (
        <ConsoleModule
          index="05"
          title="Lighting"
          part={PCB}
          value={light.mode ?? "Unknown"}
        >
          <Segmented
            label="Effect"
            columns={4}
            value={G600_EFFECTS.indexOf(draft.mode)}
            disabled={busy}
            onChange={(i) => setDraft({ ...draft, mode: G600_EFFECTS[i] })}
            options={G600_EFFECTS.map((e, i) => ({
              value: i,
              label: e,
              name: `Lighting: ${e}`,
              live: e === light.mode,
            }))}
          />
          {draft.mode !== "Off" && (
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
          {(draft.mode === "Breathe" || draft.mode === "Cycle") && (
            <label className="setting-field">
              Seconds per cycle
              <input
                type="number"
                min={1}
                max={15}
                value={draft.seconds}
                disabled={busy}
                aria-label="Seconds per cycle"
                onChange={(e) =>
                  setDraft({ ...draft, seconds: Number(e.target.value) })
                }
              />
            </label>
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
            Breathe and Cycle take 1–15 seconds. Off sets the colour to black,
            so pick it again when turning the light back on.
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
