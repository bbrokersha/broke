# BROKE — working instructions

Read docs/DEVELOPMENT_PLAN.md and the latest entry in docs/WORK_LOG.md before continuing functional development.

- Work in the ordered stages in the plan. Finish and verify a useful vertical slice before advancing. Update statuses honestly; do not mark a whole roadmap complete after one stage.
- Preserve the browser website, three device choices, monochrome design, persistent 3D models, disabled zoom and the desktop split configuration view (opened model large and edge-cropped on the fixed left half, technical panel on the right; single column below 901px). Do not reintroduce a desktop app or dashboard tabs.
- Implement actual behavior behind every active control. Separate browser-page functions, verified hardware functions and unavailable functions. Never call a saved preference an applied hardware setting.
- Identify hardware support by verified model/protocol, not product-name guesses. Do not send speculative HID commands. No automatic device permission prompts.
- Technical checks are mandatory after meaningful changes: TypeScript + production build, relevant unit/integration tests, affected browser flows and visual review. For model/animation changes also test hover/open/back/direct URLs, mobile, scroll, reduced motion and reversible geometry. Tests must check observable effects (e.g. actual normalized component travel), not just animation state values.
- Record each stage in docs/WORK_LOG.md: request, files, implementation, exact commands/results, failures and fixes, limitations, next step. Never label mocked or automated checks as physical hardware verification. Do not save raw user keystrokes, device identifiers or private content in logs.
- Keep new dependencies justified. Reuse existing libraries. Local-only development remains the default; no publication or external messages are implied.
- Give concise Russian progress updates. If a hardware-specific stage needs unavailable equipment or protocol documentation, record the blocker and continue independent work; never replace it with fake sliders.
