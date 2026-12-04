# 0006 — Publish as `@shortcutkit/*` and `tauri-plugin-shortcutkit`

**Status:** accepted (2026-10-16)

## Context

The library ships as several npm packages and one Rust crate. The unscoped npm name `shortcutkit`
belongs to another maintainer (checked with `npm view shortcutkit` on
2026-12-04: version 3.2.0, repository `github.com/frontboat/shortcutkit`).

## Decision

npm packages use the `@shortcutkit` scope: `@shortcutkit/core`, `@shortcutkit/dom`,
`@shortcutkit/react` and `@shortcutkit/tauri`. The Rust crate follows Tauri's plugin naming:
`tauri-plugin-shortcutkit`, registered as plugin `shortcutkit`.

## Consequences

- The four npm packages are published together at the same version, since they are peers of each
  other.
- The Tauri npm package and the crate live in one directory and are versioned together.
