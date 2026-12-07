import modelAssets from "@/generated/modelAssets.json";
import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import {
  Box3,
  DirectionalLight,
  Group,
  Mesh,
  Object3D,
  Vector3,
  PerspectiveCamera,
} from "three";
import { useReducedMotion } from "motion/react";
import type { DeviceKind } from "../DeviceSculpture";
import { ViewerFallback } from "../ViewerFallback";
import { prepareModel, cameraDistance, previewDistance } from "./model";
import { anchorsFor, updateCallouts } from "./callouts";
import { applyShow, buildShow, SHOW_SECONDS, type Show } from "./stageShow";
import { softwareWebGl } from "./softwareWebGl";

export type ViewRect = { x: number; y: number; w: number; h: number };
/**
 * Desktop split stage. The canvas covers the whole viewport and never resizes
 * while it runs; the zoom from the card to the left half happens inside WebGL
 * (camera + view offset) and through a clip window on the container.
 */
export type SplitStage = { card: ViewRect; panel: ViewRect; open: boolean };

// Split framing per device: camera distance factor (smaller = closer),
// horizontal view offset (share of panel width; the model shifts left and is
// cropped by the screen edge) and how far the parts open.
// `yaw`/`lift` swing the camera around the device while it zooms in.
const SPLIT = {
  headphones: { zoom: 0.66, shift: 0.2, open: 1.05, yaw: -0.55, lift: 0.1 },
  mouse: { zoom: 0.62, shift: 0.16, open: 1.15, yaw: 0.7, lift: 0.18 },
  keyboard: { zoom: 0.8, shift: 0.2, open: 1.0, yaw: -0.45, lift: 0.22 },
} as const;
const OPEN_SECONDS = 1.6;
const CLOSE_SECONDS = 1.0;
// How far parts open in the single-column (narrow) configuration view.
const MOBILE_OPEN = { headphones: 0.6, mouse: 0.8, keyboard: 0.55 } as const;
// Camera distance on the desktop home stage relative to a snug fit: under 1
// shows the device larger than the stage frame (it may pass under the text).
export const HOME_ZOOM = {
  headphones: 0.78,
  mouse: 0.66,
  keyboard: 0.86,
} as const;
const SWAY = 0.32; // rad, idle sway of the models on the device cards
const SPIN_SPEED = 0.2; // rad/s, slow turntable while inspected

export type ViewerProps = {
  kind: DeviceKind;
  automaticReveal?: boolean;
  persistent?: boolean;
  inspection?: boolean;
  stage?: SplitStage | null;
  /** Hidden behind another device on the desktop home stage. */
  dormant?: boolean;
  /** The home stage's turn: cable, light, X-ray, fly-by (see stageShow.ts). */
  featured?: boolean;
  /**
   * Desktop home: the canvas is larger than the stage so a device swinging
   * close passes under the text instead of being cut at the canvas edge.
   * `frame` is the stage inside the canvas (canvas pixels); the device is
   * framed for it, and only it reacts to the pointer.
   */
  frame?: ViewRect | null;
  onClosed?: () => void;
  onParts?: (parts: { id: string; label: string }[]) => void;
  onReady?: () => void;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutBack = (t: number) => {
  const c = 1.15;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const Y_AXIS = new Vector3(0, 1, 0);

class Boundary extends Component<
  { kind: DeviceKind; children: ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <ViewerFallback
        kind={this.props.kind}
        message="3D model unavailable. Reload to retry. Device navigation remains available."
      />
    ) : (
      this.props.children
    );
  }
}

