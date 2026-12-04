# 0007 — ESM-only bundles, resolved through `dist/` in the workspace

**Status:** accepted (2026-10-19)

## Context

The packages target current browsers, webviews and Node 24+. Shipping CommonJS as well doubles
the build matrix and invites dual-package hazards. Inside the workspace, packages can either import
each other's sources through path aliases or import what they will actually publish.

## Decision

tsdown bundles each package to `dist/`, ESM only, ES2023, with `sideEffects: false`. Workspace
packages resolve each other through `dist/`, as consumers will. `pnpm dev` builds once, then runs
`tsdown --watch --no-clean` per package beside each playground's Vite server, which reloads on
`dist` changes.

## Consequences

- Tests and type checks exercise the published entry points; `check-package` adds publint, attw
  and a README example run against the packed tarball.
- A package that another imports must be rebuilt before that one's `type-check` or `test` sees the
  change; `check-all` builds first.
