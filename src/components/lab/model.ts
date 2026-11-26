import { Box3, Mesh, MeshStandardMaterial, Object3D, Vector3 } from "three";
import type { DeviceKind } from "../DeviceSculpture";
export type Part = {
  node: Object3D;
  origin: Vector3;
  offset: Vector3;
  order: number;
  label: string;
};
export const labelFor = (name: string) =>
  name
    .replace(/^B0[123]_?(GRP_)?/, "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2");
// Explicitly authored from the inspected B-02 hierarchy; only non-overlapping roots move.
const mouse: Record<string, [number, number, number, number]> = {
  B02_UpperShell: [0, 0.092, 0, 0],
  B02_RearShell: [0, 0.074, -0.012, 0],
  B02_LeftButton: [-0.009, 0.108, 0, 1],
  B02_RightButton: [0.009, 0.108, 0, 1],
  B02_LeftSidePanel: [-0.035, 0.028, 0, 2],
  B02_RightSidePanel: [0.035, 0.028, 0, 2],
  SCROLL_ASSEMBLY: [0, 0.062, 0.012, 2],
  INTERNAL_FRAME: [0, 0.042, 0, 3],
  BATTERY: [0, 0.025, -0.02, 4],
  MAIN_PCB: [0, 0.019, 0, 4],
  OPTICAL_SENSOR: [0, 0.009, 0.008, 5],
};
export function prepareModel(source: Object3D, kind: DeviceKind) {
  const scene = source.clone(true),
    parts: Part[] = [];
  const materials: MeshStandardMaterial[] = [];
  scene.updateMatrixWorld(true);
  let hasMouseMetadata = false;
  scene.traverse((n) => {
    if (n.userData.broke_offset_gltf_m) hasMouseMetadata = true;
  });
  // B-02 is exported in millimetres, while its authored offsets are metres.
  // Normalize the root before converting world offsets into parent-local space.
  if (kind === "mouse" && hasMouseMetadata) {
    const size = new Box3().setFromObject(scene).getSize(new Vector3());
    if (Math.max(size.x, size.y, size.z) > 10) {
      scene.scale.multiplyScalar(0.001);
      scene.updateMatrixWorld(true);
    }
  }
  scene.traverse((node) => {
    if (node instanceof Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
      const clone = (m: MeshStandardMaterial) => {
        const c = m.clone();
        materials.push(c);
        c.userData.baseColor = c.color?.clone();
        return c;
      };
      node.material = Array.isArray(node.material)
        ? node.material.map(clone)
        : clone(node.material);
    }
    const data = node.userData;
    let offset: Vector3 | undefined,
      order = 0;
    if (kind === "mouse" && !hasMouseMetadata && mouse[node.name]) {
      const [x, y, z, o] = mouse[node.name];
      offset = new Vector3(x, y, z);
      order = o;
    }
    if (kind === "mouse" && data.broke_offset_gltf_m) {
      const raw =
        typeof data.broke_offset_gltf_m === "string"
          ? JSON.parse(data.broke_offset_gltf_m)
          : data.broke_offset_gltf_m;
      if (
        !Array.isArray(raw) ||
        raw.length !== 3 ||
        !raw.every(Number.isFinite)
      )
        throw new Error("Invalid mouse explosion metadata");
      offset = new Vector3(raw[0], raw[1], raw[2]);
      order = data.broke_explode_order - 1;
    }
    if (kind === "keyboard" && typeof data.explosion_offset_y_m === "number") {
      offset = new Vector3(0, data.explosion_offset_y_m, 0);
      order = data.explosion_order - 1;
    }
    if (kind === "headphones" && Array.isArray(data.explosion_axis)) {
      // Extras retain Blender Z-up coordinates; glTF translations prove conversion (x,z,-y).
      const [x, y, z] = data.explosion_axis;
      const distance =
        data.explosion_order === 0 ? -0.032 : data.explosion_distance_m * 1.65;
      offset = new Vector3(x, z, -y).multiplyScalar(distance);
      order = data.explosion_order === 0 ? 0 : 6 - data.explosion_order;
    }
    if (offset && offset.lengthSq() > 0) {
      // Convert a model-space translation to the parent's local coordinates, not the mesh's axes.
      const parent = node.parent;
      if (parent) {
        const a = parent.worldToLocal(new Vector3());
        const b = parent.worldToLocal(offset.clone());
        offset = b.sub(a);
      }
      parts.push({
        node,
        origin: node.position.clone(),
        offset,
        order,
        label: data.label || data.broke_label || labelFor(node.name),
      });
    }
  });
  const targets = new Set(parts.map((p) => p.node));
  for (const p of parts) {
    let a = p.node.parent;
    while (a) {
      if (targets.has(a))
        throw new Error(`Overlapping explosion roots: ${p.node.name}`);
      a = a.parent;
    }
  }
  const assembled = new Box3().setFromObject(scene);
  applyExplosion(parts, 1);
  scene.updateMatrixWorld(true);
  const exploded = new Box3().setFromObject(scene);
  applyExplosion(parts, 0);
  scene.updateMatrixWorld(true);
  const center = assembled.getCenter(new Vector3()),
    scale = 2 / Math.max(...assembled.getSize(new Vector3()).toArray());
  const extent = exploded.clone().union(assembled);
  const radius =
    Math.max(extent.min.distanceTo(center), extent.max.distanceTo(center)) *
    scale;
  // Fit the largest automatic reveal, not only the assembled silhouette.
  // A sphere also leaves room for the pointer tilt and drag rotation.
  const maxReveal =
    kind === "mouse" ? 0.85 : kind === "headphones" ? 0.55 : 0.45;
  const revealCenter = exploded.getCenter(new Vector3()).sub(center);
  for (const part of parts)
    part.node.position
      .copy(part.origin)
      .addScaledVector(part.offset, maxReveal);
  scene.updateMatrixWorld(true);
  const preview = new Box3().setFromObject(scene);
  if (kind === "mouse")
    preview.translate(revealCenter.clone().multiplyScalar(-maxReveal));
  preview.union(assembled);
  const reach = new Vector3(
    Math.max(
      Math.abs(preview.min.x - center.x),
      Math.abs(preview.max.x - center.x),
    ),
    Math.max(
      Math.abs(preview.min.y - center.y),
      Math.abs(preview.max.y - center.y),
    ),
    Math.max(
      Math.abs(preview.min.z - center.z),
      Math.abs(preview.max.z - center.z),
    ),
  );
  const previewRadius = reach.length() * scale;
  applyExplosion(parts, 0);
  scene.updateMatrixWorld(true);
  return {
    previewRadius,
    previewBounds: new Box3(
      preview.min.clone().sub(center).multiplyScalar(scale),
      preview.max.clone().sub(center).multiplyScalar(scale),
    ),
    scene,
    parts,
    materials,
    center,
    scale,
    radius,
    revealCenter: exploded.getCenter(new Vector3()).sub(center),
  };
}
export function applyExplosion(parts: Part[], progress: number) {
  const max = Math.max(1, ...parts.map((p) => p.order));
  for (const p of parts) {
    const t = Math.max(0, Math.min(1, progress * 1.5 - (p.order / max) * 0.5));
    const eased = t * t * (3 - 2 * t);
    p.node.position.copy(p.origin).addScaledVector(p.offset, eased);
  }
}

export function cameraDistance(
  radius: number,
  aspect: number,
  fovRadians: number,
) {
  return (
    (radius /
      Math.sin(
        Math.min(fovRadians, 2 * Math.atan(Math.tan(fovRadians / 2) * aspect)) /
          2,
      )) *
    1.08
  );
}

export function previewDistance(
  bounds: Box3,
  direction: Vector3,
  aspect: number,
  fov: number,
) {
  const forward = direction.clone().normalize();
  const right = new Vector3(0, 1, 0).cross(forward).normalize();
  const up = forward.clone().cross(right).normalize();
  const tanY = Math.tan(fov / 2),
    tanX = tanY * aspect;
  let distance = 0;
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        for (const tilt of [-0.06, 0, 0.06])
          for (const yaw of [-0.12, 0, 0.12]) {
            const p = new Vector3(x, y, z)
              .applyAxisAngle(new Vector3(0, 1, 0), yaw)
              .applyAxisAngle(new Vector3(1, 0, 0), tilt);
            distance = Math.max(
              distance,
              p.dot(forward) +
                Math.max(
                  Math.abs(p.dot(right)) / tanX,
                  Math.abs(p.dot(up)) / tanY,
                ) *
                  1.12,
            );
          }
      }
  return distance;
}
