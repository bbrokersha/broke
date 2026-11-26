import { NodeIO } from "@gltf-transform/core";
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
} from "@gltf-transform/extensions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });
const urls = {},
  report = [];
await mkdir("public/models/optimized", { recursive: true });
await mkdir("src/generated", { recursive: true });
for (const kind of ["headphones", "mouse", "keyboard"]) {
  const source = `public/models/broke-${kind}.glb`,
    bytes = await readFile(source),
    doc = await io.read(source);
  const signature = (d) =>
    d
      .getRoot()
      .listNodes()
      .map((n) => ({
        name: n.getName(),
        extras: n.getExtras(),
        translation: n.getTranslation(),
        rotation: n.getRotation(),
        scale: n.getScale(),
        children: n.listChildren().map((c) => c.getName()),
      }));
  const before = JSON.stringify(signature(doc));
  const positions = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) =>
      m
        .listPrimitives()
        .map((p) => Array.from(p.getAttribute("POSITION").getArray())),
    );
  // No simplification, quantization, flattening or joining: retain original part topology.
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({
      method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
    });
  const output = await io.writeBinary(doc);
  const hash = createHash("sha256").update(output).digest("hex").slice(0, 12);
  const path = `models/optimized/broke-${kind}-${hash}.glb`;
  await writeFile(`public/${path}`, output);
  const decoded = await io.read(`public/${path}`);
  if (before !== JSON.stringify(signature(decoded)))
    throw new Error(`${kind}: hierarchy or transforms changed`);
  const after = decoded
    .getRoot()
    .listMeshes()
    .flatMap((m) =>
      m
        .listPrimitives()
        .map((p) => Array.from(p.getAttribute("POSITION").getArray())),
    );
  if (JSON.stringify(positions) !== JSON.stringify(after))
    throw new Error(`${kind}: vertex positions changed`);
  urls[kind] = `/${path}`;
  report.push({
    kind,
    originalBytes: bytes.length,
    optimizedBytes: output.length,
    savedPercent: Math.round((1 - output.length / bytes.length) * 100),
  });
}
await writeFile(
  "src/generated/modelAssets.json",
  JSON.stringify(urls, null, 2) + "\n",
);
await writeFile(
  "outputs/model-optimization.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
