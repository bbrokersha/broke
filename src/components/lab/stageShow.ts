import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  Mesh,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import type { DeviceKind } from "../DeviceSculpture";
import type { prepareModel } from "./model";

type Prepared = ReturnType<typeof prepareModel>;

/**
 * The home stage's turn for one device (DeviceViewer `featured`):
 *
 *   0.3 s  a stream of light pours in from the left of the view and settles
 *          on the device's surface, building it from the side it meets first
 *   1.0 s  the device glows as an X-ray: every part, inside and out
 *   1.8 s  it swings in close and opens into its parts
 *   3.8 s  it closes, turns to face the visitor and the X-ray develops into
 *          the real, solid device
 *
 * Everything here is decoration on top of the prepared model; it never moves
 * the parts itself (the viewer does, from the returned `reveal`).
 */
// The timeline below is written in "story" seconds (7.4 in all); PACE plays
// it faster so the devices change more often.
const PACE = 1.35;
export const SHOW_SECONDS = 7.4 / PACE;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// How much larger the device grows as it swings in close.
const CLOSE: Record<DeviceKind, number> = {
  headphones: 0.6,
  mouse: 0.7,
  keyboard: 0.32,
};
const OPEN: Record<DeviceKind, number> = {
  headphones: 0.62,
  mouse: 0.8,
  keyboard: 0.5,
};

const xrayVertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const xrayFragment = /* glsl */ `
  uniform float uGlow;
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.4);
    gl_FragColor = vec4(uColor, (0.035 + rim * 0.55) * uGlow);
  }
`;
const pointVertex = /* glsl */ `
  attribute vec3 aStart;
  attribute float aDelay;
  uniform float uProgress;
  uniform float uSize;
  varying float vLanded;
  void main() {
    float k = clamp((uProgress - aDelay) / 0.7, 0.0, 1.0);
    k = 1.0 - pow(1.0 - k, 3.0);
    vec3 p = mix(aStart, position, k);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vLanded = k;
    gl_PointSize = uSize * (0.6 + 0.4 * k) / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const pointFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vLanded;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.0, d) * uOpacity * (0.35 + 0.65 * vLanded);
    gl_FragColor = vec4(vec3(0.93), a);
  }
`;

export type Show = Awaited<ReturnType<typeof buildShow>>;

/**
 * Build a device's show. Sampling the surface of a few hundred parts takes a
 * while, so the work is cut into slices of a few milliseconds with the
 * browser free to draw frames in between: the stage never stalls for it.
 */
export async function buildShow(data: Prepared, kind: DeviceKind) {
  let mark = performance.now();
  const breathe = async () => {
    if (performance.now() - mark < 6) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    mark = performance.now();
  };
  const root = data.scene;
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const meshes: Mesh[] = [];
  root.traverse((n) => {
    if (n instanceof Mesh && !n.userData.showOverlay) meshes.push(n);
  });
  // Where each part is now, before any slice lets the device move on.
  const partToRoot = meshes.map((m) =>
    new Matrix4().multiplyMatrices(toRoot, m.matrixWorld),
  );

  // X-ray: a glowing rim on every surface, inside parts included. One
  // material per part, sharing one set of uniforms: a single material shared
  // by parts whose geometry differs (vertex colours, tangents) makes three.js
  // look up a different program for every part on every frame, which is what
  // made the keyboard's turn crawl.
  const xray = {
    uGlow: { value: 0 },
    uColor: { value: new Color("#f2f4f8") },
  };
  const xrayMaterials: ShaderMaterial[] = [];
  const overlays = meshes.map((m) => {
    const material = new ShaderMaterial({
      uniforms: xray,
      vertexShader: xrayVertex,
      fragmentShader: xrayFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      // Additive light needs no back-to-front second pass; three.js would
      // otherwise draw every part twice and rebuild its program each time.
      forceSinglePass: true,
    });
    xrayMaterials.push(material);
    const o = new Mesh(m.geometry, material);
    o.userData.showOverlay = true;
    o.visible = false;
    o.renderOrder = 2;
    m.add(o);
    return o;
  });

  // Where the stream comes from, in normalised (presentation) space: the
  // left of the view at the moment the light lands, when the device is still
  // turned about -1.3 rad (see the yaw in applyShow).
  const fromNormalised = (v: Vector3) =>
    v.clone().divideScalar(data.scale).add(data.center).applyMatrix4(toRoot);
  const origin = fromNormalised(new Vector3());
  const leftLocal = fromNormalised(
    new Vector3(-1, -0.18, 0.1).applyAxisAngle(new Vector3(0, 1, 0), 1.3),
  ).sub(origin);
  const unit = leftLocal.length();
  const towards = leftLocal.clone().normalize();
  const area = (m: Mesh) => {
    const g = m.geometry as BufferGeometry;
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new Vector3());
    const scale = new Vector3();
    m.matrixWorld.decompose(new Vector3(), new Quaternion(), scale);
    s.multiply(scale);
    return s.x * s.y + s.y * s.z + s.z * s.x + 1e-12;
  };
  const areas = meshes.map(area);
  const total = areas.reduce((a, b) => a + b, 0);
  const COUNT = 7000;
  const sample = new Vector3(),
    toLocal = new Matrix4();
  const landed: Vector3[] = [];
  for (const [i, m] of meshes.entries()) {
    const n = Math.round((areas[i] / total) * COUNT);
    if (!n || !(m.geometry as BufferGeometry).attributes.position) continue;
    await breathe();
    let sampler: MeshSurfaceSampler;
    try {
      sampler = new MeshSurfaceSampler(m).build();
    } catch {
      continue;
    }
    toLocal.copy(partToRoot[i]);
    for (let k = 0; k < n; k++) {
      sampler.sample(sample);
      landed.push(sample.clone().applyMatrix4(toLocal));
    }
  }
  await breathe();
  // The side facing the stream lands first.
  const along = landed.map((v) => v.clone().sub(origin).dot(towards));
  const near = Math.max(...along),
    far = Math.min(...along);
  const positions = new Float32Array(landed.length * 3),
    starts = new Float32Array(landed.length * 3),
    delays = new Float32Array(landed.length);
  landed.forEach((v, i) => {
    positions.set([v.x, v.y, v.z], i * 3);
    // A loose ribbon to the left, wider the further out it begins.
    const out = 1.4 + Math.random() * 2.6;
    const s = v
      .clone()
      .addScaledVector(leftLocal, out)
      .add(
        new Vector3(
          Math.random() - 0.5,
          Math.random() - 0.5,
          Math.random() - 0.5,
        ).multiplyScalar(unit * 0.22 * out),
      );
    starts.set([s.x, s.y, s.z], i * 3);
    delays[i] =
      ((near - along[i]) / Math.max(1e-9, near - far)) * 0.8 +
      Math.random() * 0.2;
  });
  const pointsGeometry = new BufferGeometry();
  pointsGeometry.setAttribute("position", new BufferAttribute(positions, 3));
  pointsGeometry.setAttribute("aStart", new BufferAttribute(starts, 3));
  pointsGeometry.setAttribute("aDelay", new BufferAttribute(delays, 1));
  const pointsMaterial = new ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uSize: { value: 15 * Math.min(window.devicePixelRatio || 1, 1.5) },
    },
    vertexShader: pointVertex,
    fragmentShader: pointFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(pointsGeometry, pointsMaterial);
  points.visible = false;
  points.frustumCulled = false;
  points.userData.showOverlay = true;
  root.add(points);

  // Remember how each material normally looks, to fade it in and restore it.
  for (const m of data.materials)
    m.userData.showBase = {
      transparent: m.transparent,
      opacity: m.opacity,
      depthWrite: m.depthWrite,
      forceSinglePass: m.forceSinglePass,
      visible: m.visible,
    };

  const dispose = () => {
    overlays.forEach((o) => o.removeFromParent());
    points.removeFromParent();
    xrayMaterials.forEach((m) => m.dispose());
    pointsGeometry.dispose();
    pointsMaterial.dispose();
  };
  return {
    kind,
    overlays,
    xray,
    points,
    pointsMaterial,
    materials: data.materials,
    active: false,
    dispose,
  };
}

