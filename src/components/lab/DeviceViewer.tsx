import modelAssets from "@/generated/modelAssets.json";
import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Environment,
  Lightformer,
  OrbitControls,
  useGLTF,
} from "@react-three/drei";
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  PerspectiveCamera,
} from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { useReducedMotion } from "motion/react";
import type { DeviceKind } from "../DeviceSculpture";
import { ViewerFallback } from "../ViewerFallback";
import {
  applyExplosion,
  prepareModel,
  cameraDistance,
  previewDistance,
} from "./model";
export type ViewerProps = {
  kind: DeviceKind;
  automaticReveal?: boolean;
  persistent?: boolean;
  inspection?: boolean;
  exploded?: boolean;
  reset?: number;
  selected?: string;
  onSelect?: (name: string) => void;
  onParts?: (parts: { id: string; label: string }[]) => void;
  onReady?: () => void;
};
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
    exploded = false,
    reset = 0,
    selected = "",
    onSelect,
    onParts,
    onReady,
    automaticReveal = false,
  } = props;
  const gltf = useGLTF(modelAssets[kind]);
  const data = useMemo(
    () => prepareModel(gltf.scene, kind),
    [gltf.scene, kind],
  );
  const { camera, invalidate, size, gl } = useThree();
  const controls = useRef<OrbitImpl>(null),
    presentation = useRef<Group>(null),
    centered = useRef<Group>(null);
  const progress = useRef(0),
    targetRotation = useRef([0, 0]),
    frameTarget = useRef<Vector3 | null>(null);
  const framed = useRef(false);
  const openingTime = useRef(2);
  const reveal = useRef(0),
    revealTarget = useRef(0);
  const reduce = useReducedMotion();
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
    invalidate();
  }, [inspection, invalidate]);
  useEffect(() => {
    onParts?.(data.parts.map((p) => ({ id: p.node.name, label: p.label })));
    onReady?.();
    return () => data.materials.forEach((m) => m.dispose());
  }, [data]);
  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;
    const aspect = size.width / size.height;
    const fov = ((camera as PerspectiveCamera).fov * Math.PI) / 180;
    const radius = inspection && exploded ? data.radius : data.previewRadius;
    const direction =
      kind === "headphones"
        ? new Vector3(0.8, 0.35, 1.8)
        : new Vector3(1.1, 1.4, 1.7);
    const distance = inspection
      ? cameraDistance(radius, aspect, fov)
      : previewDistance(data.previewBounds, direction, aspect, fov);
    frameTarget.current = direction.normalize().multiplyScalar(distance);
    if (!framed.current || reduce) {
      camera.position.copy(frameTarget.current);
      camera.lookAt(0, 0, 0);
      frameTarget.current = null;
    }
    framed.current = true;
    controls.current?.target.set(0, 0, 0);
    invalidate();
  }, [
    camera,
    data.radius,
    data.previewRadius,
    exploded,
    inspection,
    invalidate,
    kind,
    reduce,
    reset,
    size,
  ]);
  useEffect(() => {
    invalidate();
  }, [exploded, invalidate]);
  useEffect(() => {
    data.scene.traverse((n) => {
      if (!(n instanceof Mesh)) return;
      let member = false;
      let p: typeof n.parent = n;
      while (p) {
        if (p.name === selected) member = true;
        p = p.parent;
      }
      for (const m of (Array.isArray(n.material)
        ? n.material
        : [n.material]) as MeshStandardMaterial[]) {
        if (m.color && m.userData.baseColor)
          m.color
            .copy(m.userData.baseColor)
            .multiplyScalar(!selected || member ? 1 : 0.48);
        if (m.emissive)
          m.emissive.setRGB(
            member && selected ? 0.075 : 0,
            member && selected ? 0.075 : 0,
            member && selected ? 0.075 : 0,
          );
      }
    });
    invalidate();
  }, [selected, data, invalidate]);
  useEffect(() => {
    if (reduce) return;
    const canvas = gl.domElement;
    let rect = canvas.getBoundingClientRect();
    let lastPointer: PointerEvent | null = null;
    const measure = () => {
      rect = canvas.getBoundingClientRect();
      if (lastPointer) move(lastPointer);
      invalidate();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || document.hidden) return;
      lastPointer = e;
      const dx = (e.clientX - rect.left - rect.width / 2) / rect.width,
        dy = (e.clientY - rect.top - rect.height / 2) / rect.height;
      const strength = Math.max(0, 1 - Math.hypot(dx, dy) / 1.15);
      const next = inspection
        ? [0, 0]
        : [dy * 0.12 * strength, dx * 0.28 * strength];
      const previousReveal = revealTarget.current;
      revealTarget.current =
        Math.pow(strength, 2.2) *
        (kind === "headphones" ? 0.55 : kind === "mouse" ? 0.7 : 0.45);
      const card = document.querySelector<HTMLElement>(`.choice-${kind}`);
      card?.style.setProperty("--presence", String(strength));
      card?.classList.toggle("is-active", strength > 0.55);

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
      revealTarget.current = 0;
      targetRotation.current = [0, 0];
      invalidate();
    };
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
  }, [gl, inspection, reduce, invalidate]);
  useEffect(() => {
    if (!inspection) return;
    const canvas = gl.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "3D camera: arrow keys rotate");
    const keyboard = (event: KeyboardEvent) => {
      if (
        !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
      )
        return;
      event.preventDefault();
      frameTarget.current = null;
      const axis =
        event.key === "ArrowLeft" || event.key === "ArrowRight"
          ? new Vector3(0, 1, 0)
          : new Vector3()
              .crossVectors(camera.position, new Vector3(0, 1, 0))
              .normalize();
      camera.position.applyAxisAngle(
        axis,
        event.key === "ArrowLeft" || event.key === "ArrowUp" ? 0.08 : -0.08,
      );
      camera.position.clampLength(1.2, 18);
      camera.lookAt(0, 0, 0);
      controls.current?.update();
      invalidate();
    };
    canvas.addEventListener("keydown", keyboard);
    return () => {
      canvas.removeEventListener("keydown", keyboard);
      canvas.tabIndex = -1;
    };
  }, [inspection, gl, camera, invalidate]);
  useFrame((_, dt) => {
    if (document.hidden) return;
    let moving = false;
    const target = exploded ? 1 : 0;
    const next = reduce
      ? target
      : progress.current +
        Math.sign(target - progress.current) *
          Math.min(
            Math.abs(target - progress.current),
            Math.min(dt, 0.05) / 1.55,
          );
    if (next !== progress.current) {
      progress.current = next;
      applyExplosion(data.parts, next);
      moving = true;
    }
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
      const a =
        1 -
        Math.exp(-dt * (kind === "mouse" ? 15 : kind === "headphones" ? 6 : 9));
      const [x, y] = inspection ? [0, 0] : targetRotation.current;
      presentation.current.rotation.x +=
        (x - presentation.current.rotation.x) * a;
      presentation.current.rotation.y +=
        (y - presentation.current.rotation.y) * a;
      if (
        Math.abs(x - presentation.current.rotation.x) +
          Math.abs(y - presentation.current.rotation.y) >
        0.0001
      )
        moving = true;
    }
    if (automaticReveal) {
      const opening =
        kind === "mouse" ? 0.65 : kind === "headphones" ? 0.12 : 0.085;
      let pulse = 0;
      if (inspection && !reduce && openingTime.current < 1.35) {
        openingTime.current = Math.min(
          1.35,
          openingTime.current + Math.min(dt, 0.05),
        );
        pulse =
          Math.sin((Math.PI * openingTime.current) / 1.35) *
          (kind === "keyboard" ? 0.3 : kind === "mouse" ? 0.2 : 0.42);
        moving = true;
      }
      const target = reduce
        ? 0
        : inspection
          ? opening + pulse
          : revealTarget.current;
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
        for (const part of data.parts)
          part.node.position
            .copy(part.origin)
            .addScaledVector(part.offset, next);
        moving = true;
      }
      if (kind === "mouse" && centered.current)
        centered.current.position
          .copy(data.center)
          .negate()
          .addScaledVector(data.revealCenter, -reveal.current);
      gl.domElement.dataset.reveal = String(reveal.current);
    }
    gl.domElement.dataset.cameraSettled = String(frameTarget.current === null);
    gl.domElement.dataset.progress = String(progress.current);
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
      <group ref={presentation}>
        <group scale={data.scale}>
          <group ref={centered} position={data.center.clone().negate()}>
            <primitive
              object={data.scene}
              dispose={null}
              onClick={(e: {
                stopPropagation: () => void;
                object: Mesh;
                delta: number;
              }) => {
                if (!inspection || !exploded || e.delta > 4) return;
                e.stopPropagation();
                onSelect?.(e.object.name);
              }}
            />
          </group>
        </group>
      </group>
      {inspection && (
        <OrbitControls
          ref={controls}
          makeDefault
          enablePan={false}
          enableZoom={false}
          minDistance={1.2}
          maxDistance={18}
          minPolarAngle={0.12}
          maxPolarAngle={Math.PI * 0.88}
          enableDamping
          dampingFactor={0.12}
          onStart={() => {
            frameTarget.current = null;
          }}
        />
      )}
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
      aria-label={`${props.kind} interactive 3D model`}
      data-ready={ready}
    >
      <Boundary kind={props.kind}>
        {!ready && <span className="viewer-loading">Loading geometry…</span>}
        {visible && (
          <Canvas
            frameloop="demand"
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
