# Project Rules
- Spec source of truth: @dzire-telemetry-prd.md (Phase 1 & Phase 2 only).
- Incremental continuation: Inspect existing files in your assigned directory BEFORE writing. Keep working code intact; only create missing files or fix broken/incomplete implementations.
- Strict directory ownership:
  - db-builder -> scripts/ and android-app/app/src/main/assets/
  - android-dev -> android-app/ (excluding assets/*.db)
  - web-dev -> web-dashboard/