import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { keyboardLayout, keyFromCode, layoutWidth } from "./keyboardLayout";

/** Press or release a key on the opened 3D keyboard (see DeviceViewer). */
export function pressModelKey(node: string, down: boolean) {
  window.dispatchEvent(
    new CustomEvent("broke-key", { detail: { node, down } }),
  );
}

/**
 * Page-only key tester: while the field has focus, every key is shown on
 * the plan and pushed down on the 3D model. Nothing is stored or sent; the
 * keyboard itself is not changed. Esc twice in a row leaves the field.
 */
export function KeyTester() {
  const field = useRef<HTMLDivElement>(null);
  const lastEscape = useRef(0);
  const [active, setActive] = useState(false);
  const [down, setDown] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<string>("");
  const releaseAll = () =>
    setDown((old) => {
      old.forEach((id) => pressModelKey(id, false));
      return new Set();
    });
  useEffect(() => () => releaseAll(), []);
  const onKeyDown = (event: KeyboardEvent) => {
    // The field owns every key while focused: no page shortcuts fire.
    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape") {
      const now = performance.now();
      if (now - lastEscape.current < 600) {
        field.current?.blur();
        return;
      }
      lastEscape.current = now;
    }
    const id = keyFromCode(event.code);
    setLast(
      id ? `${event.code}` : `${event.code || event.key} — not on this layout`,
    );
    if (!id || event.repeat) return;
    pressModelKey(id, true);
    setDown((old) => new Set(old).add(id));
    setSeen((old) => new Set(old).add(id));
  };
  const onKeyUp = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const id = keyFromCode(event.code);
    if (!id) return;
    pressModelKey(id, false);
    setDown((old) => {
      const next = new Set(old);
      next.delete(id);
      return next;
    });
  };
  const total = keyboardLayout.length - 1; // Fn is never visible to a page
  return (
    <section className="key-tester" aria-label="Key tester">
      <header className="tester-head">
        <div>
          <p className="console-kicker">Page test · nothing is saved</p>
          <h3>Key tester</h3>
        </div>
        <p className="tester-count" aria-live="polite">
          <b>{seen.size}</b> / {total} keys
        </p>
      </header>
      <div
        ref={field}
        className="tester-field"
        tabIndex={0}
        role="application"
        aria-label="Key tester field. Press keys to test them; press Escape twice to leave."
        data-active={active ? "" : undefined}
        onFocus={() => setActive(true)}
        onBlur={() => {
          setActive(false);
          releaseAll();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        <div
          className="tester-plan"
          aria-hidden="true"
          style={{ ["--cols" as string]: layoutWidth }}
        >
          {keyboardLayout.map((key) => (
            <span
              key={key.id}
              className="tester-key"
              data-down={down.has(key.id) ? "" : undefined}
              data-seen={seen.has(key.id) ? "" : undefined}
              data-fn={key.id === "FN" ? "" : undefined}
              style={{
                left: `${(key.x / layoutWidth) * 100}%`,
                top: `${(key.y / 6) * 100}%`,
                width: `${(key.w / layoutWidth) * 100}%`,
              }}
            >
              {key.label}
            </span>
          ))}
        </div>
        <p className="tester-hint">
          {active
            ? "Press any key. Esc twice to finish."
            : "Click here, then press keys on your keyboard."}
        </p>
      </div>
      <div className="tester-foot">
        <span className="tester-last" aria-live="polite">
          {last || "No key yet"}
        </span>
        <button
          type="button"
          className="module-read"
          disabled={!seen.size}
          onClick={() => {
            releaseAll();
            setSeen(new Set());
            setLast("");
          }}
        >
          Reset
        </button>
      </div>
      <p className="module-caption">
        Fn is handled inside the keyboard and never reaches the browser; test it
        with the shortcuts below.
      </p>
    </section>
  );
}
