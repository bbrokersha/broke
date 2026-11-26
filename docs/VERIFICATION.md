# Current verification

For the current release boundaries see [RELEASE_STATUS.md](RELEASE_STATUS.md), and exact checks/failures/results in [WORK_LOG.md](WORK_LOG.md). Reproduce the latest suite with `npm run check` and `npm run test:e2e:production`. CI uses the production suite as well. Hardware mocks never count as physical verification.

Current local archives: `outputs/broke-source.zip` and `outputs/broke-dist.zip`. Older archive names below belong to historical iterations.

Current 2026-11-22 checks: TypeScript/production build PASS, 89 unit/integration tests PASS, all 17 production browser scenarios PASS in one run (2.0 min), formatting PASS. Includes MAYA X settings and Stop/late-open/late-reply/back recovery with mock hardware. Mobile waiting controls visually reviewed. Physical MAYA X/K3 Pro writes remain unverified.

Rebuild local archives with `npm run package` (Python 3.9+ standard library). ZIP integrity is checked before replacing deliverables; SHA-256 hashes are recorded in `outputs/broke-archives.json`. No publication is performed.

# Verification history

Date: 2026-11-16.

The dashboard was replaced by a single category chooser: Headphones, Mouse and Keyboard. Sidebar, tabs, statistics, settings and demo entry points were removed. Each category opens a compact real-device picker within the same page.

- Production TypeScript/Vite build passed.
- 19 provider and React UI tests passed, covering category filtering, discovery on selection, session-only selection, empty/error states, disconnected-device selection and keyboard focus restoration.
- Playwright browser scenario passed for all three categories, Escape/back navigation and focus restoration, normal-motion hover/transition behavior, and absence of browser runtime errors.
- Responsive overflow checks passed at 320, 390, 768 and 1440 pixels. A tablet illustration overflow found during development was fixed by centering sculptures independently of their unscaled dimensions.
- Desktop, mobile and selected-device screenshots were captured and visually inspected. The implementation honors reduced-motion preferences.
- Formatting check passed.

Physical hardware was not accessed or tested. Browser providers are covered with test doubles. No permission prompt was approved, microphone recording started or HID report sent. Selection does not change physical settings or system audio routing. No external deployment occurred.

## Local outputs

- `outputs/gearflow-web-source.zip`: source excluding dependencies, generated builds and temporary files.
- `outputs/gearflow-web-dist.zip`: deployable static website with index.html at the archive root.
- `outputs/gearflow-minimal-desktop.png`: main chooser.
- `outputs/gearflow-minimal-mobile.png`: mobile chooser.
- `outputs/gearflow-minimal-selection.png`: device picker.

The existing user-started Vite server at http://127.0.0.1:5173 was reused for verification and left running. No background service was installed. Start the site with `npm run dev`, or preview the production build with `npm run preview`.
