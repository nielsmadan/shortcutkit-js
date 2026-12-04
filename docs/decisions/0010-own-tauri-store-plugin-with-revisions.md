# 0010 — Own Tauri plugin for the state file, with revisions

**Status:** accepted (2026-11-01)

## Context

Every window of a Tauri app runs its own registry, and all of them share one state file. The
ready-made option, `tauri-plugin-store`, writes non-atomically and has no revisions, so a crash can
leave a torn file and a window cannot tell whether a change notification is older than what it
already has. An async store can also miss another window's write that lands while its own save is
in flight, or between `load()` and subscribing.

## Decision

`tauri-plugin-shortcutkit` owns the file. Rust reads it, writes it atomically (temp file, fsync,
rename) and keeps an in-memory revision per file; it serializes writes under one lock and, under
that lock, emits a nudge carrying only the file name and revision. The JS store has one delivery
pump (a pure state machine) that re-reads through `load_state` and never reports a state at or
below the highest revision it loaded, saved or delivered. It defers while its own save is in
flight and probes once after subscribing. Migrations stay in JS: the first registry to load
migrates and writes back.

## Consequences

- No change to core's store interface was needed; `tauriStore` is a `SyncedShortcutStore` like
  the localStorage one.
- Last writer wins for the whole state.
- The plugin does not watch the file, so edits from outside the app reach only windows that load
  afterwards.
- The adopter registers one more plugin and grants its permissions.
