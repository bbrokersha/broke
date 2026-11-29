import { Box3, Vector3, type Camera, type Object3D } from "three";
import type { DeviceKind } from "../DeviceSculpture";

/**
 * Technical-drawing callouts for the opened split view. Names refer to nodes
 * authored in the BROKE GLB files; labels come from their metadata (mouse,
 * keyboard) or a short reading of the node name (headphones). They describe
 * the 3D model, not a detected physical device.
 */
const CALLOUTS: Record<DeviceKind, { node: string; label?: string }[]> = {
  headphones: [
    { node: "B01_RightCup_EarCushion", label: "Ear cushion" },
    { node: "B01_RightCup_AcousticGrille", label: "Acoustic grille" },
    { node: "B01_RightCup_Driver", label: "Driver" },
    { node: "B01_RightCup_InternalFrame", label: "Internal frame" },
    { node: "B01_RightCup_InnerHousing", label: "Inner housing" },
    { node: "B01_RightCup_OuterShell", label: "Outer shell" },
  ],
  mouse: [
    { node: "B02_GROUP_RearShell" },
    { node: "B02_GROUP_Wheel" },
    { node: "B02_GROUP_LeftButton" },
    { node: "B02_GROUP_MainPCB" },
    { node: "B02_GROUP_Battery" },
    { node: "B02_GROUP_Sensor" },
  ],
  keyboard: [
    { node: "B03_GRP_KEYCAPS" },
    { node: "B03_GRP_SWITCHES" },
    { node: "B03_GRP_TOP_CASE" },
    { node: "B03_GRP_MOUNTING_PLATE" },
    { node: "B03_GRP_PCB" },
    { node: "B03_GRP_BOTTOM_CASE" },
  ],
};

type Anchor = { node: Object3D; local: Vector3; label: string };
type Item = {
  line: SVGPolylineElement;
  dot: SVGCircleElement;
  tag: HTMLDivElement;
  width: number;
};
const SVG = "http://www.w3.org/2000/svg";
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Resolve callout nodes and their centres in node-local space (assembled). */
export function anchorsFor(kind: DeviceKind, scene: Object3D): Anchor[] {
  scene.updateMatrixWorld(true);
  const out: Anchor[] = [];
  for (const { node: name, label } of CALLOUTS[kind]) {
    const node = scene.getObjectByName(name);
    if (!node) continue;
    const centre = new Box3().setFromObject(node).getCenter(new Vector3());
    out.push({
      node,
      local: node.worldToLocal(centre),
      label:
        label ??
        String(node.userData.label ?? node.userData.broke_label ?? name),
    });
  }
  return out;
}

const built = new WeakMap<HTMLElement, Item[]>();
function build(host: HTMLElement, anchors: Anchor[]): Item[] {
  host.replaceChildren();
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "callout-lines");
  host.append(svg);
  const items = anchors.map((a, i) => {
    const line = document.createElementNS(SVG, "polyline");
    line.setAttribute("pathLength", "1");
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("r", "2.5");
    svg.append(line, dot);
    const tag = document.createElement("div");
    tag.className = "callout-tag";
    tag.dataset.node = a.node.name;
    const index = document.createElement("b");
    index.textContent = String(i + 1).padStart(2, "0");
    const text = document.createElement("span");
    text.textContent = a.label;
    tag.append(index, text);
    host.append(tag);
    return { line, dot, tag, width: 0 };
  });
  built.set(host, items);
  return items;
}

const world = new Vector3();
/**
 * Place callouts for this frame. `progress` (0…1) draws them in one by one;
 * labels sit in a column at the right edge of the panel and never overlap.
 */
export function updateCallouts(
  host: HTMLElement,
  anchors: Anchor[],
  camera: Camera,
  view: { w: number; h: number },
  panel: { x: number; y: number; w: number; h: number },
  progress: number,
) {
  const items = built.get(host) ?? build(host, anchors);
  const inset = Math.min(48, Math.max(24, panel.w * 0.05));
  const right = panel.x + panel.w - inset;
  const top = panel.y + 150,
    bottom = panel.y + panel.h - 110;
  const placed = anchors.map((a, i) => {
    a.node.updateWorldMatrix(true, false);
    world.copy(a.local).applyMatrix4(a.node.matrixWorld).project(camera);
    const x = ((world.x + 1) / 2) * view.w,
      y = ((1 - world.y) / 2) * view.h;
    const inside =
      world.z < 1 &&
      x > panel.x + 12 &&
      x < right - 140 &&
      y > top - 40 &&
      y < bottom + 40;
    return { i, x, y, ly: Math.min(bottom, Math.max(top, y)), inside };
  });
  // Resolve label rows top-down, then pull back from the bottom edge.
  const rows = placed.filter((p) => p.inside).sort((a, b) => a.y - b.y);
  const gap = 34;
  for (let k = 1; k < rows.length; k++)
    rows[k].ly = Math.max(rows[k].ly, rows[k - 1].ly + gap);
  for (let k = rows.length - 1; k >= 0; k--) {
    const limit = k === rows.length - 1 ? bottom : rows[k + 1].ly - gap;
    rows[k].ly = Math.min(rows[k].ly, limit);
  }
  // The technical panel can point at one part (e.g. the sensor while editing
  // DPI); the others step back.
  const focus = host.dataset.focus ?? "";
  for (const p of placed) {
    const item = items[p.i];
    const name = anchors[p.i].node.name;
    const lit = !focus || focus === name;
    const dim = lit ? 1 : 0.16;
    item.tag.classList.toggle("is-focus", Boolean(focus) && lit);
    item.line.classList.toggle("is-focus", Boolean(focus) && lit);
    if (!item.width) item.width = item.tag.offsetWidth;
    // Staggered so the last callout completes exactly as the stage settles.
    const start = 0.5 + (p.i / Math.max(1, anchors.length - 1)) * 0.33;
    const k = p.inside ? smooth(start, start + 0.17, progress) : 0;
    const tagLeft = right - item.width;
    const elbow = tagLeft - 28;
    item.line.setAttribute(
      "points",
      `${p.x.toFixed(1)},${p.y.toFixed(1)} ${elbow.toFixed(1)},${p.ly.toFixed(1)} ${(tagLeft - 8).toFixed(1)},${p.ly.toFixed(1)}`,
    );
    item.line.style.strokeDashoffset = String(1 - k);
    item.line.style.opacity = k > 0 ? String(dim) : "0";
    item.dot.setAttribute("cx", p.x.toFixed(1));
    item.dot.setAttribute("cy", p.y.toFixed(1));
    item.dot.style.opacity = String(smooth(0, 0.3, k) * dim);
    item.dot.setAttribute("r", Boolean(focus) && lit ? "4" : "2.5");
    item.tag.style.transform = `translate(${tagLeft.toFixed(1)}px, ${(p.ly - 10).toFixed(1)}px)`;
    item.tag.style.opacity = String(smooth(0.55, 1, k) * dim);
    item.tag.style.setProperty("--reveal", k.toFixed(3));
  }
}
