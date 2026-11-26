import { useState, type Ref } from "react";
import type { DeviceKind } from "./DeviceSculpture";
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
  buttonRef,
}: {
  kind: DeviceKind;
  label: string;
  number: string;
  caption: string;
  index: number;
  onSelect: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const [active, setActive] = useState(false);
  return (
    <article
      className={`device-choice choice-${kind} ${active ? "is-active" : ""}`}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <span className="choice-number">{number}</span>
      <div className="model-stage" data-model-slot={kind} />
      <div className="choice-caption">
        <div>
          <h2>{label}</h2>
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
