# Command palette

How the palette is split across the packages, the rules its controller keeps, and where it
differs from the Swift `ShortcutKitCommands` module, which is its behavioural spec. Usage is in the
package READMEs: [core](../packages/core/README.md), [dom](../packages/dom/README.md) and
[react](../packages/react/README.md).

- [Layers](#layers)
- [Behaviour](#behaviour)
- [Differences from Swift](#differences-from-swift)
- [Accepted limits](#accepted-limits)

## Layers

- `core` holds the command model, the filter and `CommandCatalog` (`createCommandCatalog`), which
  merges the registry's commands with registered sources. It is named so as not to collide with
  React's `<CommandPalette>`. No DOM.
- `dom`'s `createCommandPaletteController`, behind `subscribe`/`getSnapshot`, owns the session,
  keys, the `<dialog>`, focus, the registry suspension and the held-key guard. It is modelled on
  the recorder, including re-checking session identity after every call into foreign code
  (`showModal`, `focus`, `dialog.close`, subscribers, `onOpenChange`).
- `react` renders: `useCommandPalette` binds the controller, `<CommandPalette>` is its markup and
  `useCommandSource` adds sources for a component's lifetime.

## Behaviour

Why: [0013](decisions/0013-palette-runs-commands-after-closing.md).

- An in-page modal `<dialog>` (`showModal()`) only, unstyled like `<ShortcutRecorder>`: class names
  and `data-*` attributes, with a starter stylesheet in the react README. The status live region
  is visually hidden with an inline style, because it is accessibility, not appearance.
- There is no built-in trigger. The app binds its own action with `includeInPalette: false` and
  opens the palette from its handler.
- While open, the registry is suspended, so in-page shortcuts do not fire. Global hotkeys and menu
  accelerators bypass `suspend()`, as in Swift; that is documented, not fixed. Keys still held at
  close go to the recorder's post-session guard, so a held Enter's repeats reach neither the page
  nor the registry.
- Executing closes the session and the dialog, restores focus to the opener, calls
  `onOpenChange(false)` and only then runs the command in `setTimeout(0)`. A focus-scoped context
  deactivates when the dialog input takes focus and reactivates only when focus returns; React
  flushes a discrete focus update and its passive effects before a macrotask, so the command finds
  the context active again. A command may also open another dialog or the palette itself without
  Swift's pending-intent-in-`onDismiss` pattern. Once accepted a command always runs: `destroy()`
  and an unmount do not cancel it, because `{open && <CommandPalette/>}` unmounts right after
  `onOpenChange(false)`. A registry command re-checks the live `activeBindings()` when it runs and
  warns, naming the action and context, instead of dropping silently.
- Registry commands list every global context, the contexts active when the palette opened
  (pinned) and any active now. Without the pin, focus-scoped contexts would leave the list as soon
  as the input takes focus. Binding changes while open still show.
- A bad source is skipped, not fatal. `addSource` throws on an empty or duplicate source id, a
  static error. At `commands()` a source that throws, returns a non-list or yields an empty or
  duplicate command id is skipped and warned about once per distinct message, because a provider
  receives arbitrary typed text and Swift's precondition would brick the palette. Command keys are
  opaque JSON containing the source id, so source ids must be unique among mounted sources.
- Ctrl+J and Ctrl+K navigate on macOS only (a Swift convention); elsewhere Ctrl+K is the usual
  trigger, and its repeats would otherwise move the selection. Keys come from the pure decoder
  `paletteKeyAction`; a repeated Enter or Escape is consumed and does nothing.
- `close()` runs `dialog.close()` and the focus restore only if no new session started during the
  publish, so a subscriber that reopens the palette keeps its dialog; `onOpenChange(false)` always
  runs. `destroy()` resets the snapshot without notifying and leaves the controller usable: the
  StrictMode simulated unmount reuses the memoized controller, and a stale `open: true` would block
  the next open.
- The React hook forwards the controller's `onOpenChange(v)` only when `v` differs from the `open`
  prop. The controller reports every transition, including ones the parent drove; the controlled
  contract reports user-initiated changes only.
- Hover selection uses `pointermove` (touch ignored), not `mouseenter`, so a list scrolling under
  a still pointer does not move the selection. The backdrop closes the palette only when both the
  `pointerdown` and the `click` land outside the dialog's rect, so padding clicks and drag-selects
  out of the input do not.

## Differences from Swift

Why: [0014](decisions/0014-palette-deviations-from-shortcutkitcommands.md).

- No floating panel and no appearance API; the AppKit panel becomes the in-page dialog.
- Added: hover selects a row, and the matched characters of the display name are highlighted.
- Providers are synchronous, `(query) => definitions`, with `catalog.invalidate()` announcing a
  change, instead of async.
- The execution order above; Swift runs the command, then dismisses.

## Accepted limits

- The second press of a double-click on a row lands on whatever is under the closed palette. The
  executing click is consumed; guarding the second needs a press guard that holds until the next
  `pointerup`, where the shared rule disarms on the next `mousedown`.
- The react option-id map only grows, one entry per distinct command key shown in a mounted
  palette.
- Swapping the catalog while the palette is open records the post-close focus as the new opener.
- The controller's guard target is the dialog's window and cannot be injected.
- `sameCommandMatches` compares what a renderer shows (key, name, subtitle, shortcut, highlight),
  so `results` in a snapshot are display data: a change to `keywords`, `score` or `execute` alone
  does not publish. Run rows through `execute(key)`, which resolves the key against a fresh
  refresh, never through `command.execute`.
- The memoised react rows help only when the results array is unchanged (selection moves,
  keystrokes before the debounce fires): `filterCommands` builds new match objects on every run.
