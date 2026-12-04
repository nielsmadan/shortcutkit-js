# 0003 — Persist state as JSON; lossless TOML deferred

**Status:** accepted (2026-10-16)

## Context

The Swift version persists to a TOML file it round-trips losslessly. Porting that means a TOML
parser and a format-preserving writer in JS. The first host, Tauri, can write a file from Rust; web pages have only
`localStorage`.

## Decision

v1 stores `RawState` as JSON: overrides as canonical shortcut strings keyed by context and action
id, plus hint preferences. In Tauri it is a JSON file in the app config directory, written
atomically by the Rust plugin; on the web it is a `localStorage` key. Lossless TOML persistence is
not ported for v1, and the Swift TOML persistence tests were left out of the ported suites.

## Consequences

- `RawState` is plain JSON, so custom migrations edit strings and any store can hold it.
- The Tauri plugin rewrites the whole file, pretty-printed, on every save; hand-made formatting is
  not kept.
- A human-edited format can be added later as a new store without changing core.
