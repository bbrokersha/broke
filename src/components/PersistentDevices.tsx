import { ViewerBoundary } from "./ViewerBoundary";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import type { DeviceKind } from "./DeviceSculpture";
import type { SplitStage, ViewRect } from "./lab/DeviceViewer";
import { choices } from "./DeviceChoice";
const Viewer = lazy(() => import("./lab/DeviceViewer"));
const kinds: DeviceKind[] = ["headphones", "mouse", "keyboard"];
type Rect = {
  left: number;
  top: number;
  width: number;
  height: number;
  // Desktop configuration: the slot is the fixed left half of the viewport.
  fixed?: boolean;
};
const toView = (r: Rect): ViewRect => ({
  x: r.left - (r.fixed ? 0 : window.scrollX),
  y: r.top - (r.fixed ? 0 : window.scrollY),
  w: r.width,
  h: r.height,
});
/** Small centred frame used when a split view is opened by direct link. */
const centred = (panel: ViewRect): ViewRect => ({
  x: panel.x + panel.w * 0.3,
  y: panel.y + panel.h * 0.36,
  w: panel.w * 0.4,
  h: panel.h * 0.28,
});
const HERO_QUERY = "(min-width: 901px)";
export function PersistentDevices({
  selected,
  current,
  onSelect,
}: {
  selected: DeviceKind | null;
  current: DeviceKind;
  onSelect: (kind: DeviceKind) => void;
}) {
  // Desktop home is one scene with all three devices; the current one takes
  // its turn to open into its parts (DeviceViewer `featured`).
  const [hero, setHero] = useState(() => window.matchMedia(HERO_QUERY).matches);
  // The technical panel names the part it is working on; the opened model's
  // callouts emphasise it (see callouts.ts).
  useEffect(() => {
    const focus = (event: Event) => {
      const node = (event as CustomEvent<string | null>).detail ?? "";
      document
        .querySelectorAll<HTMLElement>(".split-callouts")
        .forEach((host) => {
          if (node) host.dataset.focus = node;
          else delete host.dataset.focus;
        });
    };
    window.addEventListener("broke-focus", focus);
    return () => window.removeEventListener("broke-focus", focus);
  }, []);
  // A soft light follows the cursor across the page background (see
  // `html:has(.chooser)` in globals.css). Eased; skipped for touch/reduced motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    let tx = window.innerWidth / 2,
      ty = window.innerHeight * 0.46,
      x = tx,
      y = ty,
      frame = 0;
    const tick = () => {
      x += (tx - x) * 0.08;
      y += (ty - y) * 0.08;
      root.style.setProperty("--sx", `${x.toFixed(1)}px`);
      root.style.setProperty("--sy", `${y.toFixed(1)}px`);
      frame =
        Math.abs(tx - x) + Math.abs(ty - y) > 0.5
          ? requestAnimationFrame(tick)
          : 0;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      tx = e.clientX;
      ty = e.clientY;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
      root.style.removeProperty("--sx");
      root.style.removeProperty("--sy");
    };
  }, []);
  useEffect(() => {
    const query = window.matchMedia(HERO_QUERY);
    const update = () => setHero(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [rects, setRects] = useState<Partial<Record<DeviceKind, Rect>>>({});
  const [stages, setStages] = useState<Partial<Record<DeviceKind, SplitStage>>>(
    {},
  );
  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const reduce = useReducedMotion();
  const [animateLayout, setAnimateLayout] = useState(true);
  const lastCard = useRef<Partial<Record<DeviceKind, ViewRect>>>({});
  const lastPanel = useRef<ViewRect | null>(null);
  // Set when a split stage hands back to its card: that move must be instant.
  const instant = useRef<Partial<Record<DeviceKind, boolean>>>({});
  useEffect(() => {
    instant.current = {};
  });
  useLayoutEffect(() => {
    setAnimateLayout(true);
    // Capture where the chosen card was before the chooser disappears.
    if (selected) {
      const known = rects[selected];
      const before = Number(document.documentElement.dataset.fromScroll ?? 0);
      if (known && !known.fixed)
        lastCard.current[selected] = {
          x: known.left - window.scrollX,
          y: known.top - before,
          w: known.width,
          h: known.height,
        };
    }
    const measure = () => {
      const next: Partial<Record<DeviceKind, Rect>> = {};
      for (const kind of kinds) {
        const node = document.querySelector<HTMLElement>(
          selected === kind
            ? ".configuration-model-slot"
            : `[data-model-slot="${kind}"]`,
        );
        if (!node) continue;
        const r = node.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const fixed = getComputedStyle(node).position === "fixed";
        next[kind] = {
          left: r.left + (fixed ? 0 : window.scrollX),
          top: r.top + (fixed ? 0 : window.scrollY),
          width: r.width,
          height: r.height,
          fixed,
        };
        if (fixed) lastPanel.current = toView(next[kind]!);
        else lastCard.current[kind] = toView(next[kind]!);
      }
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setRects((old) => ({ ...old, ...next }));
      setStages((old) => {
        const out = { ...old };
        const panel = lastPanel.current;
        for (const kind of kinds) {
          const stage = old[kind];
          if (selected === kind) {
            if (next[kind]?.fixed && panel)
              out[kind] = {
                card: stage?.card ?? lastCard.current[kind] ?? centred(panel),
                panel,
                open: true,
              };
            else if (next[kind]) out[kind] = undefined; // narrow layout
          } else if (stage) {
            // Only a live 3D model animates the close and reports it; a
            // fallback illustration (no WebGL) hands back to its card now.
            const live = document.querySelector(
              `[data-persistent-device="${kind}"] .device-viewer[data-ready="true"]`,
            );
            if (!live) {
              out[kind] = undefined;
              continue;
            }
            out[kind] = {
              card: lastCard.current[kind] ?? stage.card,
              panel: stage.panel,
              open: false,
            };
          }
        }
        return out;
      });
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
        const stage = stages[kind] ?? null;
        const active = selected === kind,
          hidden = !!selected && !active && !stage;
        const dormant = false;
        const featured = hero && !selected && !stage && kind === current;
        const { fixed, ...box } = rect;
        const number = choices.find((c) => c.kind === kind)?.number;
        // A split stage covers the viewport; the zoom happens inside WebGL.
        const target = stage
          ? { left: 0, top: 0, width: viewport.width, height: viewport.height }
          : box;
        return (
          <motion.div
            key={kind}
            className={`persistent-device ${active ? "is-configuring" : ""} ${
              dormant ? "is-dormant" : ""
            } ${stage ? "is-split" : ""} ${stage?.open ? "is-open" : ""}`}
            data-persistent-device={kind}
            aria-hidden={hidden}
            initial={false}
            animate={{ ...target, opacity: hidden || dormant ? 0 : 1 }}
            transition={{
              duration:
                reduce || !animateLayout || stage || instant.current[kind]
                  ? 0
                  : 0.78,
              ease: [0.22, 1, 0.36, 1],
              opacity: { duration: reduce ? 0 : hero ? 0.45 : 0.18 },
            }}
            style={{
              pointerEvents: hidden || dormant || stage ? "none" : "auto",
              position: stage ? "fixed" : undefined,
            }}
          >
            {stage && (
              <div className="split-backdrop" aria-hidden="true">
                <span className="split-grid" />
                <span className="split-word">{kind}</span>
              </div>
            )}
            <div
              className="persistent-hit"
              role={active ? undefined : "button"}
              tabIndex={active || hidden || dormant || stage ? -1 : 0}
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
                    stage={stage}
                    dormant={dormant}
                    featured={featured}
                    onClosed={() => {
                      instant.current[kind] = true;
                      setStages((old) => ({ ...old, [kind]: undefined }));
                    }}
                    inspection={active}
                    automaticReveal
                    persistent
                  />
                </Suspense>
              </ViewerBoundary>
            </div>
            {stage && (
              <div className="split-readout" aria-hidden="true">
                <span className="split-corner" />
                <span className="split-corner" />
                <span className="split-corner" />
                <span className="split-corner" />
                <span className="split-scan" />
                <div className="split-callouts" />
                <p>
                  <span>B-{number}</span>
                  <span className="split-rule" />
                  <span>
                    <b data-part-count>00</b> parts
                  </span>
                  <span className="split-rule" />
                  <span>auto-rotate</span>
                </p>
              </div>
            )}
          </motion.div>
        );
      })}
    </>
  );
}
