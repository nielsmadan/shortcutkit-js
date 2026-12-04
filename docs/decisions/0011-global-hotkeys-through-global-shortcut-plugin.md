# 0011 — Global hotkeys through `tauri-plugin-global-shortcut`, with one owner window

**Status:** accepted (2026-11-01)

## Context

Global contexts need system-wide hotkeys. The `global-hotkey` crate could be used directly, but its
event handler is process-global, so it would fight an adopter who also uses
`tauri-plugin-global-shortcut`. Several windows each run a registry with the same global bindings,
but a hotkey must fire once. And a hotkey being recorded must not fire.

## Decision

Register hotkeys through `tauri-plugin-global-shortcut`'s Rust API (`GlobalShortcutExt`); the
adopter registers both plugins. The plugin registers and unregisters only its own shortcuts and
reports a key the adopter already holds as failed. Of the windows that attach, the first owns the
hotkeys and receives presses; on its detach, page load or window destroy the next in attach order
takes over. While any attachment reports recording (from `dom`'s `recordingStatus`), every hotkey
of ours is unregistered. A bare global hotkey is allowed only for `F1`-`F24`. Only `on_shortcut`
and `unregister` (plus the read-only `is_registered`) are called, from the main thread, under the
threading rule in `docs/tauri-plugin.md`.

## Consequences

- Adopter shortcuts and ShortcutKit's coexist; a catch-all `with_handler` callback in the adopter's
  app also sees ShortcutKit's presses and must filter them.
- Every window that renders a recorder must attach, or recording in it will not pause hotkeys.
- The milliseconds between a recording starting and the unregister are accepted.
- Swift also pauses global hotkeys while a menu is being tracked; this adapter does not.
