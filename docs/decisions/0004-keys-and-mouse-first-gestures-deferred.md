# 0004 — Keys and mouse buttons in v1; gestures deferred

**Status:** accepted (2026-10-16)

## Context

The Swift version also binds scroll, pinch, rotate, smart magnify and continuous shortcuts. Each
needs its own input source and matching rules, and the webview exposes them differently from
AppKit.

## Decision

v1 supports keyboard keys and mouse buttons (web numbering, buttons 0-4 routed). Scroll, pinch,
rotate, smart magnify and continuous shortcuts are deferred. The types leave room for them: a
step's input is a tagged union (`{ type: 'key', code } | { type: 'mouse', button }`) that can gain
more variants.

## Consequences

- Global hotkeys and menu accelerators stay single-step key shortcuts; mouse shortcuts are local
  only.
- Adding gestures means new `StepInput` variants, grammar tokens, `dom` listeners and recorder
  rules.
