import { useEffect, useRef, useState } from "react";
import type { Device } from "@/types/device";
import { findGrantedHid, getHid } from "@/services/browser";
import {
  readMayaBattery,
  readMayaButtons,
  applyMayaButton,
  mayaButtons,
  mayaButtonActions,
  mayaButtonAction,
  type ButtonsReading,
  readMayaDpi,
  applyMayaDpiStage,
  applyMayaDpiValues,
  validMayaDpi,
  editableMayaDpi,
  type DpiReading,
  applyMayaPolling,
  mayaPollingOptions,
  readMayaPolling,
  type PollingReading,
  type BatteryHid,
  type BatteryReading,
} from "@/services/hardware/maya";
import { ApplyRow, ConsoleModule, Segmented, focusPart } from "./console";

type Read = "battery" | "polling" | "dpi" | "buttons";
type Write = "apply" | "applyDpi" | "applyValues" | "applyButton";
type Kind = Read | Write;
// Parts of the B-02 model that each block of the panel talks about.
const PART = {
  battery: "B02_GROUP_Battery",
  polling: "B02_GROUP_MainPCB",
  dpi: "B02_GROUP_Sensor",
  buttons: "B02_GROUP_LeftButton",
} as const;
const STEP: Record<Kind, string> = {
  battery: "Reading battery",
  polling: "Reading polling rate",
  dpi: "Reading DPI table",
  buttons: "Reading button assignments",
  apply: "Writing polling rate",
  applyDpi: "Switching DPI preset",
  applyValues: "Writing DPI values",
  applyButton: "Writing button assignment",
};
const ALL: Read[] = ["battery", "polling", "dpi", "buttons"];
const rateLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}K` : String(hz));
const dpiLabel = (s: { x: number; y: number }) =>
  s.x === s.y ? `${s.x}` : `${s.x} / ${s.y}`;

/**
 * MAYA X technical panel. It reads the mouse once when opened; a change is
 * sent only on Apply and confirmed by reading the mouse again (see maya.ts).
 */
export function MouseConsole({ device }: { device: Device }) {
  const task = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const raw = useRef<BatteryHid | null>(null);
  const [reading, setReading] = useState<BatteryReading | null>(null);
  const [polling, setPolling] = useState<PollingReading | null>(null);
  const [dpi, setDpi] = useState<DpiReading | null>(null);
  const [buttons, setButtons] = useState<ButtonsReading | null>(null);
  const [buttonId, setButtonId] = useState(2);
  const [buttonAction, setButtonAction] = useState(2);
  const [dpiX, setDpiX] = useState("");
  const [dpiY, setDpiY] = useState("");
  const [linked, setLinked] = useState(true);
  const [dpiStage, setDpiStage] = useState(1);
  const [desired, setDesired] = useState(1000);
  const [confirmed, setConfirmed] = useState("");
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clear = () => {
    setReading(null);
    setPolling(null);
    setDpi(null);
    setButtons(null);
    setConfirmed("");
    setBusy(false);
    setStep("");
  };
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      clear();
      setError("Mouse disconnected. Reconnect and check again.");
    };
    getHid()?.addEventListener("disconnect", disconnect);
    return () => {
      task.current?.abort();
      task.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
      focusPart(null);
    };
  }, []);
  const stop = () => {
    if (!task.current) return;
    task.current.abort();
    task.current = null;
    clear();
    setError(
      writing.current
        ? "Stopped waiting. The mouse may already have changed. Read its settings again before applying anything else."
        : "Read cancelled. Request fresh readings to continue.",
    );
  };
  const perform = async (kind: Kind, signal: AbortSignal) => {
    setStep(STEP[kind]);
    if (kind === "buttons" || kind === "applyButton") setButtons(null);
    else if (kind === "battery") setReading(null);
    else if (kind === "dpi" || kind === "applyDpi" || kind === "applyValues")
      setDpi(null);
    else setPolling(null);
    // Settings travel over the vendor interface (usage page 0xFFFF); the
    // mouse interface of the same receiver cannot carry them.
    const granted = await findGrantedHid(device.id, (d) =>
      d.collections.some(
        (c) =>
          c.usagePage === 0xffff &&
          c.featureReports?.some((r) => r.reportId === 0),
      ),
    );
    if (signal.aborted) return;
    if (!granted)
      throw new Error(
        "Device permission is no longer available. Choose the mouse again.",
      );
    raw.current = granted as BatteryHid;
    if (kind === "buttons" || kind === "applyButton") {
      const result =
        kind === "applyButton" && buttons
          ? await applyMayaButton(
              raw.current,
              buttons,
              buttonId,
              buttonAction,
              signal,
            )
          : await readMayaButtons(raw.current, signal);
      if (signal.aborted) return;
      setButtons(result);
      const id = kind === "applyButton" ? buttonId : 2;
      setButtonId(id);
      setButtonAction(
        mayaButtonAction(result.bindings.find((b) => b.button === id)) ?? 0,
      );
      if (kind === "applyButton") setConfirmed("Button assignment");
    } else if (kind === "battery") {
      const result = await readMayaBattery(raw.current, signal);
      if (!signal.aborted) setReading(result);
    } else if (
      kind === "dpi" ||
      kind === "applyDpi" ||
      kind === "applyValues"
    ) {
      const result =
        kind === "applyValues" && dpi
          ? await applyMayaDpiValues(
              raw.current,
              dpi,
              Number(dpiX),
              Number(dpiY),
              signal,
            )
          : kind === "applyDpi" && dpi
            ? await applyMayaDpiStage(raw.current, dpi, dpiStage, signal)
            : await readMayaDpi(raw.current, signal);
      if (signal.aborted) return;
      setDpi(result);
      setDpiStage(result.active);
      const active = result.stages[result.active - 1];
      setDpiX(String(active.x));
      setDpiY(String(active.y));
      setLinked(active.x === active.y);
      if (kind === "applyDpi") setConfirmed("DPI preset");
      if (kind === "applyValues") setConfirmed("DPI values");
    } else {
      const result =
        kind === "apply" && polling
          ? await applyMayaPolling(raw.current, polling, desired, signal)
          : await readMayaPolling(raw.current, signal);
      if (signal.aborted) return;
      setPolling(result);
      setDesired(result.hertz);
      if (kind === "apply") setConfirmed("Polling rate");
    }
  };
  const run = async (kinds: Kind[]) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    writing.current = kinds.some((k) => k.startsWith("apply"));
    setBusy(true);
    setError("");
    setConfirmed("");
    try {
      for (const kind of kinds) {
        await perform(kind, controller.signal);
        if (controller.signal.aborted) return;
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error
            ? e.message
            : "The mouse operation failed. Read its settings again.",
        );
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(false);
        setStep("");
      }
    }
  };
  const read = (kind: Kind) => void run([kind]);
  // Opening the panel reads everything once (reads change nothing on the
  // mouse). Writes still happen only on Apply.
  useEffect(() => {
    void run(ALL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const options = mayaPollingOptions(device);
  const active = dpi ? dpi.stages[dpi.active - 1] : null;
  const peak = dpi ? Math.max(...dpi.stages.map((s) => Math.max(s.x, s.y))) : 1;
  const x = Number(dpiX),
    y = Number(dpiY);
  const validValues = validMayaDpi(x) && validMayaDpi(y);
  const binding = buttons?.bindings.find((b) => b.button === buttonId);
  const editableButtons =
    !!buttons && mayaButtonAction(buttons.bindings[0]) === 1;
  const currentAction = mayaButtonAction(binding);
  const actionName = (code: number | null) =>
    mayaButtonActions.find((a) => a.code === code)?.label ??
    "Custom assignment";
  const setDpiValue = (axis: "x" | "y", value: string) => {
    if (axis === "x" || linked) setDpiX(value);
    if (axis === "y" || linked) setDpiY(value);
    setConfirmed("");
  };
  return (
    <section
      className="mouse-console"
      aria-label="MAYA X controls"
      aria-busy={busy}
    >
      <header className="console-head">
        <div>
          <p className="console-kicker">
            <span
              className="console-led"
              data-on={reading || polling || dpi || buttons ? "" : undefined}
            />
            LAMZU · {device.productId === 0x001c ? "Cable" : "8K dongle"}
          </p>
          <h2>MAYA X controls</h2>
        </div>
        {error && !busy && (
          <button
            type="button"
            className="console-read"
            onClick={() => void run(ALL)}
          >
            Try again
          </button>
        )}
      </header>
      <p className="console-note">
        Settings are read when this panel opens. Changes are sent only when you
        apply, and each one is confirmed by reading the mouse again.
      </p>

      <ConsoleModule
        index="01"
        title="Battery"
        part={PART.battery}
        readLabel="Read battery"
        onRead={() => read("battery")}
        disabled={busy}
        value={reading ? `${reading.percent}` : undefined}
        unit="%"
      >
        {reading && (
          <>
            <div
              className="battery-meter"
              aria-hidden="true"
              style={{ ["--level" as string]: reading.percent / 100 }}
            >
              {Array.from({ length: 20 }, (_, i) => (
                <i
                  key={i}
                  style={{ ["--i" as string]: i }}
                  data-on={i < Math.round(reading.percent / 5) ? "" : undefined}
                />
              ))}
            </div>
            <p className="module-caption">
              {reading.percent}% ·{" "}
              {reading.charging ? "Charging" : "Not charging"}
            </p>
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="02"
        title="Polling rate"
        part={PART.polling}
        readLabel="Read polling rate"
        onRead={() => read("polling")}
        disabled={busy}
        value={polling ? polling.hertz : undefined}
        unit={`Hz · profile ${polling?.profile ?? ""}`}
      >
        {polling && (
          <>
            <Segmented
              label="Polling rate"
              disabled={busy}
              value={desired}
              onChange={(rate) => {
                setDesired(rate);
                setConfirmed("");
              }}
              options={options.map((rate) => ({
                value: rate,
                name: `${rate} Hz`,
                label: rateLabel(rate),
                note: "Hz",
                live: rate === polling.hertz,
                level: Math.log2(rate / 62.5) / Math.log2(8000 / 62.5),
              }))}
            />
            <ApplyRow
              from={`${polling.hertz} Hz`}
              to={`${desired} Hz`}
              label="Apply polling rate"
              changed={desired !== polling.hertz}
              busy={busy}
              onApply={() => read("apply")}
            />
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="03"
        title="Sensitivity"
        part={PART.dpi}
        readLabel="Read DPI stages"
        onRead={() => read("dpi")}
        disabled={busy}
        value={active ? dpiLabel(active) : undefined}
        unit={
          dpi
            ? `DPI · preset ${dpi.active} · profile ${dpi.profile}`
            : undefined
        }
      >
        {dpi && active && (
          <>
            <Segmented
              label="DPI preset"
              disabled={busy}
              value={dpiStage}
              onChange={(stage) => {
                setDpiStage(stage);
                setConfirmed("");
              }}
              options={dpi.stages.map((s, i) => ({
                value: i + 1,
                name: `Preset ${i + 1}: X ${s.x} / Y ${s.y} DPI`,
                label: dpiLabel(s),
                note: String(i + 1).padStart(2, "0"),
                live: i + 1 === dpi.active,
                level: Math.max(s.x, s.y) / peak,
              }))}
            />
            <ApplyRow
              from={`Preset ${dpi.active}`}
              to={`Preset ${dpiStage}`}
              label="Apply DPI preset"
              changed={dpiStage !== dpi.active}
              busy={busy}
              onApply={() => read("applyDpi")}
            />
            {editableMayaDpi(dpi) ? (
              <fieldset className="dpi-editor" disabled={busy}>
                <legend>Edit active preset {dpi.active}</legend>
                <input
                  type="range"
                  className="dpi-slider"
                  aria-label="DPI slider"
                  min="50"
                  max="6400"
                  step="50"
                  value={Math.min(6400, validMayaDpi(x) ? x : active.x)}
                  onChange={(event) => setDpiValue("x", event.target.value)}
                />
                <div className="dpi-fields">
                  <label>
                    <span>X</span>
                    <input
                      aria-label="X sensitivity"
                      aria-describedby="dpi-values-help"
                      type="number"
                      inputMode="numeric"
                      min="50"
                      max="30000"
                      step="50"
                      value={dpiX}
                      onChange={(event) => setDpiValue("x", event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="dpi-link"
                    aria-pressed={linked}
                    aria-label="Link X and Y"
                    onClick={() => {
                      setLinked(!linked);
                      if (!linked) setDpiY(dpiX);
                    }}
                  >
                    {linked ? "X = Y" : "X ≠ Y"}
                  </button>
                  <label>
                    <span>Y</span>
                    <input
                      aria-label="Y sensitivity"
                      aria-describedby="dpi-values-help"
                      type="number"
                      inputMode="numeric"
                      min="50"
                      max="30000"
                      step="50"
                      value={dpiY}
                      onChange={(event) => setDpiValue("y", event.target.value)}
                    />
                  </label>
                </div>
                <p
                  className="module-caption"
                  id="dpi-values-help"
                  data-invalid={validValues ? undefined : ""}
                >
                  {validValues
                    ? "50–30,000 DPI in steps of 50. The slider covers 50–6,400; type higher values. Other presets are preserved."
                    : "Enter multiples of 50 between 50 and 30,000."}
                </p>
                <ApplyRow
                  from={dpiLabel(active)}
                  to={validValues ? dpiLabel({ x, y }) : "—"}
                  label="Apply DPI values"
                  changed={validValues && (x !== active.x || y !== active.y)}
                  busy={busy}
                  onApply={() => read("applyValues")}
                />
              </fieldset>
            ) : (
              <p className="module-caption">
                This firmware's DPI table is available for reading and preset
                switching only.
              </p>
            )}
          </>
        )}
      </ConsoleModule>

      <ConsoleModule
        index="04"
        title="Buttons"
        part={PART.buttons}
        readLabel="Read buttons"
        onRead={() => read("buttons")}
        disabled={busy}
        value={buttons ? buttons.bindings.length : undefined}
        unit={buttons ? `buttons · profile ${buttons.profile}` : undefined}
      >
        {buttons && (
          <>
            <Segmented
              label="Button to change"
              disabled={busy}
              columns={1}
              value={buttonId}
              onChange={(id) => {
                setButtonId(id);
                setButtonAction(
                  mayaButtonAction(
                    buttons.bindings.find((b) => b.button === id),
                  ) ?? 0,
                );
                setConfirmed("");
              }}
              options={mayaButtons.map((b) => {
                const code = mayaButtonAction(
                  buttons.bindings.find((x) => x.button === b.id),
                );
                return {
                  value: b.id,
                  name: `${b.label}: ${actionName(code)}`,
                  label: b.label,
                  note:
                    b.id === 1
                      ? `${actionName(code)} · protected`
                      : code === null
                        ? "Custom · read only"
                        : actionName(code),
                  disabled: b.id === 1,
                };
              })}
            />
            {currentAction === null || !editableButtons ? (
              <p className="module-caption">
                {!editableButtons
                  ? "Editing requires a standard left click on the left button."
                  : "This button holds a macro or custom assignment. It stays read-only."}
              </p>
            ) : (
              <Segmented
                label="Button action"
                disabled={busy}
                columns={4}
                value={buttonAction}
                onChange={(code) => {
                  setButtonAction(code);
                  setConfirmed("");
                }}
                options={mayaButtonActions.map((a) => ({
                  value: a.code,
                  name: a.label,
                  label: a.label,
                  live: a.code === currentAction,
                }))}
              />
            )}
            <ApplyRow
              from={actionName(currentAction)}
              to={actionName(buttonAction)}
              label="Apply button assignment"
              changed={
                editableButtons &&
                currentAction !== null &&
                currentAction !== buttonAction
              }
              busy={busy}
              onApply={() => read("applyButton")}
            />
          </>
        )}
      </ConsoleModule>

      <div
        className="console-status"
        data-state={busy ? "busy" : error ? "error" : confirmed ? "ok" : "idle"}
      >
        {busy ? (
          <>
            <p role="status">
              <span className="console-pulse" aria-hidden="true" />
              {step || "Communicating with mouse"}…
            </p>
            <button type="button" className="module-read" onClick={stop}>
              Stop operation
            </button>
          </>
        ) : confirmed ? (
          <p role="status">{confirmed} applied and read back from the mouse.</p>
        ) : null}
        {error && (
          <p className="selection-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
