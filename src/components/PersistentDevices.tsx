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
import { softwareWebGl } from "./lab/softwareWebGl";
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
// How far the home stage's canvas reaches below the stage, as a share of it
// (sideways it spans the page, upwards it reaches the top of the page).
const BLEED_BELOW = 0.75;
export function PersistentDevices({
  selected,
  current,
  onHold,
}: {
  selected: DeviceKind | null;
  current: DeviceKind;
  /** The pointer rests on the device on stage (the showreel waits). */
  onHold?: (held: boolean) => void;
}) {
  // Desktop home is one stage: the current device stands in the middle,
  // assembles itself, opens into its parts (DeviceViewer `featured`) and
  // hands over to the next; the others wait out of sight.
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
        const dormant = hero && !selected && !stage && kind !== current;
        const featured =
          hero && !selected && !stage && kind === current && !softwareWebGl;
        // Which way it moves: the one that just left exits to the left, the
        // next one waits on the right.
        const turn =
          kind === current
            ? "on"
            : kinds.indexOf(kind) ===
                (kinds.indexOf(current) + kinds.length - 1) % kinds.length
              ? "past"
              : "next";
        const { fixed, ...box } = rect;
        const number = choices.find((c) => c.kind === kind)?.number;
        // Desktop home: the canvas spans the page's width, reaches up to the
        // top of the page and well below the stage, so a device that swings
        // in close passes under the header and the text instead of being cut
        // by an edge. `frame` is where the stage sits inside it.
        const bleed = hero && !selected && !stage && !softwareWebGl;
        const pageWidth = document.documentElement.clientWidth;
        const left = bleed ? Math.max(0, Math.round(box.left)) : 0,
          right = bleed
            ? Math.max(0, Math.round(pageWidth - box.left - box.width))
            : 0,
          above = bleed ? Math.max(0, Math.round(box.top)) : 0,
          below = bleed ? Math.round(box.height * BLEED_BELOW) : 0;
        // The stage inside the canvas (the whole canvas without bleed).
        const frame =
          hero && !selected && !stage
            ? { x: left, y: above, w: box.width, h: box.height }
            : null;
        // A split stage covers the viewport; the zoom happens inside WebGL.
        const target = stage
          ? { left: 0, top: 0, width: viewport.width, height: viewport.height }
          : {
              left: box.left - left,
              top: box.top - above,
              width: box.width + left + right,
              height: box.height + above + below,
            };
        return (
          <motion.div
            key={kind}
            className={`persistent-device ${active ? "is-configuring" : ""} ${
              dormant ? "is-dormant" : ""
            } ${stage ? "is-split" : ""} ${stage?.open ? "is-open" : ""}`}
            data-persistent-device={kind}
            data-turn={turn}
            aria-hidden={hidden || dormant}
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
              pointerEvents:
                hidden || dormant || stage || frame ? "none" : "auto",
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
              // The model is a showpiece, not a way in: a device page opens
              // when a connected device is recognised (Add device), never
              // from a click on the model. Resting the pointer holds it.
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch" && !active && !dormant)
                  onHold?.(true);
              }}
              onPointerLeave={() => onHold?.(false)}
              data-bleed={frame ? "" : undefined}
            >
              {frame && !dormant && (
                // Only the stage itself takes the pointer; the margin around
                // it leaves the text and buttons underneath clickable.
                <span
                  className="persistent-frame"
                  style={{
                    left: frame.x,
                    top: frame.y,
                    width: frame.w,
                    height: frame.h,
                  }}
                />
              )}
              <ViewerBoundary kind={kind}>
                <Suspense
                  fallback={<p className="viewer-message">Loading geometry…</p>}
                >
                  <Viewer
                    kind={kind}
                    stage={stage}
                    dormant={dormant}
                    featured={featured}
                    frame={frame}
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
