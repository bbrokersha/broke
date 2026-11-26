import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

// ASCII only, so every frame stays inside the bundled IBM Plex Mono glyphs.
const NOISE = "#%&*+=/<>_-01";
const FRAME_MS = 28;

/**
 * Resolves text left to right through monospaced noise each time `trigger`
 * fires. Width never changes (one glyph per character), and assistive
 * technology always reads the real text.
 */
export function ScrambleText({
  text,
  trigger,
}: {
  text: string;
  trigger: number;
}) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(text);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!trigger || reduce) return;
    const chars = Array.from(text);
    let frame = 0;
    const total = chars.length * 2 + 4;
    const step = () => {
      frame += 1;
      const settled = Math.max(0, frame - 4) / 2;
      setShown(
        chars
          .map((char, i) =>
            char === " " || i < settled
              ? char
              : NOISE[(i * 7 + frame * 3) % NOISE.length],
          )
          .join(""),
      );
      if (frame < total) timer.current = window.setTimeout(step, FRAME_MS);
      else setShown(text);
    };
    step();
    return () => {
      window.clearTimeout(timer.current);
      setShown(text);
    };
  }, [trigger, text, reduce]);
  return (
    <span className="scramble-text">
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}