function Model(props: ViewerProps) {
  const {
    kind,
    inspection = false,
    onParts,
    onReady,
    automaticReveal = false,
    stage = null,
    onClosed,
    dormant = false,
    featured = false,
    frame = null,
  } = props;
  const fx = frame?.x ?? 0,
    fy = frame?.y ?? 0,
    fw = frame?.w ?? 0,
    fh = frame?.h ?? 0;
  const frameRef = useRef(frame);
  frameRef.current = frame;
  // Asset paths are site-root based; prefix the base so the site also works
  // from a subfolder (GitHub Pages: /<repository>/).
  const gltf = useGLTF(import.meta.env.BASE_URL + modelAssets[kind].slice(1));
  const data = useMemo(
    () => prepareModel(gltf.scene, kind),
    [gltf.scene, kind],
  );
  const { camera, invalidate, size, gl, scene } = useThree();
  const presentation = useRef<Group>(null),
    centered = useRef<Group>(null);
  const targetRotation = useRef([0, 0]),
    frameTarget = useRef<Vector3 | null>(null);
  const framed = useRef(false);
  const openingTime = useRef(2);
  const glint = useRef<DirectionalLight>(null),
    glintTime = useRef(1);
  const dormantRef = useRef(dormant);
  dormantRef.current = dormant;
  // Seconds since this device's turn on the home stage began (stageShow.ts).
  const featuredTime = useRef<number>(SHOW_SECONDS);
  const featuredRef = useRef(featured);
  featuredRef.current = featured;
  // Built on the first turn only; the device pages never need it.
  const show = useRef<Show | null>(null);
  useEffect(
    () => () => {
      show.current?.dispose();
      show.current = null;
    },
    [data],
  );
  // Desktop home: prepare the show (surface sampling, shaders) while the
  // browser is idle, so a device's first turn starts without a stall.
  const onHomeStage = fw > 0;
  const still = useReducedMotion();
  const building = useRef<Promise<void> | null>(null);
  const ensureShow = () => {
    if (show.current || building.current) return;
    const forData = data;
    building.current = buildShow(data, kind).then((built) => {
      if (forData !== dataRef.current) {
        built.dispose();
        return;
      }
      show.current = built;
      // Compile every program the show will use, off the main thread where
      // the browser can: the light, the X-ray and the see-through variant
      // of each material, so the fade-in does not stop to compile either.
      built.overlays.forEach((o) => (o.visible = true));
      built.points.visible = true;
      const opaque = built.materials.filter((m) => !m.transparent);
      opaque.forEach((m) => {
        m.transparent = true;
        m.needsUpdate = true;
      });
      void gl.compileAsync(scene, camera).catch(() => {});
      opaque.forEach((m) => {
        m.transparent = false;
        m.needsUpdate = true;
      });
      built.overlays.forEach((o) => (o.visible = false));
      built.points.visible = false;
      invalidate();
    });
  };
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(
    () => () => {
      building.current = null;
    },
    [data],
  );
  useEffect(() => {
    if (!onHomeStage || still || softwareWebGl) return;
    const idle =
      window.requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 400));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(ensureShow, { timeout: 4000 });
    return () => cancel(id);
  }, [data, kind, onHomeStage, still]);
  const reveal = useRef(0),
    revealTarget = useRef(0);
  // Split stage timeline (0 = card framing, 1 = opened on the left half).
  const stageProgress = useRef(0),
    spin = useRef(0),
    spinAtClose = useRef<number | null>(null),
    closedSent = useRef(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const reduce = useReducedMotion();
  const direction = useMemo(
    () =>
      (kind === "headphones"
        ? new Vector3(0.8, 0.35, 1.8)
        : new Vector3(1.1, 1.4, 1.7)
      ).normalize(),
    [kind],
  );
  const anchors = useMemo(() => anchorsFor(kind, data.scene), [data, kind]);
  const swing = useMemo(() => new Vector3(), []);
  const idleTime = useRef(Math.random() * 10);
  const maxOrder = useMemo(
    () => Math.max(1, ...data.parts.map((p) => p.order)),
    [data],
  );

  useEffect(() => {
    // Demand rendering needs a frame after the renderer has applied its new size.
    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => invalidate());
      });
    };
    redraw();
    window.addEventListener("resize", redraw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", redraw);
    };
  }, [size.width, size.height, invalidate]);
  useEffect(() => {
    openingTime.current = inspection ? 0 : 2;
    if (!inspection && !stageRef.current && presentation.current)
      presentation.current.rotation.y = wrapAngle(
        presentation.current.rotation.y,
      );
    invalidate();
  }, [inspection, invalidate]);
  // Panel focus changes the callouts; redraw even when the loop is idle
  // (reduced motion renders on demand).
  useEffect(() => {
    const redraw = () => invalidate();
    window.addEventListener("broke-focus", redraw);
    return () => window.removeEventListener("broke-focus", redraw);
  }, [invalidate]);
  // Key tester: a key held on the real keyboard travels down on the model
  // (keycap and its legend together) and springs back on release.
  useEffect(() => {
    if (kind !== "keyboard") return;
    const rest = new Map<Object3D, number>();
    const depth = new Map<string, number>();
    const travel = (cap: Object3D) => {
      let size = 0;
      cap.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.computeBoundingBox();
          const box = o.geometry.boundingBox as Box3;
          size = Math.max(size, box.max.y - box.min.y);
        }
      });
      return size * 0.45;
    };
    const press = (event: Event) => {
      const { node, down } = (
        event as CustomEvent<{ node: string; down: boolean }>
      ).detail;
      const cap = data.scene.getObjectByName(`B03_Keycap_${node}`);
      if (!cap) return;
      if (!depth.has(node)) depth.set(node, travel(cap));
      const legend = data.scene.getObjectByName(`B03_Legend_${node}`);
      for (const part of legend ? [cap, legend] : [cap]) {
        if (!rest.has(part)) rest.set(part, part.position.y);
        part.position.y = rest.get(part)! - (down ? depth.get(node)! : 0);
      }
      invalidate();
    };
    window.addEventListener("broke-key", press);
    return () => {
      window.removeEventListener("broke-key", press);
      rest.forEach((y, part) => (part.position.y = y));
      invalidate();
    };
  }, [kind, data, invalidate]);
  useEffect(() => {
    onParts?.(data.parts.map((p) => ({ id: p.node.name, label: p.label })));
    onReady?.();
    gl.domElement.dataset.parts = String(data.parts.length);
    return () => data.materials.forEach((m) => m.dispose());
  }, [data]);

  // Apply the split framing for progress `e` (eased) to the camera and the
  // container's clip window. Shared by the frame loop and resize handling.
  const applyStage = (e: number) => {
    const s = stageRef.current;
    if (!s) return;
    const cam = camera as PerspectiveCamera;
    const W = size.width,
      H = size.height;
    const fov = (cam.fov * Math.PI) / 180;
    const { card, panel } = s;
    const config = SPLIT[kind];
    // The card is the home stage, which frames its device larger.
    const dCard =
      previewDistance(data.previewBounds, direction, card.w / card.h, fov) *
      HOME_ZOOM[kind];
    const dPanel =
      cameraDistance(data.previewRadius, panel.w / panel.h, fov) * config.zoom;
    const final = {
      x: panel.x - config.shift * panel.w,
      y: panel.y,
      w: panel.w,
      h: panel.h,
    };
    const frame = {
      x: mix(card.x, final.x, e),
      y: mix(card.y, final.y, e),
      w: mix(card.w, final.w, e),
      h: mix(card.h, final.h, e),
    };
    // Interpolate apparent scale (frame height / distance) geometrically so the
    // growth reads as one continuous zoom.
    const scaleCard = card.h / dCard,
      scalePanel = final.h / dPanel;
    const scale = scaleCard * Math.pow(scalePanel / scaleCard, e);
    const distance = frame.h / scale;
    // Swing around the device while zooming: yaw about Y, then a slight lift.
    swing.copy(direction).applyAxisAngle(Y_AXIS, config.yaw * e);
    swing.y += config.lift * e;
    camera.position.copy(swing.normalize()).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    cam.aspect = frame.w / frame.h;
    cam.setViewOffset(frame.w, frame.h, -frame.x, -frame.y, W, H);
    // Clip window: card bounds at 0, the left half at 1.
    const clip = {
      top: mix(card.y, panel.y, e),
      left: mix(card.x, panel.x, e),
      right: mix(W - card.x - card.w, W - panel.x - panel.w, e),
      bottom: mix(H - card.y - card.h, H - panel.y - panel.h, e),
    };
    const container = gl.domElement.closest<HTMLElement>(".persistent-device");
    if (container) {
      container.style.clipPath = `inset(${clip.top.toFixed(1)}px ${clip.right.toFixed(1)}px ${clip.bottom.toFixed(1)}px ${clip.left.toFixed(1)}px)`;
      container.style.setProperty("--stage", e.toFixed(3));
    }
    gl.domElement.dataset.viewShift = String(
      e === 1 ? config.shift : config.shift * e,
    );
  };

  // A stage change resizes the canvas once (card → viewport or back). Render
  // that frame synchronously so the resize never shows an empty canvas.
  useLayoutEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;
    const cam = camera as PerspectiveCamera;
    if (stageRef.current) {
      applyStage(easeInOutCubic(stageProgress.current));
    } else if (fw > 0 && fh > 0) {
      // Frame the stage; the rest of the canvas is margin around it.
      cam.aspect = fw / fh;
      cam.setViewOffset(fw, fh, -fx, -fy, size.width, size.height);
      cam.updateProjectionMatrix();
      const container =
        gl.domElement.closest<HTMLElement>(".persistent-device");
      container?.style.removeProperty("clip-path");
    } else {
      cam.clearViewOffset();
      cam.aspect = size.width / size.height;
      cam.updateProjectionMatrix();
      const container =
        gl.domElement.closest<HTMLElement>(".persistent-device");
      container?.style.removeProperty("clip-path");
    }
    gl.render(scene, camera);
  }, [size.width, size.height, !!stage, fx, fy, fw, fh]);

  useEffect(() => {
    if (stage) return;
    if (size.width <= 0 || size.height <= 0) return;
    const aspect = fw > 0 && fh > 0 ? fw / fh : size.width / size.height;
    const fov = ((camera as PerspectiveCamera).fov * Math.PI) / 180;
    const distance = inspection
      ? // Frame the opened (not assembled) device in the single column.
        cameraDistance(
          mix(data.previewRadius, data.radius, MOBILE_OPEN[kind] * 0.75),
          aspect,
          fov,
        )
      : previewDistance(data.previewBounds, direction, aspect, fov) *
        // The desktop home stage shows its device larger.
        (fw > 0 ? HOME_ZOOM[kind] : 1);
    frameTarget.current = direction.clone().multiplyScalar(distance);
    if (!framed.current || reduce) {
      camera.position.copy(frameTarget.current);
      camera.lookAt(0, 0, 0);
      frameTarget.current = null;
    }
    framed.current = true;
    invalidate();
  }, [
    camera,
    data.previewRadius,
    direction,
    inspection,
    invalidate,
    kind,
    reduce,
    size,
    !!stage,
    fw,
    fh,
  ]);

  useEffect(() => {
    if (stage) {
      closedSent.current = false;
      if (!stage.open && spinAtClose.current === null && presentation.current)
        spinAtClose.current = wrapAngle(presentation.current.rotation.y);
      if (stage.open) {
        spinAtClose.current = null;
        if (presentation.current)
          spin.current = presentation.current.rotation.y;
      }
    }
    invalidate();
  }, [stage?.open, !!stage, invalidate]);

  useEffect(() => {
    if (reduce) return;
    const canvas = gl.domElement;
    // The part of the canvas the device is framed for (the stage).
    const stageRect = () => {
      const r = canvas.getBoundingClientRect();
      const f = frameRef.current;
      return f
        ? { left: r.left + f.x, top: r.top + f.y, width: f.w, height: f.h }
        : r;
    };
    let rect = stageRect();
    let lastPointer: PointerEvent | null = null;
    const measure = () => {
      rect = stageRect();
      if (lastPointer) move(lastPointer);
      invalidate();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || document.hidden) return;
      if (stageRef.current || inspection || dormantRef.current) return;
      lastPointer = e;
      // Measured on every move: the stage slides its device in and out
      // with transforms, which no resize or scroll event reports.
      rect = stageRect();
      const dx = (e.clientX - rect.left - rect.width / 2) / rect.width,
        dy = (e.clientY - rect.top - rect.height / 2) / rect.height;
      const strength = Math.max(0, 1 - Math.hypot(dx, dy) / 1.15);
      const next = [dy * 0.16 * strength, dx * 0.36 * strength];
      const previousReveal = revealTarget.current;
      revealTarget.current =
        Math.pow(strength, 2.2) *
        (kind === "headphones" ? 0.55 : kind === "mouse" ? 0.7 : 0.45);
      // Cards (narrow layout) lift as the cursor nears. The desktop stage
      // does not: its button would slide out from under the cursor.
      const card = frameRef.current
        ? null
        : document.querySelector<HTMLElement>(`.choice-${kind}`);
      if (card) {
        const presence = String(Math.round(strength * 1000) / 1000);
        card.style.setProperty("--presence", presence);
        canvas
          .closest<HTMLElement>(".persistent-device")
          ?.style.setProperty("--presence", presence);
        card.dispatchEvent(
          new CustomEvent("device-presence", {
            detail: { near: strength > 0.55 },
          }),
        );
      }
      if (
        Math.abs(next[0] - targetRotation.current[0]) +
          Math.abs(next[1] - targetRotation.current[1]) <
          0.0001 &&
        Math.abs(previousReveal - revealTarget.current) < 0.00001
      )
        return;
      targetRotation.current = next;
      invalidate();
    };
    const clear = () => {
      lastPointer = null;
      const card = document.querySelector<HTMLElement>(`.choice-${kind}`);
      card?.style.setProperty("--presence", "0");
      card?.dispatchEvent(
        new CustomEvent("device-presence", { detail: { near: false } }),
      );
      canvas
        .closest<HTMLElement>(".persistent-device")
        ?.style.setProperty("--presence", "0");
      revealTarget.current = 0;
      targetRotation.current = [0, 0];
      invalidate();
    };
    if (inspection) clear();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    window.addEventListener("pointermove", move);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure);
    document.documentElement.addEventListener("pointerleave", clear);
    return () => {
      observer.disconnect();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
      document.documentElement.removeEventListener("pointerleave", clear);
    };
  }, [gl, inspection, reduce, invalidate, kind, fx, fy, fw, fh]);

  // Stepping onto the home stage: the device assembles itself from an
  // exploded state, swings into place and catches a passing highlight.
  useEffect(() => {
    if (dormant || reduce || stageRef.current || inspection) return;
    // A turn on the home stage builds the device its own way (stageShow).
    if (featuredRef.current) return;
    reveal.current = 1.1;
    placeParts(reveal.current, false);
    if (presentation.current) presentation.current.rotation.y -= 1.1;
    glintTime.current = 0;
    invalidate();
  }, [dormant]);

  useEffect(() => {
    if (!featured || reduce) return;
    featuredTime.current = 0;
    invalidate();
  }, [featured, reduce, invalidate]);

  const placeParts = (amount: number, staggered: boolean) => {
    for (const part of data.parts) {
      let k = amount;
      if (staggered) {
        // Outer parts lead, inner parts follow: a cascade rather than a pop.
        const delay = (1 - part.order / maxOrder) * 0.45;
        const t = clamp01((amount - delay) / 0.55);
        k = t <= 0 ? 0 : t >= 1 ? 1 : easeOutBack(t);
      }
      part.node.position.copy(part.origin).addScaledVector(part.offset, k);
    }
  };

  useFrame((_, rawDt) => {
    if (document.hidden) return;
    const dt = Math.min(rawDt, 0.05);
    let moving = false;
    const s = stageRef.current;
    // The home stage's turn (stageShow.ts): cable, light, X-ray, fly-by.
    let pose: ReturnType<typeof applyShow> = null;
    const waiting = featured && !inspection && !reduce && !s && !show.current;
    if (waiting) ensureShow();
    // A turn that starts before its show is ready waits, unseen, for it:
    // the device appears with its light, never as a plain model first.
    if (presentation.current) presentation.current.visible = !waiting;
    // The home stage's turn starts counting once the device is seen (App).
    gl.domElement.dataset.waiting = String(waiting);
    if (waiting) featuredTime.current = 0;
    else if (
      featured &&
      !inspection &&
      !reduce &&
      !s &&
      presentation.current &&
      show.current
    ) {
      if (featuredTime.current < SHOW_SECONDS) {
        // Wall-clock time, so a slow frame rate cannot stretch the turn.
        featuredTime.current = Math.min(
          SHOW_SECONDS,
          featuredTime.current + Math.min(rawDt, 0.25),
        );
        moving = true;
      }
      pose = applyShow(show.current, featuredTime.current);
    } else if (show.current) applyShow(show.current, null);
    if (presentation.current) {
      const k = pose?.scale ?? 1;
      if (presentation.current.scale.x !== k)
        presentation.current.scale.setScalar(k);
    }

    if (s) {
      // ── Split stage: one eased timeline drives zoom, clip, reveal, spin.
      const target = s.open ? 1 : 0;
      const seconds = s.open ? OPEN_SECONDS : CLOSE_SECONDS;
      const previous = stageProgress.current;
      const next = reduce
        ? target
        : previous +
          Math.sign(target - previous) *
            Math.min(Math.abs(target - previous), dt / seconds);
      stageProgress.current = next;
      const e = easeInOutCubic(next);
      applyStage(e);
      if (glint.current) {
        // A highlight sweeps across the metal during the opening.
        glint.current.position.set(mix(-7, 7, e), 3, 4);
        glint.current.intensity = reduce
          ? 0
          : Math.pow(Math.sin(Math.PI * e), 2) * 9;
      }
      const open = SPLIT[kind].open;
      const rv = reduce ? (s.open ? 1 : 0) : smoothstep(0.3, 1, next);
      placeParts(rv, !reduce);
      reveal.current = rv * open;
      if (kind === "mouse" && centered.current)
        centered.current.position
          .copy(data.center)
          .negate()
          .addScaledVector(data.revealCenter, -reveal.current);
      if (presentation.current) {
        const g = presentation.current;
        g.rotation.x += (0 - g.rotation.x) * (1 - Math.exp(-dt * 6));
        if (s.open) {
          if (!reduce)
            spin.current += dt * SPIN_SPEED * smoothstep(0.55, 1, next);
          g.rotation.y = mix(
            g.rotation.y,
            spin.current,
            smoothstep(0, 0.5, next),
          );
          spin.current = g.rotation.y;
        } else {
          const from = spinAtClose.current ?? 0;
          g.rotation.y = from * e;
          spin.current = g.rotation.y;
        }
      }
      // Parts readout counts up with the cascade.
      const readout = gl.domElement
        .closest(".persistent-device")
        ?.querySelector<HTMLElement>("[data-part-count]");
      if (readout)
        readout.textContent = String(
          Math.round(data.parts.length * rv),
        ).padStart(2, "0");
      const host = gl.domElement
        .closest(".persistent-device")
        ?.querySelector<HTMLElement>(".split-callouts");
      if (host) {
        presentation.current?.updateMatrixWorld(true);
        updateCallouts(
          host,
          anchors,
          camera,
          { w: size.width, h: size.height },
          s.panel,
          reduce ? (s.open ? 1 : 0) : smoothstep(0.3, 1, next),
        );
      }
      gl.domElement.dataset.callouts = String(anchors.length);
      gl.domElement.dataset.reveal = String(reveal.current);
      gl.domElement.dataset.spin = String(spin.current);
      gl.domElement.dataset.stage = String(next);
      gl.domElement.dataset.camera = camera.position.toArray().join(",");
      if (!s.open && next === 0 && !closedSent.current) {
        closedSent.current = true;
        onClosedRef.current?.();
      }
      if (next !== target || (s.open && !reduce)) moving = true;
      if (moving) invalidate();
      return;
    }

    // ── Card / single-column inspection.
    if (frameTarget.current) {
      camera.position.lerp(
        frameTarget.current,
        reduce ? 1 : 1 - Math.exp(-dt * 7),
      );
      camera.lookAt(0, 0, 0);
      if (camera.position.distanceTo(frameTarget.current) < 0.001) {
        camera.position.copy(frameTarget.current);
        frameTarget.current = null;
      }
      moving = true;
    }
    if (presentation.current) {
      const g = presentation.current;
      const a =
        1 -
        Math.exp(-dt * (kind === "mouse" ? 15 : kind === "headphones" ? 6 : 9));
      if (inspection) {
        // Slow turntable instead of manual rotation.
        g.rotation.x += (0 - g.rotation.x) * a;
        if (!reduce) {
          spin.current = g.rotation.y + dt * SPIN_SPEED;
          g.rotation.y = spin.current;
          moving = true;
        }
      } else {
        // Cards: a slow idle sway plus the cursor tilt.
        let sway = 0;
        if (!reduce && !dormant) {
          idleTime.current += dt;
          sway = Math.sin(idleTime.current * 0.42) * SWAY;
          moving = true;
        }
        const x = targetRotation.current[0] + (pose?.pitch ?? 0),
          y = targetRotation.current[1] + (pose?.yaw ?? 0);
        g.rotation.x += (x - g.rotation.x) * a;
        g.rotation.y += (y + sway - g.rotation.y) * a;
        if (
          Math.abs(x - g.rotation.x) + Math.abs(y + sway - g.rotation.y) >
          0.0001
        )
          moving = true;
      }
      gl.domElement.dataset.spin = String(g.rotation.y);
    }
    if (glint.current) {
      if (glintTime.current < 1 && !reduce) {
        glintTime.current = Math.min(1, glintTime.current + dt / 1.2);
        const t = glintTime.current;
        glint.current.position.set(mix(-7, 7, t), 3, 4);
        glint.current.intensity = Math.pow(Math.sin(Math.PI * t), 2) * 8;
        moving = true;
      } else glint.current.intensity = 0;
    }
    if (automaticReveal) {
      const opening = MOBILE_OPEN[kind];
      let pulse = 0;
      if (inspection && !reduce && openingTime.current < 1.35) {
        openingTime.current = Math.min(1.35, openingTime.current + dt);
        pulse =
          Math.sin((Math.PI * openingTime.current) / 1.35) *
          (kind === "keyboard" ? 0.3 : kind === "mouse" ? 0.2 : 0.42);
        moving = true;
      }
      // On its home turn the show sets how far the parts open.
      const breath = pose?.reveal ?? 0;
      const target = reduce
        ? 0
        : inspection
          ? opening + pulse
          : Math.max(revealTarget.current, breath);
      const next =
        Math.abs(target - reveal.current) < 0.00005
          ? target
          : reveal.current +
            (target - reveal.current) *
              (1 -
                Math.exp(
                  -dt * (kind === "headphones" ? 6 : kind === "mouse" ? 9 : 7),
                ));
      if (next !== reveal.current) {
        reveal.current = next;
        placeParts(next, false);
        moving = true;
      }
      if (kind === "mouse" && centered.current)
        centered.current.position
          .copy(data.center)
          .negate()
          .addScaledVector(data.revealCenter, -reveal.current);
      gl.domElement.dataset.reveal = String(reveal.current);
    }
    gl.domElement.dataset.stage = "0";
    gl.domElement.dataset.viewShift = "0";
    gl.domElement.dataset.cameraSettled = String(frameTarget.current === null);
    gl.domElement.dataset.camera = camera.position.toArray().join(",");
    if (moving) invalidate();
  });
  useEffect(() => {
    const wake = () => {
      if (!document.hidden) invalidate();
    };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, [invalidate]);
  return (
    <>
      {/* Moving highlight for openings and stage changes. */}
      <directionalLight ref={glint} position={[-7, 3, 4]} intensity={0} />
      <group ref={presentation}>
        <group scale={data.scale}>
          <group ref={centered} position={data.center.clone().negate()}>
            <primitive object={data.scene} dispose={null} />
          </group>
        </group>
      </group>
    </>
  );
}

