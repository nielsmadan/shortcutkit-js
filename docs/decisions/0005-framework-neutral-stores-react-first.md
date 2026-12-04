# 0005 — React first, on framework-neutral stores

**Status:** accepted (2026-10-16)

## Context

The settings UI, the recorder field and the hint display need a UI framework. The first adopter
uses React, but tying registry or recorder logic to React would force a rewrite for any other
framework.

## Decision

React is the first UI adapter. All state lives in framework-neutral stores exposed as
`subscribe` / `getSnapshot`: the registry snapshot in `core`, and the recorder controller,
`recordingStatus` and the keyboard layout provider in `dom`. `@shortcutkit/react` only binds them
with `useSyncExternalStore` and renders components.

## Consequences

- Another framework adapter adds bindings and components only.
- The recorder's rules are tested once, in `dom`, without React.
- Snapshots must be immutable and change identity only on publish, or `useSyncExternalStore`
  loops.
