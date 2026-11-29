import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import type { DeviceKind } from "./DeviceSculpture";
import { ScrambleText } from "./ScrambleText";
import { DeviceSpecs } from "./DeviceSpecs";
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
  onPreview,
  current = false,
}: {
  kind: DeviceKind;
  label: string;
  number: string;
  caption: string;
  index: number;
  onPreview?: () => void;
  current?: boolean;
}) {
  const [active, setActive] = useState(false);
  const [near, setNear] = useState(false);
  const nearRef = useRef(false);
  const [pulse, setPulse] = useState(0);
  const card = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  // Wide screens show one shared readout on the stage; only narrow cards
  // carry their own (and only then run its animations).
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 900px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => setNarrow(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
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
      </div>
      {narrow && <DeviceSpecs kind={kind} className="choice-specs" />}
    </article>
  );
}