export default function DeviceViewer(props: ViewerProps) {
  const ref = useRef<HTMLDivElement>(null),
    [visible, setVisible] = useState(false),
    [ready, setReady] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        setVisible((old) =>
          props.persistent ? old || entry.isIntersecting : entry.isIntersecting,
        ),
      { rootMargin: "100px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`device-viewer ${props.inspection ? "inspection-viewer" : ""}`}
      aria-label={`${props.kind} 3D model`}
      data-ready={ready}
    >
      <Boundary kind={props.kind}>
        {!ready && <span className="viewer-loading">Loading geometry…</span>}
        {visible && (
          <Canvas
            frameloop="demand"
            // Apply size changes immediately (the default 50 ms debounce froze
            // the picture while the container animated) and measure layout
            // size, not transformed size, so CSS scale transitions on the
            // container never leave the canvas stretched.
            resize={{ scroll: false, debounce: 0, offsetSize: true }}
            dpr={[1, 1.5]}
            camera={{ position: [3, 3, 5], fov: 34, near: 0.01, far: 80 }}
            gl={{ antialias: true, alpha: true }}
            fallback={
              <ViewerFallback
                kind={props.kind}
                message="WebGL is unavailable in this browser. Device navigation remains available."
              />
            }
          >
            <ambientLight intensity={0.55} />
            <directionalLight position={[4, 6, 5]} intensity={3.5} />
            <directionalLight position={[-4, 3, -3]} intensity={2} />
            {/* Cool rim light from behind separates the silhouette. */}
            <directionalLight
              position={[-2, 4, -7]}
              intensity={4.5}
              color="#e4ebff"
            />
            <directionalLight position={[6, -2, -4]} intensity={1.6} />
            <Environment resolution={128} frames={1}>
              <Lightformer
                position={[0, 4, 1]}
                rotation={[Math.PI / 2, 0, 0]}
                scale={[7, 3, 1]}
                intensity={3}
              />
              <Lightformer
                position={[-4, 1, 1]}
                rotation={[0, Math.PI / 2, 0]}
                scale={[2, 5, 1]}
                intensity={2}
              />
              <Lightformer
                position={[3, 2, -3]}
                scale={[4, 4, 1]}
                intensity={3}
              />
            </Environment>
            <Suspense fallback={null}>
              <Model
                {...props}
                onReady={() => {
                  setReady(true);
                  props.onReady?.();
                }}
              />
            </Suspense>
          </Canvas>
        )}
      </Boundary>
    </div>
  );
}