/** Pose of the device for time `t` of its turn. */
export type ShowPose = {
  reveal: number;
  yaw: number;
  pitch: number;
  scale: number;
};

/** Apply time `t` (seconds into the turn); null `t` restores the device. */
export function applyShow(show: Show, t: number | null): ShowPose | null {
  if (t === null) {
    if (!show.active) return null;
    show.active = false;
    show.overlays.forEach((o) => (o.visible = false));
    show.points.visible = false;
    for (const m of show.materials) {
      const base = m.userData.showBase;
      if (!base) continue;
      const flip = m.transparent !== base.transparent;
      m.transparent = base.transparent;
      m.opacity = base.opacity;
      m.depthWrite = base.depthWrite;
      m.forceSinglePass = base.forceSinglePass;
      m.visible = base.visible;
      if (flip) m.needsUpdate = true;
    }
    return null;
  }
  show.active = true;
  t *= PACE;
  // Light pours in and lands on the surface.
  show.pointsMaterial.uniforms.uProgress.value = smooth(0.3, 2.5, t) * 1.7;
  const dots = smooth(0.2, 0.5, t) * (1 - smooth(2.4, 3.2, t));
  show.pointsMaterial.uniforms.uOpacity.value = dots * 0.9;
  show.points.visible = dots > 0.001;

  // X-ray glow, then the solid device develops out of it.
  const glow = smooth(1.0, 2.2, t) * (1 - smooth(3.9, 5.1, t));
  show.xray.uGlow.value = glow;
  show.overlays.forEach((o) => (o.visible = glow > 0.001));
  const solid = smooth(3.8, 5.2, t);
  for (const m of show.materials) {
    const base = m.userData.showBase;
    if (!base) continue;
    const fading = solid < 0.999;
    if (m.transparent !== (fading || base.transparent)) {
      m.transparent = fading || base.transparent;
      m.needsUpdate = true;
    }
    m.opacity = base.opacity * solid;
    m.depthWrite = solid > 0.5 ? base.depthWrite : false;
    // While it fades in, one pass per part (see the X-ray above); while it
    // is not there at all, it is not drawn.
    m.forceSinglePass = fading || base.forceSinglePass;
    m.visible = solid > 0.001 && base.visible;
  }

  // Choreography: swing in close, open up, close, face the visitor.
  const open = smooth(1.8, 3.0, t) * (1 - smooth(3.6, 4.8, t));
  const turn = smooth(0, 5.2, t);
  const close = Math.sin(Math.PI * smooth(1.2, 4.9, t));
  return {
    reveal: open * OPEN[show.kind],
    yaw: (1 - turn) * -1.5 + close * 0.25,
    pitch: close * 0.3,
    scale: 1 + close * CLOSE[show.kind],
  };
}
