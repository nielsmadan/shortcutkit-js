# 0008 — The recorder pauses matching through `registry.suspend()`

**Status:** accepted (2026-10-30)

## Context

While a shortcut is being recorded, its keys must not fire existing bindings. The obvious approach
is for the recorder to claim events before `attachInput` sees them (prevent them in an earlier
capture listener, which `attachInput` then skips). But a recorder usually mounts after
`attachInput` is attached, and listeners on the same target and phase run in registration order,
so its listeners would run too late.

## Decision

Core has a matching pause: `suspend(filter?)` returns an idempotent release, and suspensions stack.
A recording session takes an unfiltered suspension, which makes `handleInput` ignore every input
and resets sequences in progress when the first one is taken. The post-session guard takes a
filtered suspension that ignores only repeat keydowns of keys still held, and resets nothing.
`dispatch` and `dispatchGlobal` are not affected, as Swift pauses only its event dispatcher.

## Consequences

- Recording works regardless of mount order, and a `g` typed before a recording cannot complete
  `g g` after it.
- Global hotkeys are not covered by `suspend()`; the Tauri adapter pauses them separately through
  `dom`'s `recordingStatus` ([0011](0011-global-hotkeys-through-global-shortcut-plugin.md)).
- The recorder still has to consume events itself so the page does not act on them.
