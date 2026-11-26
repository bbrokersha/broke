import { useEffect, useRef, useState, type Ref } from "react";
import { useReducedMotion } from "motion/react";
import type { DeviceKind } from "./DeviceSculpture";
import { ScrambleText } from "./ScrambleText";
export const choices: {
  kind: DeviceKind;
  label: string;
  number: string;
  caption: string;
}[] = [
  {
    kind: "headphones",
    label: "Headphones",
    number: "01",
    caption: "Find your sound.",
  },
  { kind: "mouse", label: "Mouse", number: "02", caption: "Make your move." },
  {
    kind: "keyboard",
    label: "Keyboard",
    number: "03",
    caption: "Every key, your way.",
  },
];
export function DeviceChoice({
  kind,
  label,
  number,
  caption,
  onSelect,
  onPreview,
  current = false,
  buttonRef,
}: {
  kind: DeviceKind;
  label: string;
  number: string;
  caption: string;
  index: number;
  onSelect: () => void;
  onPreview?: () => void;
  current?: boolean;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const [active, setActive] = useState(false);
  const [near, setNear] = useState(false);
  const nearRef = useRef(false);
  const [pulse, setPulse] = useState(0);
  const card = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  // Re-decode the name whenever this device takes the home stage.
  useEffect(() => {
    if (current) setPulse((n) => n + 1);
  }, [current]);
  useEffect(() => {
    const node = card.current;
    if (!node) return;
    // The 3D viewer reports cursor proximity; replay the title on each approach.
    const enter = (event: Event) => {
      const isNear = !!(event as CustomEvent<{ near: boolean }>).detail?.near;
      if (isNear === nearRef.current) return;
      nearRef.current = isNear;
      setNear(isNear);
      if (isNear) setPulse((n) => n + 1);
    };
    node.addEventListener("device-presence", enter);
    if (reduce) return () => node.removeEventListener("device-presence", enter);
    // The model overlay sits above the card, so follow the pointer on window.
    let frame = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      if (!last) return;
      const r = node.getBoundingClientRect();
      node.style.setProperty(
        "--mx",
        `${(((last.clientX - r.left) / r.width) * 100).toFixed(1)}%`,
      );
      node.style.setProperty(
        "--my",
        `${(((last.clientY - r.top) / r.height) * 100).toFixed(1)}%`,
      );
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      last = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", move);
    return () => {
      node.removeEventListener("device-presence", enter);
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, [reduce]);
  return (
    <article
      ref={card}
      className={`device-choice choice-${kind} ${active || near ? "is-active" : ""} ${current ? "is-current" : ""}`}
      onPointerEnter={() => {
        setActive(true);
        onPreview?.();
      }}
      onPointerLeave={() => setActive(false)}
      onFocus={() => {
        setActive(true);
        onPreview?.();
        setPulse((n) => n + 1);
      }}
      onBlur={() => setActive(false)}
    >
      <span className="choice-light" aria-hidden="true" />
      <span className="choice-number">
        {number}
        <span className="choice-index" aria-hidden="true">
          / 03
        </span>
      </span>
      <div className="model-stage" data-model-slot={kind}>
        <span className="choice-frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="choice-orbit" aria-hidden="true" />
      </div>
      <div className="choice-caption">
        <div>
          <h2>
            <ScrambleText text={label} trigger={pulse} />
          </h2>
          <p>{caption}</p>
        </div>
        <button
          ref={buttonRef}
          className="choice-arrow"
          aria-label={`Choose ${kind}`}
          onClick={onSelect}
        >
          {" "}
          <svg
            viewBox="0 0 32 32"
            width="32"
            height="32"
            fill="none"
            aria-hidden="true"
            className="nav-vector"
          >
            <path className="vector-shaft" d="M7 25 24 8" />
            <path className="vector-head" d="M14 8h10v10" />
            <path className="vector-guide" d="M6 13v13h13" />
          </svg>
        </button>
      </div>
    </article>
  );
}
