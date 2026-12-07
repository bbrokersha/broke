import { useEffect, useRef, useState } from "react";
import { hidKeyName, hidUsage } from "@/services/hardware/hidKeys";
import { MACRO_MOUSE, type MacroStep } from "@/services/hardware/atk";

const stepName = (s: MacroStep) => {
  const dir = s.kind.endsWith("down") ? "↓" : "↑";
  if (s.kind.startsWith("key")) return `${hidKeyName(s.code)} ${dir}`;
  if (s.kind.startsWith("mouse"))
    return `${MACRO_MOUSE.find((m) => m.code === s.code)?.label ?? "Mouse"} button ${dir}`;
  return s.kind === "wheel-up" ? "Wheel up" : "Wheel down";
};

/**
 * Builds a macro: keys are recorded with their timing while the record box
 * has focus (only the key codes are kept, in this macro); mouse buttons and
 * the wheel are added by hand; every delay can be edited.
 */
export function MacroEditor({
  steps,
  onChange,
  max,
  disabled,
}: {
  steps: MacroStep[];
  onChange: (steps: MacroStep[]) => void;
  /** Most actions the mouse stores (a wheel step counts as two). */
  max: number;
  disabled?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const last = useRef(0);
  const held = useRef(new Set<number>());
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (recording) box.current?.focus();
  }, [recording]);
  const actions = steps.reduce(
    (n, s) => n + (s.kind.startsWith("wheel") ? 2 : 1),
    0,
  );
  const push = (step: Omit<MacroStep, "delay">) => {
    if (actions >= max) return;
    const now = performance.now();
    const list = [...steps];
    // The gap since the previous step becomes that step's delay.
    if (list.length && last.current)
      list[list.length - 1] = {
        ...list[list.length - 1],
        delay: Math.min(65535, Math.round(now - last.current)),
      };
    last.current = now;
    onChange([...list, { ...step, delay: 20 }]);
  };
  const key = (e: React.KeyboardEvent, down: boolean) => {
    if (!recording) return;
    e.preventDefault();
    if (e.repeat) return;
    const code = hidUsage(e.code);
    if (code === null) return;
    if (down) held.current.add(code);
    else if (!held.current.delete(code)) return;
    push({ kind: down ? "key-down" : "key-up", code });
  };
  const toggle = () => {
    setRecording((r) => !r);
    last.current = 0;
    held.current.clear();
  };
  const setDelay = (i: number, value: string) =>
    onChange(
      steps.map((x, j) =>
        j === i
          ? {
              ...x,
              delay: Math.max(
                0,
                Math.min(65535, Math.round(Number(value) || 0)),
              ),
            }
          : x,
      ),
    );
  return (
    <div className="macro-editor">
      <div className="macro-tools">
        <button
          type="button"
          className="console-read"
          aria-pressed={recording}
          disabled={disabled}
          onClick={toggle}
        >
          {recording ? "Stop recording" : "Record keys"}
        </button>
        <span
          className="macro-capture"
          tabIndex={recording ? 0 : -1}
          role="textbox"
          aria-label="Macro key capture"
          data-on={recording ? "" : undefined}
          onKeyDown={(e) => key(e, true)}
          onKeyUp={(e) => key(e, false)}
          ref={box}
        >
          {recording ? "Press keys here…" : "Keys are recorded only here"}
        </span>
      </div>
      <div className="macro-tools">
        {MACRO_MOUSE.map((m) => (
          <button
            key={m.code}
            type="button"
            className="console-read"
            disabled={disabled || actions + 2 > max}
            onClick={() =>
              onChange([
                ...steps,
                { kind: "mouse-down", code: m.code, delay: 50 },
                { kind: "mouse-up", code: m.code, delay: 50 },
              ])
            }
          >
            + {m.label} click
          </button>
        ))}
        {(["wheel-up", "wheel-down"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            className="console-read"
            disabled={disabled || actions + 2 > max}
            onClick={() => onChange([...steps, { kind, code: 0, delay: 50 }])}
          >
            + {kind === "wheel-up" ? "Wheel up" : "Wheel down"}
          </button>
        ))}
      </div>
      {steps.length > 0 ? (
        <ol className="macro-steps" aria-label="Macro steps">
          {steps.map((s, i) => (
            <li key={i}>
              <span>{stepName(s)}</span>
              <label>
                then wait
                <input
                  type="number"
                  min={0}
                  max={65535}
                  value={s.delay}
                  disabled={disabled}
                  aria-label={`Delay after step ${i + 1}`}
                  onChange={(e) => setDelay(i, e.target.value)}
                />
                ms
              </label>
              <button
                type="button"
                className="macro-remove"
                disabled={disabled}
                aria-label={`Remove step ${i + 1}`}
                onClick={() => onChange(steps.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="module-caption">No steps yet.</p>
      )}
      <p className="module-caption">
        {actions} of {max} actions.{" "}
        {steps.length > 0 && (
          <button
            type="button"
            className="macro-clear"
            disabled={disabled}
            onClick={() => onChange([])}
          >
            Clear all
          </button>
        )}
      </p>
    </div>
  );
}
