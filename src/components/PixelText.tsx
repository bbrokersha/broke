import { Fragment, useEffect, useRef } from "react";
import {
  motion,
  useMotionValue,
  useSpring,
  useReducedMotion,
} from "motion/react";
export const physics = {
  soft: { stiffness: 85, damping: 17 },
  precise: { stiffness: 320, damping: 30 },
  rigid: { stiffness: 210, damping: 28 },
};
function Glyph({ char, index }: { char: string; index: number }) {
  const ref = useRef<HTMLSpanElement>(null),
    reduce = useReducedMotion();
  const target = useMotionValue(0),
    y = useSpring(target, physics.soft);
  useEffect(() => {
    if (reduce) return;
    let center = 0;
    const measure = () => {
      const r = ref.current?.getBoundingClientRect();
      if (r) center = r.left + r.width / 2;
    };
    measure();
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || document.hidden) return;
      const r = ref.current?.parentElement?.getBoundingClientRect();
      if (!r) return;
      const near =
        Math.max(0, 1 - Math.abs(e.clientX - center) / 110) *
        Math.max(0, 1 - Math.abs(e.clientY - (r.top + r.height / 2)) / 130);
      target.set(-near * 9);
    };
    const reset = () => target.set(0);
    window.addEventListener("pointermove", move);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure);
    document.addEventListener("visibilitychange", reset);
    document.documentElement.addEventListener("pointerleave", reset);
    document.fonts?.ready.then(measure);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
      document.removeEventListener("visibilitychange", reset);
      document.documentElement.removeEventListener("pointerleave", reset);
    };
  }, [reduce, target]);
  return (
    <motion.span
      ref={ref}
      aria-hidden="true"
      style={{ y, display: "inline-block", whiteSpace: "pre" }}
      className="pixel-glyph"
    >
      <span style={{ animationDelay: `${index * 18}ms` }}>{char}</span>
    </motion.span>
  );
}
export function PixelText({ text }: { text: string }) {
  // Words stay unbreakable; lines wrap only at the spaces between them.
  let index = 0;
  const words = text.split(" ");
  return (
    <span className="pixel-text" aria-label={text}>
      {words.map((word, w) => (
        <Fragment key={`${w}-${word}`}>
          {w > 0 && (index++, " ")}
          <span className="pixel-word">
            {Array.from(word).map((char) => {
              const i = index++;
              return <Glyph key={`${i}-${char}`} char={char} index={i} />;
            })}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
