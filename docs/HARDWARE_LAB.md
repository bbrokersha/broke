> Historical implementation record. The manual lab described here was superseded by [continuous device control](SPATIAL_DEVICE_CONTROL.md).

# BROKE / HARDWARE LAB

Implemented 2026-11-17 in the existing React/Vite app. Supplied GLBs are unchanged; no generated substitute geometry is used.

## Asset inspection

| Asset                |   Bytes | Nodes | Mesh resources | Animation clips |
| -------------------- | ------: | ----: | -------------: | --------------: |
| broke-headphones.glb | 2043072 |    85 |             79 |               0 |
| broke-mouse.glb      | 4222356 |   388 |            378 |               0 |
| broke-keyboard.glb   | 2419180 |   397 |            238 |               0 |

B-01 has part extras containing Blender-space explosion axes, distance and order. Exported translations confirm `(x,y,z)` in those extras maps to glTF `(x,z,-y)`. Translation offsets are converted to parent space. Cushions receive an inward separation while outer shells move outward; other exported separations are expanded for readability. Original glTF transforms, rather than Blender extras positions, are the source of truth for reassembly.

B-02 has named non-overlapping assembly roots but no explosion metadata. Explicit offsets were authored for upper/rear shells, two buttons, side panels, scroll assembly, internal frame, battery, main PCB and optical assembly. Subcomponents travel with their parent assemblies. The bottom chassis stays fixed.

B-03 exports nine layer groups with labels, order and glTF Y offsets. Eight move; the bottom case remains fixed. Keycaps and switches retain their internal arrangement. No nested roots are animated twice; the controller rejects overlapping roots.

## Files

- `src/components/lab/model.ts`: cloned scene instances, private materials, preserved original transforms, inspected explosion configuration, deterministic timeline and bounds.
- `src/components/lab/DeviceViewer.tsx`: lazy GLTF loader, on-demand R3F rendering, studio reflection environment, lights, camera controls, geometry picking, loading/error states and keyboard camera access.
- `src/components/lab/DeviceInspector.tsx`: native modal dialog, assembly controls, component selector, readable labels, Escape and focus restoration.
- `src/components/DeviceChoice.tsx`: separate Inspect 3D and existing configuration navigation controls.
- `src/app/App.tsx`: actual GLB on configuration screens too; browser device providers unchanged.
- `src/styles/globals.css`: canvas and responsive lab layout.
- `tests/models.test.ts`, `tests/e2e/lab.spec.ts`: real-asset and browser checks; existing UI tests updated for separate inspection buttons.

Dependencies added: Three.js 0.187.0, React Three Fiber 9.8.2, Drei 10.7.9, and development types for Three.js. Resolved versions are in package-lock.json. No remote HDR or model service is required.

## Animation and interaction

A normalized timeline advances using elapsed frame time for approximately 1.55 seconds. Phase offsets and smoothstep interpolate each root from its captured origin, so reversing midway traverses the same path. At zero, positions exactly equal their originals. Quaternions/scales are preserved. Camera framing accounts for both assembled and exploded bounds, and Reset View restores the chosen state's presentation.

Open **Inspect 3D +** on a homepage card. Drag rotates, wheel/pinch zooms, and the focused canvas supports arrow keys and plus/minus. Disassemble reveals parts; click geometry or choose an assembly from the accessible select control. Selection uses private materials to highlight the chosen node/subtree and dim unrelated parts. Labels derive from actual node names/extras, without commercial performance claims. Clear selection restores the full view. The arrow still opens the existing configuration route.

The modal traps focus using the native dialog, closes on Escape, and restores the triggering button. Reduced motion switches assembly states immediately and suppresses automatic pointer motion. Loading and WebGL/model errors show text rather than a silent empty rectangle.

## Performance and verification limits

3D code is a separate lazy chunk (~290 KB gzip); GLBs are cached, and offscreen canvases unmount. Geometry is shared across independent scene clones; mutable materials are private and disposed on teardown. DPR is capped at 1.5. Frames are requested for motion or interaction and stop at rest; automatic animation pauses while the tab is hidden. Background cards do not track the pointer under the open lab.

The source models contain hundreds of meshes; geometry merging, instancing and mesh compression are not applied because preserving selectable original components is the priority. The build reports a large lazy 3D chunk warning. Performance on physical MacBook Air M2, Windows, high-refresh displays, Safari and Firefox has not been benchmarked. Real multitouch pinch was not tested. Studio reflections are rendered; dynamic contact shadows are not enabled.

Validation: TypeScript and production build; 22 unit/UI/model tests including ten assembly/reversal cycles per real model and independent scene/material instances; Chromium scenarios for real model loading, all devices' assembly/disassembly, dropdown part selection, reset, Escape/focus, intermediate reversal, keyboard camera movement, existing routes and responsive widths. Desktop exploded views and mobile inspector screenshots are captured in outputs. Pointer drag/wheel actions are exercised; visual screenshots do not constitute hardware performance measurements. No lint script is configured.
