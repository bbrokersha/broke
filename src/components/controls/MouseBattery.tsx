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
export function MouseBattery({ device }: { device: Device }) {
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
  const [dpiStage, setDpiStage] = useState(1);
  const [desired, setDesired] = useState(1000);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const disconnect = (event: Event) => {
      if ((event as Event & { device: unknown }).device !== raw.current) return;
      task.current?.abort();
      task.current = null;
      setReading(null);
      setPolling(null);
      setDpi(null);
      setButtons(null);
      setConfirmed(false);
      setBusy(false);
      setError("Mouse disconnected. Reconnect and check again.");
    };
    getHid()?.addEventListener("disconnect", disconnect);
    return () => {
      task.current?.abort();
      task.current = null;
      getHid()?.removeEventListener("disconnect", disconnect);
    };
  }, []);
  const stop = () => {
    if (!task.current) return;
    task.current.abort();
    task.current = null;
    setReading(null);
    setPolling(null);
    setDpi(null);
    setButtons(null);
    setConfirmed(false);
    setBusy(false);
    setError(
      writing.current
        ? "Stopped waiting. The mouse may already have changed. Read its settings again before applying anything else."
        : "Read cancelled. Request fresh readings to continue.",
    );
  };
  const read = async (
    kind:
      | "battery"
      | "polling"
      | "apply"
      | "dpi"
      | "applyDpi"
      | "buttons"
      | "applyButton"
      | "applyValues" = "battery",
  ) => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    writing.current = kind.startsWith("apply");
    setBusy(true);
    if (kind === "buttons" || kind === "applyButton") setButtons(null);
    else if (kind === "battery") setReading(null);
    else if (kind === "dpi" || kind === "applyDpi" || kind === "applyValues")
      setDpi(null);
    else setPolling(null);
    setError("");
    setConfirmed(false);
    try {
      const granted = await findGrantedHid(device.id);
      if (controller.signal.aborted) return;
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
                controller.signal,
              )
            : await readMayaButtons(raw.current, controller.signal);
        if (!controller.signal.aborted) {
          setButtons(result);
          const id = kind === "applyButton" ? buttonId : 2;
          setButtonId(id);
          setButtonAction(
            mayaButtonAction(result.bindings.find((b) => b.button === id)) ?? 0,
          );
          setConfirmed(kind === "applyButton");
        }
      } else if (kind === "battery") {
        const result = await readMayaBattery(raw.current, controller.signal);
        if (!controller.signal.aborted) setReading(result);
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
                controller.signal,
              )
            : kind === "applyDpi" && dpi
              ? await applyMayaDpiStage(
                  raw.current,
                  dpi,
                  dpiStage,
                  controller.signal,
                )
              : await readMayaDpi(raw.current, controller.signal);
        if (!controller.signal.aborted) {
          setDpi(result);
          setDpiStage(result.active);
          setDpiX(String(result.stages[result.active - 1].x));
          setDpiY(String(result.stages[result.active - 1].y));
          setConfirmed(kind === "applyDpi" || kind === "applyValues");
        }
      } else {
        const result =
          kind === "apply" && polling
            ? await applyMayaPolling(
                raw.current,
                polling,
                desired,
                controller.signal,
              )
            : await readMayaPolling(raw.current, controller.signal);
        if (!controller.signal.aborted) {
          setPolling(result);
          setDesired(result.hertz);
          setConfirmed(kind === "apply");
        }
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
      }
    }
  };
  return (
    <section
      className="input-check keyboard-settings"
      aria-label="MAYA X controls"
      aria-busy={busy}
    >
      <h2>MAYA X controls</h2>
      <p className="control-note">
        Read settings from the mouse first. Review your changes, then apply
        them; success requires a matching device readback.
      </p>
      <button
        className="connect-button"
        disabled={busy}
        onClick={() => void read()}
      >
        Read battery
      </button>
      {reading && (
        <p className="control-note" role="status">
          {reading.percent}% · {reading.charging ? "Charging" : "Not charging"}{" "}
          · Last requested reading
        </p>
      )}
      <button
        className="connect-button"
        disabled={busy}
        onClick={() => void read("polling")}
      >
        Read polling rate
      </button>
      {polling && (
        <p className="control-note" role="status">
          {polling.hertz} Hz · Profile {polling.profile} · Last requested
          reading
        </p>
      )}
      {polling && (
        <div className="mouse-rate-editor">
          <label className="setting-field">
            Polling rate
            <select
              aria-label="Polling rate"
              value={desired}
              disabled={busy}
              onChange={(event) => {
                setDesired(Number(event.target.value));
                setConfirmed(false);
              }}
            >
              {mayaPollingOptions(device).map((rate) => (
                <option key={rate} value={rate}>
                  {rate} Hz
                </option>
              ))}
            </select>
          </label>
          <button
            className="connect-button"
            disabled={busy || desired === polling.hertz}
            onClick={() => void read("apply")}
          >
            Apply polling rate
          </button>
          <p className="control-note">
            Changes the active mouse profile. Connection-specific rates only;
            verified by reading the device again.
          </p>
        </div>
      )}
      <button
        className="connect-button"
        disabled={busy}
        onClick={() => void read("dpi")}
      >
        Read DPI stages
      </button>
      {dpi && (
        <div>
          <p className="control-note" role="status">
            Active DPI stage {dpi.active} · X {dpi.stages[dpi.active - 1].x} / Y{" "}
            {dpi.stages[dpi.active - 1].y} · Profile {dpi.profile} · Last
            requested reading
          </p>
          <label className="setting-field">
            DPI preset
            <select
              aria-label="DPI preset"
              disabled={busy}
              value={dpiStage}
              onChange={(event) => {
                setDpiStage(Number(event.target.value));
                setConfirmed(false);
              }}
            >
              {dpi.stages.map((stage, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} · X {stage.x} / Y {stage.y} DPI
                </option>
              ))}
            </select>
          </label>
          <button
            className="connect-button"
            disabled={busy || dpiStage === dpi.active}
            onClick={() => void read("applyDpi")}
          >
            Apply DPI preset
          </button>
          <p className="control-note">
            Switches to an existing preset stored on the mouse. Preset values
            stay unchanged.
          </p>
          {editableMayaDpi(dpi) ? (
            <fieldset className="dpi-values" disabled={busy}>
              <legend>Edit active preset {dpi.active}</legend>
              <p className="control-note" id="dpi-values-help">
                50–30,000 DPI in steps of 50. Changes X/Y for the active preset;
                other presets are preserved.
              </p>
              <label className="setting-field">
                X sensitivity
                <input
                  aria-label="X sensitivity"
                  aria-describedby="dpi-values-help"
                  type="number"
                  min="50"
                  max="30000"
                  step="50"
                  value={dpiX}
                  onChange={(event) => {
                    setDpiX(event.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              <label className="setting-field">
                Y sensitivity
                <input
                  aria-label="Y sensitivity"
                  aria-describedby="dpi-values-help"
                  type="number"
                  min="50"
                  max="30000"
                  step="50"
                  value={dpiY}
                  onChange={(event) => {
                    setDpiY(event.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              {(!validMayaDpi(Number(dpiX)) || !validMayaDpi(Number(dpiY))) && (
                <p className="control-note" role="status">
                  Enter multiples of 50 between 50 and 30,000.
                </p>
              )}
              <button
                className="connect-button"
                disabled={
                  busy ||
                  !validMayaDpi(Number(dpiX)) ||
                  !validMayaDpi(Number(dpiY)) ||
                  (Number(dpiX) === dpi.stages[dpi.active - 1].x &&
                    Number(dpiY) === dpi.stages[dpi.active - 1].y)
                }
                onClick={() => void read("applyValues")}
              >
                Apply DPI values
              </button>
            </fieldset>
          ) : (
            <p className="control-note">
              This firmware's DPI table is available for reading and preset
              switching only.
            </p>
          )}
        </div>
      )}
      <button
        className="connect-button"
        disabled={busy}
        onClick={() => void read("buttons")}
      >
        Read buttons
      </button>
      {buttons && (
        <div>
          <p className="control-note">
            Profile {buttons.profile} · Last requested assignments
          </p>
          <dl className="button-assignments">
            {buttons.bindings.map((binding) => (
              <div key={binding.button}>
                <dt>
                  {mayaButtons.find((b) => b.id === binding.button)?.label}
                </dt>
                <dd>
                  {mayaButtonActions.find(
                    (a) => a.code === mayaButtonAction(binding),
                  )?.label ?? "Custom assignment · read only"}
                </dd>
              </div>
            ))}
          </dl>
          <label className="setting-field">
            Button to change
            <select
              aria-label="Button to change"
              disabled={busy}
              value={buttonId}
              onChange={(event) => {
                const id = Number(event.target.value);
                setButtonId(id);
                setButtonAction(
                  mayaButtonAction(
                    buttons.bindings.find((b) => b.button === id),
                  ) ?? 0,
                );
                setConfirmed(false);
              }}
            >
              {mayaButtons
                .filter((b) => b.id !== 1)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
            </select>
          </label>
          <label className="setting-field">
            Button action
            <select
              aria-label="Button action"
              disabled={
                busy ||
                mayaButtonAction(
                  buttons.bindings.find((b) => b.button === buttonId),
                ) === null ||
                mayaButtonAction(buttons.bindings[0]) !== 1
              }
              value={buttonAction}
              onChange={(event) => {
                setButtonAction(Number(event.target.value));
                setConfirmed(false);
              }}
            >
              {buttonAction === 0 && (
                <option value={0}>Custom assignment · read only</option>
              )}
              {mayaButtonActions.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <p className="control-note">
            Editing requires a standard left click on the left button. Existing
            macros and custom assignments are read-only.
          </p>
          <button
            className="connect-button"
            disabled={
              busy ||
              mayaButtonAction(buttons.bindings[0]) !== 1 ||
              mayaButtonAction(
                buttons.bindings.find((b) => b.button === buttonId),
              ) === null ||
              mayaButtonAction(
                buttons.bindings.find((b) => b.button === buttonId),
              ) === buttonAction
            }
            onClick={() => void read("applyButton")}
          >
            Apply button assignment
          </button>
        </div>
      )}
      {busy && (
        <div className="operation-status">
          <p className="control-note" role="status">
            Communicating with mouse…
          </p>
          <button className="connect-button" onClick={stop}>
            Stop operation
          </button>
        </div>
      )}
      {confirmed && (
        <p className="control-note" role="status">
          Applied and read back from the mouse.
        </p>
      )}
      {error && (
        <p className="selection-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
