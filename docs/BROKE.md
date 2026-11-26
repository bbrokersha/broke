# BROKE redesign — 2026-11-17

Existing React/Vite architecture and browser providers retained. BROKE replaces the visible brand, logo, favicon, metadata and documentation. Repository paths, remote settings and legacy storage identifiers are preserved.

IBM Plex Mono in weights 400, 500 and 600 is self-hosted in public/fonts with its SIL Open Font License from Google Fonts. No runtime font requests and no new npm dependencies. English interface uses Latin glyphs; non-Latin device names fall back to system monospace when needed.

PixelText provides individually sprung glyphs and stepped reconstruction masks. DeviceChoice uses different spring constants for suspended headphones, precise mouse motion and rigid keyboard motion. Pointer proximity coordinates device tilt, label movement, arrow position and line contrast. Motion shared layout IDs connect the category illustration to its destination. URL fragments support browser back/forward and direct category links.

The original input echo interaction turns keyboard navigation into a brief mechanical wave through the illustrated keycaps. It responds only to Tab, never captures typed content, and preserves normal focus navigation. Touch retains direct selection and mechanical press feedback without emulating cursor hover.

Reduced motion disables character physics, input echo, proximity and shared layout movement. Existing keyboard selection, Escape, focus return, provider error messages and session-only device selection remain available.

Changed: App.tsx, DeviceChoice.tsx, new PixelText.tsx, globals.css, index.html, favicon.svg, fonts, UI/browser tests and brand documentation.

Verified: production build and type checking, 19 unit/UI tests, Chromium browser scenario including category navigation and widths 320/390/768/1440. Screenshots reviewed for desktop and mobile. No lint script exists. Safari, Firefox, physical hardware and high-refresh-rate hardware were not tested. The reconstruction uses stepped geometric glyph masks, not particle simulation.

## Typography and industrial visuals update

Pixelify font removed. IBM Plex Mono is self-hosted with its OFL license. Original articulated CSS illustrations now use a suspended headphone band and satin metal cups, a split-shell mouse with thumb detail, and a machined compact keyboard chassis. No external image dependencies. Custom segmented SVG navigation indicators replace library arrows. Caption sizing and spacing adjusted for narrow cards. Existing physics, transitions, keyboard navigation and reduced motion retained. Production build, type checks, 19 tests and Chromium responsive/navigation scenario passed. Desktop/mobile screenshots reviewed. No lint script exists; Safari and Windows rendering were not tested.
