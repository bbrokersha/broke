# Contributing

GearFlow is now a static browser application. Keep browser providers isolated from the UI, and keep demo fixtures out of real discovery. Run `npm run check`, `npm run format:check` and the browser smoke test before submitting changes.

New physical controls require primary protocol documentation, exact model support, strict input validation, read-back and real hardware verification. Browser permission is not evidence of feature support. Never send speculative HID reports or record user input. Retain the no-account, no-telemetry and no-backend architecture.

Do not commit node_modules, generated builds, local preferences, device identifiers, test artifacts or credentials. Publishing is a separate user-authorized step; this checkout does not contain a hosting account or cloud integration.
