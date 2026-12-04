# 0001 — Tauri is the first host; core stays host-neutral

**Status:** accepted (2026-10-16)

## Context

ShortcutKit JS ports the Swift ShortcutKit and ShortcutField packages, which are tied to AppKit.
The first adopter is a Tauri app, but the same shortcut model is useful in Electron apps and plain
web pages. Building straight against Tauri would be fastest and would make the other hosts a
rewrite.

## Decision

Tauri is the first host to be built and tested. `@shortcutkit/core` has no DOM, Node or host APIs
and uses only `setTimeout`, `clearTimeout` and `console`. Hosts plug in through seams in core: the
store interface, a keyboard layout function, a system-shortcuts provider, `globalBindings()` /
`dispatchGlobal()` for global hotkeys, and `menuCollisions()` for menu checks. Browser input lives
in `@shortcutkit/dom`, Tauri specifics in `@shortcutkit/tauri` and its Rust crate. Electron and
plain web must remain possible without changes to `core`.

## Consequences

- `core` runs in plain Node tests, and a new host is a new package, not a fork.
- Every host capability needs a seam in core first; a host-specific shortcut feature cannot be
  added to `core` directly.
- The hosts built so far are plain web (the playgrounds) and Tauri; the Electron path is unproven.
