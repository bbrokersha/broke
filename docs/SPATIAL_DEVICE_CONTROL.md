# BROKE — Hardware That Responds

The manual Hardware Lab has been removed from the user-facing experience. Original GLBs, component hierarchies, explosion metadata, deterministic transform helpers and their regression tests are retained.

## Persistent presentation

`PersistentDevices.tsx` owns one stable viewer per device. Homepage card slots and the configuration model slot provide measured document-space bounds. Motion interpolates the same viewer's position and dimensions over 780 ms; it does not swap the selected canvas or clone a new visible model for navigation. Absolute document positioning keeps the presentation attached during native scrolling without an animated scroll-follow delay. Resize updates remeasure layout bounds. Direct category hashes initialize directly at the configuration slot. Other viewers become noninteractive and lose prominence during selection, but their cached model instances remain available for return.

The configuration panel reveals through a geometric horizontal mask. The original provider-driven device picker remains intact. No DPI, RGB, equalizer, macro or other unsupported hardware writes were added. On small screens the model is above the available-device controls.

## Automatic mechanics

Pointer distance, including a margin outside the visual, drives rotation and a restrained fraction of the existing part offsets. Headphones use 6.5%, mouse 5%, keyboard 3.2% maximum reveal. Motion derives every position from the captured local origin and uses frame-time exponential convergence. Leaving the field returns exactly to the original transform. These effects animate actual GLB parts, not a CSS image.

The mouse asset supplied since the previous iteration now includes `B02_GROUP_*` nodes and `broke_offset_gltf_m` JSON-string extras. The controller detects and uses these values, labels and order instead of the older explicit mouse configuration. Nested parent/child animation targets remain prohibited.

The selected model retains drag rotation, controlled zoom and keyboard camera access. Camera changes interpolate on forward and reverse layout transitions; reduced motion removes automatic proximity and layout movement. Touch selection is direct; rotation/pinch is restricted to the model region so the surrounding page remains scrollable.

## Main changed components

- `PersistentDevices`: persistent canvas placement and reversible layout targets.
- `DeviceChoice`: original card and arrow, with a presentation slot rather than the former inspector action.
- `DeviceViewer`: automatic mechanical reveal, measured pointer field, stable canvas lifetime and camera changes.
- `model.ts`: inspected updated mouse metadata; original reusable assembly functionality retained.
- `App`: split configuration layout and progressive panel reveal, existing hash routes and browser providers.
- `DeviceInspector`: removed; no Assemble/Disassemble or separate inspection dialog remains.

No new dependencies. On-demand WebGL, cached GLBs and capped pixel density remain. The 3D lazy chunk is approximately 291 KB gzip and still produces Vite's size warning. Performance on physical M2/Windows hardware and Safari/Firefox was not measured.

## Verification

TypeScript, production build and 22 unit/UI/real-GLB tests. Browser coverage exercises proximity reveal for all three devices, DOM identity of the same canvas through selection and return, keyboard rotation, direct category hashes, existing browser history, responsive layouts and absence of manual lab controls. Screenshots are saved as `broke-<device>-control.png` and `broke-control-mobile.png`. Physical device writes and real multitouch gestures are not verified. No lint script is configured.

## Scroll fix and B-02 verification

Viewers use absolute document coordinates (`getBoundingClientRect` plus scroll offsets), with no scroll-driven layout tween. A browser regression checks alignment on the next animation frame after scrolling on both the homepage and configuration view.

The current B-02 asset is 2,577,036 bytes, with 106 nodes, 93 mesh resources and 12 assembly groups. SHA-256: `45365fa2a93a9c514d6b667d2f4f2e23e906d137f7ae7ae9b98096ece641f484`. Its revision is included in the loader URL to invalidate previously cached geometry. The original GLB is not modified.

## Opening animation and compressed delivery

Zoom is disabled in OrbitControls for wheel/pinch input; plus/minus keyboard handling is removed. Drag and arrow-key rotation remain. Selecting a device automatically eases its actual components into a restrained reveal: mouse 16%, headphones 12%, keyboard 8.5% of their configured offsets. Returning eases back to the proximity target. Reduced motion suppresses the automatic opening movement.

The viewer loads content-hashed, Meshopt-compressed GLBs from `public/models/optimized/`, using `src/generated/modelAssets.json`. Original artist assets remain unchanged. `npm run models:optimize` regenerates optimized files and the manifest after asset updates. The script checks exact vertex positions, hierarchy, node transforms and extras after decoding; it does not simplify, join, flatten or quantize geometry.

| Device     | Original bytes | Delivered bytes | Reduction |
| ---------- | -------------: | --------------: | --------: |
| Headphones |      2,043,072 |       1,408,728 |       31% |
| Mouse      |      2,577,036 |       1,744,212 |       32% |
| Keyboard   |      2,419,180 |       1,346,016 |       44% |

Combined model payload decreases from 7.04 MB to 4.50 MB (36%). This measures transferred asset size, not a benchmark of loading time on a particular network. Compression tooling is development-only; the existing Drei loader supplies Meshopt decoding. The test suite now covers both original and compressed GLBs and includes a browser check for automatic opening and disabled zoom.

## Expressive hover and entry choreography

Hover now expands real component offsets more visibly: up to 55% for headphones, 70% for mouse and 45% for keyboard, weighted by pointer distance with a nonlinear falloff. Headphones settle more softly than the mouse; the keyboard response is between them. Leaving the device returns parts to their exact origins.

Opening a configuration route adds a single 1.35-second sine-shaped mechanical reveal pulse, then settles to the restrained configuration pose. It operates on the same persistent model and remains reversible without waiting. A thin structural line introduces the control panel. Reduced motion suppresses both effects. User zoom remains disabled; compressed GLB delivery is unchanged.

B-02 scale correction: the updated mouse geometry is exported in millimetres while `broke_offset_gltf_m` is authored in metres. The loader normalizes the millimetre root before converting offsets to local coordinates. Original and compressed asset tests now check visible world-space shell travel, not just nonzero transforms. Mouse configuration stays on the page centreline, with the controls below; the expanded assembly is recentered and remains 65% open after its entry animation.
