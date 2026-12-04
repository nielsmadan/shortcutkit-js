# 0012 — Third-party code is read, not depended on; copies carry notices

**Status:** accepted (2026-10-30)

## Context

TanStack Hotkeys (MIT) solves several of the same browser problems, such as held-key repeats after
recording and AltGr detection. Depending on it would pull in its own model of shortcuts; copying
freely would blur licensing.

## Decision

TanStack Hotkeys is not a dependency. Re-implement what is simple after reading it; copy code only
where it is hard to get right or full of gotchas, and adapt it to this repo's conventions. Each
such file starts with
`// Portions adapted from TanStack Hotkeys (MIT); see THIRD_PARTY_NOTICES.md` and is listed, with
the upstream file it derives from, in its package's `THIRD_PARTY_NOTICES.md`, which carries the
full licence text and copyright line and is in the package's `files`. Ideas alone need no notice.
The same rule covers other sources.

## Consequences

- Adapted today: `packages/dom/src/recording-guard.ts` and `packages/dom/src/altgraph.ts` (TanStack
  Hotkeys), and `packages/tauri/src/keycodes.rs` (the mac column of Chromium's
  `ui/events/keycodes/dom/dom_code_data.inc`, BSD-3-Clause, credited with
  `// Portions adapted from Chromium (BSD-3-Clause); see THIRD_PARTY_NOTICES.md`).
- Upstream fixes are not picked up automatically.
