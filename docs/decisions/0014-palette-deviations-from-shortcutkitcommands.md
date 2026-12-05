# 0014 — Command palette deviations from Swift ShortcutKitCommands

**Status:** accepted (2026-12-05)

## Context

Swift `ShortcutKitCommands` is the behavioural spec for the palette. Its sheet and floating
`NSPanel`, its appearance API and its async providers belong to AppKit, and a web palette is
expected to show what matched and follow the pointer.

## Decision

The palette follows ShortcutKitCommands except:

- **An in-page modal `<dialog>` only**, no floating window, and **unstyled** like
  `<ShortcutRecorder>`: class names and `data-*` attributes instead of an appearance API.
- **Hover selects a row** (`pointermove`, touch ignored), and **matched characters of the display
  name are highlighted**.
- **Providers are synchronous**, `(query) => definitions`, with `catalog.invalidate()` announcing a
  change.
- **A bad source is skipped and warned about** instead of Swift's precondition, because a
  provider receives arbitrary typed text.
- **Ctrl+J and Ctrl+K navigate on macOS only**; elsewhere Ctrl+K is the usual trigger.
- **The command runs after the palette closes**; see
  [0013](0013-palette-runs-commands-after-closing.md).

## Consequences

- Apps style the palette themselves; the react README has a starter stylesheet.
- A Tauri floating, always-on-top palette window, async providers, most-recently-used ordering and
  grouping are open work.
