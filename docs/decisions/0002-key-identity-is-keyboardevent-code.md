# 0002 — Key identity is `KeyboardEvent.code`; no Swift config compatibility

**Status:** accepted (2026-10-16)

## Context

The Swift version identifies keys by macOS virtual key codes and persists bindings in its own text
format. Staying compatible would mean shipping a macOS key code table into every host, including
web pages that never run on macOS, and freezing the text grammar to the Swift one. No app shares a
config file between the Swift and JS versions.

## Decision

Keys are identified by `KeyboardEvent.code` (the physical key). There is no macOS key code table
in the JS packages and no compatibility with the Swift version's files. The text grammar is free
to change: steps are space-separated, modifiers are `ctrl`, `alt`, `shift`, `meta` plus the
parse-only `mod`, and key tokens are derived from `code`. The Swift code and its tests remain the
behavioural spec; behaviour is ported, AppKit mechanics are not.

## Consequences

- Matching is by physical key, so a binding works regardless of the active layout; labels use a
  layout map only for display.
- Bindings on keys that exist only on ISO or JIS keyboards are flagged as `layoutExclusiveKey`
  conflicts, since they are unreachable on other hardware.
- The Tauri plugin still needs a code-to-virtual-key table on the Rust side for macOS layout
  lookup and system shortcuts (`packages/tauri/src/keycodes.rs`); it stays inside the plugin.
- Users moving from a Swift app to a JS app cannot carry their bindings over.
