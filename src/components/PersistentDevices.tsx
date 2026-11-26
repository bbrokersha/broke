import { ViewerBoundary } from "./ViewerBoundary";
import { lazy, Suspense, useLayoutEffect, useState, useEffect } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { DeviceKind } from "./DeviceSculpture";
const Viewer = lazy(() => import("./lab/DeviceViewer"));
const kinds: DeviceKind[] = ["headphones", "mouse", "keyboard"];
type Rect = { left: number; top: number; width: number; height: number };
export function PersistentDevices({
  selected,
  onSelect,
}: {
  selected: DeviceKind | null;
  onSelect: (kind: DeviceKind) => void;
}) {
  const [rects, setRects] = useState<Partial<Record<DeviceKind, Rect>>>({});
  const reduce = useReducedMotion();
  const [animateLayout, setAnimateLayout] = useState(true);
  useLayoutEffect(() => {
    setAnimateLayout(true);
    const measure = () => {
      const next: Partial<Record<DeviceKind, Rect>> = {};
      for (const kind of kinds) {
        const node = document.querySelector<HTMLElement>(
          selected === kind
            ? ".configuration-model-slot"
            : `[data-model-slot="${kind}"]`,
        );
        if (node) {
          const r = node.getBoundingClientRect();
          if (r.width && r.height)
            next[kind] = {
              left: r.left + window.scrollX,
              top: r.top + window.scrollY,
              width: r.width,
              height: r.height,
            };
        }
      }
      setRects((old) => ({ ...old, ...next }));
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    document
      .querySelectorAll(".main-stage,.configuration-model-slot,.model-stage")
      .forEach((n) => observer?.observe(n));
    const resize = () => {
      setAnimateLayout(false);
      measure();
    };
    window.addEventListener("resize", resize);
    document.fonts?.ready.then(measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [selected]);
  return (
    <>
      {kinds.map((kind) => {
        const rect = rects[kind];
        if (!rect) return null;
        const active = selected === kind,
          hidden = !!selected && !active;
        return (
          <motion.div
            key={kind}
            className={`persistent-device ${active ? "is-configuring" : ""}`}
            data-persistent-device={kind}
            aria-hidden={hidden}
            initial={false}
            animate={{ ...rect, opacity: hidden ? 0 : 1 }}
            transition={{
              duration: reduce || !animateLayout ? 0 : 0.78,
              ease: [0.22, 1, 0.36, 1],
              opacity: { duration: reduce ? 0 : 0.18 },
            }}
            style={{ pointerEvents: hidden ? "none" : "auto" }}
          >
            <div
              className="persistent-hit"
              role={active ? undefined : "button"}
              tabIndex={active || hidden ? -1 : 0}
              aria-label={active ? undefined : `Open ${kind} controls`}
              onClick={() => {
                if (!active) onSelect(kind);
              }}
              onKeyDown={(e) => {
                if (!active && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelect(kind);
                }
              }}
            >
              <ViewerBoundary kind={kind}>
                <Suspense
                  fallback={<p className="viewer-message">Loading geometry…</p>}
                >
                  <Viewer
                    kind={kind}
                    inspection={active}
                    automaticReveal
                    persistent
                  />
                </Suspense>
              </ViewerBoundary>
            </div>
            {active && (
              <span className="model-gesture-note">
                Drag to rotate · Arrow keys to rotate
              </span>
            )}
          </motion.div>
        );
      })}
    </>
  );
}
