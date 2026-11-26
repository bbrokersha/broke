import { Vector3, Box3, PerspectiveCamera } from "three";
import assets from "../src/generated/modelAssets.json";
import { MeshoptDecoder } from "meshoptimizer";
// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  applyExplosion,
  prepareModel,
  cameraDistance,
  previewDistance,
} from "../src/components/lab/model";
for (const kind of ["mouse", "headphones", "keyboard"] as const) {
  for (const optimized of [false, true])
    it(`${kind} ${optimized ? "compressed" : "original"}: real GLB hierarchy, independent instances and exact reversible transforms`, async () => {
      await MeshoptDecoder.ready;
      const bytes = await readFile(
        optimized ? `public${assets[kind]}` : `public/models/broke-${kind}.glb`,
      );
      const model = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ),
          "",
        );
      const data = prepareModel(model.scene, kind),
        copy = prepareModel(model.scene, kind);
      expect(data.parts.length).toBeGreaterThan(6);
      if (kind === "mouse") {
        const shell = data.parts.find(
          (p) => p.node.name === "B02_GROUP_RearShell",
        )!;
        const before = shell.node.getWorldPosition(new Vector3());
        applyExplosion(data.parts, 1);
        data.scene.updateMatrixWorld(true);
        const travel =
          shell.node.getWorldPosition(new Vector3()).distanceTo(before) *
          data.scale;
        // A visible shell separation, measured relative to the normalized model.
        expect(travel).toBeGreaterThan(0.6);
        expect(travel).toBeLessThan(0.8);
        applyExplosion(data.parts, 0);
        data.scene.updateMatrixWorld(true);
      }
      // Project the actual revealed geometry into both narrow and wide viewports.
      const reveal =
        kind === "mouse" ? 0.85 : kind === "headphones" ? 0.55 : 0.45;
      for (const p of data.parts)
        p.node.position.copy(p.origin).addScaledVector(p.offset, reveal);
      data.scene.updateMatrixWorld(true);
      const box = new Box3().setFromObject(data.scene);
      for (const aspect of [0.65, 1, 1.8]) {
        const camera = new PerspectiveCamera(34, aspect, 0.01, 80);
        const direction =
          kind === "headphones"
            ? new Vector3(0.8, 0.35, 1.8)
            : new Vector3(1.1, 1.4, 1.7);
        camera.position.copy(
          direction
            .normalize()
            .multiplyScalar(
              previewDistance(
                data.previewBounds,
                direction,
                aspect,
                (34 * Math.PI) / 180,
              ),
            ),
        );
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld(true);
        for (const x of [box.min.x, box.max.x])
          for (const y of [box.min.y, box.max.y])
            for (const z of [box.min.z, box.max.z]) {
              const point = new Vector3(x, y, z).sub(data.center);
              if (kind === "mouse")
                point.addScaledVector(data.revealCenter, -reveal);
              point.multiplyScalar(data.scale).project(camera);
              expect(Math.abs(point.x)).toBeLessThan(0.94);
              expect(Math.abs(point.y)).toBeLessThan(0.94);
            }
      }
      applyExplosion(data.parts, 0);
      data.scene.updateMatrixWorld(true);
      const original = data.parts.map((p) => p.node.position.clone());
      for (let cycle = 0; cycle < 10; cycle++) {
        for (const value of [0, 0.3, 0.71, 0.42, 1, 0.5, 0.08, 0])
          applyExplosion(data.parts, value);
        data.parts.forEach((part, i) =>
          expect(part.node.position.equals(original[i])).toBe(true),
        );
      }
      applyExplosion(data.parts, 1);
      expect(
        data.parts.every((p, i) => p.node.position.equals(original[i])),
      ).toBe(false);
      copy.parts.forEach((p) =>
        expect(p.node.position.equals(p.origin)).toBe(true),
      );
      expect(data.scene).not.toBe(copy.scene);
      expect(data.materials[0]).not.toBe(copy.materials[0]);
      console.log(
        kind,
        data.parts.length,
        "animated roots",
        model.animations.length,
        "clips",
      );
    });
}
