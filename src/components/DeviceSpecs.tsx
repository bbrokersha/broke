import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { DeviceKind } from "./DeviceSculpture";

type Spec = { label: string; values: string[]; note: string };

/**
 * What BROKE can do with each device, written only from what the controls
 * actually support. The cycling values are examples of each setting.
 */
export const specs: Record<DeviceKind, Spec[]> = {
  headphones: [
    {
      label: "Battery",
      values: ["37%", "64%", "100%"],
      note: "read from the base station",
    },
    {
      label: "Equalizer",
      values: ["Flat", "Bass", "Voice", "Bright"],
      note: "ten bands, read back from the headset",
    },
    {
      label: "Mic",
      values: ["15 / 15", "Sidetone 3", "Limiter on"],
      note: "volume, sidetone, limiter · Arctis Nova 5",
    },
  ],
  mouse: [
    {
      label: "Sensitivity",
      values: ["400", "800", "1600", "3200"],
      note: "DPI, X and Y apart",
    },
    {
      label: "Polling",
      values: ["1000", "2000", "4000", "8000"],
      note: "Hz, read back after every change",
    },
    {
      label: "Buttons",
      values: ["Back", "Forward", "Middle", "Scroll"],
      note: "side and wheel buttons",
    },
  ],
  keyboard: [
    {
      label: "Keys",
      values: ["A → B", "Caps → Esc", "F1 → Mute"],
      note: "any key, any layer",
    },
    {
      label: "Layers",
      values: ["Mac", "Mac · Fn", "Win", "Win · Fn"],
      note: "on VIA keyboards",
    },
    {
      label: "Saved",
      values: ["On board"],
      note: "written to the keyboard itself",
    },
  ],
};

/** One value that rolls to the next example every so often. */
function Ticker({ values, delay }: { values: string[]; delay: number }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reduce || values.length < 2) return;
    let timer = 0;
    const start = window.setTimeout(
      () => {
        setIndex((i) => (i + 1) % values.length);
        timer = window.setInterval(
          () => setIndex((i) => (i + 1) % values.length),
          1600,
        );
      },
      900 + delay * 1000,
    );
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [reduce, values, delay]);
  return (
    <span className="spec-value">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={values[index]}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          {values[index]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** The capability readout of one device; rows draw in one after another. */
export function DeviceSpecs({
  kind,
  className = "",
}: {
  kind: DeviceKind;
  className?: string;
}) {
  return (
    <ul className={`device-specs ${className}`} aria-label={`${kind} settings`}>
      {specs[kind].map((spec, i) => (
        <motion.li
          key={spec.label}
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{
            delay: 0.15 + i * 0.12,
            duration: 0.55,
            ease: [0.22, 1, 0.36, 1],
          }}
          style={{ ["--i" as string]: i }}
        >
          <span className="spec-label">{spec.label}</span>
          <Ticker values={spec.values} delay={i * 0.25} />
          <span className="spec-note">{spec.note}</span>
          <span className="spec-rule" aria-hidden="true" />
        </motion.li>
      ))}
    </ul>
  );
}
