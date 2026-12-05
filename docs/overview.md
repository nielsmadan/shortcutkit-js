# Docs overview

ShortcutKit JS is a TypeScript port of the Swift ShortcutKit and ShortcutField packages. Build
commands, layout and coding rules are in [`AGENTS.md`](../AGENTS.md); usage of each package is in
its README.

Open work is tracked as tasks in the cadet project **`shortcutkit-js`**, not in these docs.

## Which doc

- [architecture.md](architecture.md): how the packages depend on each other, where a host plugs
  into core, how state is persisted and synced across windows, and the React adapter's contract.
- [input.md](input.md): how a key, mouse or global hotkey press becomes an action; consuming; the
  recorder, its post-session guard and AltGr.
- [tauri-plugin.md](tauri-plugin.md): the Tauri plugin's Rust/TS split, commands and
  permissions, the state file and its revisions, global hotkeys and their threading rule.
- [command-palette.md](command-palette.md): the palette's split across core, dom and react, the
  rules its controller keeps, and where it differs from Swift ShortcutKitCommands.
- [reference/tauri-webview-input.md](reference/tauri-webview-input.md): how WKWebView actually
  delivers keys, menu accelerators, dead keys and gestures, as verified by the input spike.
- [Decisions](#decisions): why things are the way they are.
- Package usage: [core](../packages/core/README.md), [dom](../packages/dom/README.md),
  [react](../packages/react/README.md), [tauri](../packages/tauri/README.md). Running the examples,
  the Tauri smoke run and its manual checklist: the READMEs under [`examples/`](../examples).

## Decisions

Append-only: a replaced decision gets a new ADR and its status line points to it.

- [0001](decisions/0001-tauri-first-host-neutral-core.md) Tauri is the first host; core stays
  host-neutral
- [0002](decisions/0002-key-identity-is-keyboardevent-code.md) Key identity is
  `KeyboardEvent.code`; no Swift config compatibility
- [0003](decisions/0003-json-state-lossless-toml-deferred.md) Persist state as JSON; lossless TOML
  deferred
- [0004](decisions/0004-keys-and-mouse-first-gestures-deferred.md) Keys and mouse buttons in v1;
  gestures deferred
- [0005](decisions/0005-framework-neutral-stores-react-first.md) React first, on
  framework-neutral stores
- [0006](decisions/0006-scoped-npm-packages.md) Publish as `@shortcutkit/*` and
  `tauri-plugin-shortcutkit`
- [0007](decisions/0007-esm-only-bundles-resolved-through-dist.md) ESM-only bundles, resolved
  through `dist/` in the workspace
- [0008](decisions/0008-recorder-pauses-matching-through-suspend.md) The recorder pauses matching
  through `registry.suspend()`
- [0009](decisions/0009-recorder-deviations-from-shortcutfield.md) Recorder deviations from Swift
  ShortcutField
- [0010](decisions/0010-own-tauri-store-plugin-with-revisions.md) Own Tauri plugin for the state
  file, with revisions
- [0011](decisions/0011-global-hotkeys-through-global-shortcut-plugin.md) Global hotkeys through
  `tauri-plugin-global-shortcut`, with one owner window
- [0012](decisions/0012-third-party-code-is-read-not-depended-on.md) Third-party code is read, not
  depended on; copies carry notices
- [0013](decisions/0013-palette-runs-commands-after-closing.md) The palette runs a command after
  closing, with contexts pinned at open
- [0014](decisions/0014-palette-deviations-from-shortcutkitcommands.md) Command palette deviations
  from Swift ShortcutKitCommands
