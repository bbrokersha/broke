# Dependencies

The retained React/Vite frontend uses pinned versions from the previous verified iteration. All `@tauri-apps/*` packages were removed, and `package-lock.json` was regenerated. npm reported zero known vulnerabilities during this conversion. No new production packages were added.

React, Vite, Tailwind, Radix Slot, Zustand, Motion, clsx and tailwind-merge are MIT licensed. TypeScript and class-variance-authority use Apache-2.0; Lucide uses ISC. The source-owned Button follows the MIT-licensed shadcn/ui pattern (notice retained). Tests use Vitest/Testing Library/jsdom (MIT) and Playwright (Apache-2.0). Exact resolved versions are in package-lock.json.

No native Rust, HID library, Windows API, updater, shell, opener, tray or installer dependency is required by this website.
