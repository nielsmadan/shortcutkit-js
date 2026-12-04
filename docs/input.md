# Input pipeline

How a DOM event or an OS hotkey press becomes an action, and how recording takes input away from
matching. The adopter-facing behaviour (options, known gaps) is in
[`packages/dom/README.md`](../packages/dom/README.md); this doc covers the mechanism and the
rules behind it.

- [Page input: DOM event to action](#page-input-dom-event-to-action)
- [Matching in core](#matching-in-core)
- [Consuming and the press rule](#consuming-and-the-press-rule)
- [Recorder](#recorder)
- [Post-session guard](#post-session-guard)
- [AltGr](#altgr)
- [Global hotkeys: OS press to action](#global-hotkeys-os-press-to-action)
- [Menu accelerators](#menu-accelerators)

## Page input: DOM event to action

```
keydown / mousedown  (capture phase, on window or options.target)
  -> skip if defaultPrevented
  -> keydown only: bare Enter/Space on a native button -> leave to the button
  -> keyboardInput / mouseInput: DOM event -> ShortcutInput   (IME keydowns dropped here)
  -> registry.handleInput(input) -> 'fired' | 'advanced' | 'ignored'
  -> anything but 'ignored': consume; a consumed mousedown arms the press
```

Entry points, all in `packages/dom/src/`:

- `attachInput` (`input.ts:45`) adds one set of capture-phase listeners. Pre-prevented events are
  skipped, so a listener that wants to claim keys first registers on `window` in the capture phase
  before `attachInput`.
- `keyboardInput` (`input.ts:16`) drops keydowns with `isComposing` or `keyCode === 229`; the
  second check is needed because a dead key's final keydown in WKWebView has `keyCode` 229 but
  `isComposing: false` (see [reference](reference/tauri-webview-input.md)). It sets
  `editingText` from the composed target (`text-input.ts`): `textarea`, text-like `input` types by
  IDL `type`, and `isContentEditable`, minus read-only and disabled fields, through
  `composedPath()[0]` so open shadow roots work.
- `mouseInput` (`input.ts:28`) routes buttons 0-4 with web numbering.
- Bare Enter and Space on a `button` or a button/submit/reset `input` stay with the button for
  native activation (`input.ts:34`); this is how `<ShortcutRecorder>` starts from the keyboard.
  The recorder session itself still captures them.

## Matching in core

`handleInput` (`packages/core/src/registry.ts:413`):

1. A modifier keydown (including CapsLock, NumLock and Fn) returns `ignored` without resetting a
   sequence in progress.
2. If a suspension covers the input, it returns `ignored` and emits the debug outcome
   `{ type: 'suspended' }`.
3. `routeInput` (`packages/core/src/router.ts:91`) consults activations innermost first. The first
   `fired` wins and resets every other matcher, so a partial sequence cannot linger; `advanced`
   lets outer contexts advance in parallel.
4. Each binding has a `SequenceMatcher` (`packages/core/src/matcher.ts:49`) with a step timeout
   (`stepTimeoutMs`, default 1000 ms).

Rules that are easy to miss:

- **Every intermediate step is consumed**, unlike AppKit: `advanced` means "consume".
- **Text fields win the first step** of a shortcut that has no `ctrl` or `meta` (a bare key or
  shift/alt only) while `editingText` is set (`matcher.ts:38`). Escape and F-keys still fire,
  since they type nothing.
- **`allowsKeyRepeat: false`** matches a repeat but does not dispatch it; the event is still
  consumed.
- **A throwing action handler still consumes its event**; `attachInput` rethrows the error
  asynchronously.
- **`suspend(filter?)`** returns an idempotent release, and suspensions stack. Taking the first
  unfiltered one resets every activation's sequence in progress, so a `g` typed before a recording
  cannot complete `g g` after it. A filtered suspension ignores only inputs its filter returns
  `true` for and resets nothing. A release resets nothing. `isSuspended` reports unfiltered
  suspensions only. A throwing filter propagates out of `handleInput`; the only filter is `dom`'s
  guard. `dispatch` and `dispatchGlobal` are not suspended, matching Swift, which pauses only its
  event dispatcher.

## Consuming and the press rule

Consuming means `preventDefault` plus `stopPropagation` (`stopPropagation: false` opts out of the
second), matching Swift, which drops a consumed event.

A prevented `mousedown` does not stop the browser from firing the rest of the press, so a consumed
`mousedown` arms a flag that consumes the following `mouseup`, `click`, `auxclick`, `dblclick` and
`contextmenu`. The flag is cleared by the next `pointerdown` or `mousedown`, and by a non-repeat,
non-modifier `keydown`, even one another listener already prevented. Held modifiers auto-repeat
during a modifier+click, so they must not disarm.

The arm and its listeners live in one helper, `packages/dom/src/press.ts`, shared by
`attachInput`, the recorder session and the post-session guard. Change the rule there.

Known gaps (also listed in the dom README): `keyup` and pointer events of a consumed input still
reach the page, and a script's `element.click()` during an armed press is consumed.

## Recorder

`createShortcutRecorder` (`packages/dom/src/recorder.ts:170`) holds all recording logic behind
`subscribe` / `getSnapshot`; `<ShortcutRecorder>` only renders it. Swift ShortcutField is the
behavioural spec; the deliberate deviations are in
[0009](decisions/0009-recorder-deviations-from-shortcutfield.md).

Session rules:

- `start()` takes an **unfiltered** `registry.suspend()`, cancels any other recorder of the same
  registry (its `onCancel` runs) and focuses the element without scrolling. Recording pauses
  matching this way rather than by claiming events first; see
  [0008](decisions/0008-recorder-pauses-matching-through-suspend.md).
- Capture-phase listeners on `window` (or the `target` option) consume every key press, Tab and
  Enter included; IME keydowns are left to the page.
- Non-modifier keys and mouse presses other than a bare left-click become steps. Repeats, modifier
  keys and codes `isBindableKeyCode` rejects record nothing. Bare Escape cancels; bare Backspace or
  Delete before the first step clears; modified ones are steps.
- A session finalizes on the idle timeout (default `stepTimeoutMs`), a bare left-click (consumed
  with its press inside the element, passed through outside it), focus leaving the element,
  window blur, a hidden page or `pagehide`. No steps is a cancel. A `validate` message or throw is
  a rejection with no commit.
- **Ending order** (`recorder.ts:184`): tear down listeners, release the suspension, start the
  guard, publish, then run the callback. So a callback may start another recorder, call
  `setShortcuts` or throw.
- Window blur is detected by a bubble-phase listener on the window that checks
  `eventPhase === AT_TARGET` (`packages/dom/src/listeners.ts:52`).
- Global scope: `<ShortcutRecorder scope="global">` rejects multi-step and mouse shortcuts through
  core's `unsupportedInScope`, before the adopter's `validate`, and shows the
  `describeUnsupported` text. Clashes with other actions are not rejected while recording; they
  appear in the registry's conflicts after saving.
- Inside a shadow root `relatedTarget` is retargeted to the host, so focus moving between
  descendants of a multi-element recorder finalizes. Every shipped recorder is a single button.

## Post-session guard

Keys still held when a session ends would auto-repeat into the registry once the suspension is
lifted and fire the shortcut just recorded. `guardHeldInput`
(`packages/dom/src/recording-guard.ts:58`) takes over the session's held codes and armed press,
owned by no recorder, so `destroy()` and unmounting do not cut it short. It:

- takes a **filtered** suspension that ignores only repeat keydowns of held codes, so fresh presses
  still match and no sequence the user has started is cancelled;
- consumes the held codes' `keyup`s, and unmarks a code on a fresh press of it;
- consumes the armed press's follow-ups by the shared press rule;
- clears every held code on a modifier `keyup`, because macOS drops the main key's `keyup` while
  Command is held;
- ends when nothing is held or armed, on window blur, on a hidden page or on `pagehide`.

Modifiers and lock keys are never held.

## AltGr

Off macOS, AltGr reports Ctrl+Alt. `altGraphUse` (`packages/dom/src/altgraph.ts:22`) decides per
keydown while recording:

- A key typed with AltGr is rejected with `{ reason: 'altGraph' }` instead of being recorded as
  Ctrl+Alt, which would fire while typing that character.
- On Windows, AltGr on a key that types nothing new (AltGr+Home) records as `ctrl+alt`.
- On macOS `AltGraph` is ignored: WebKit reports it for Option on some layouts, where Option is a
  plain Alt.
- After `dismissRejection()` the next AltGr character is reported again.

Matching in `attachInput` does not do this, so `ctrl+alt+<key>` bindings still fire while typing
AltGr characters on Windows and Linux.

## Global hotkeys: OS press to action

```
OS hotkey
  -> tauri-plugin-global-shortcut on_shortcut handler (Rust, key down only)
  -> Routing: dropped while paused; else shortcut id -> binding ids of the owner
  -> emit_to(owner webview, "shortcutkit://global-pressed", { attachment, id })
  -> attachGlobalHotkeys listener: ignore unless attachment is its own
  -> registry.dispatchGlobal({ contextId, actionId }) -> setGlobalHandler handler
```

Ownership, pause and the threading rule are in
[tauri-plugin.md](tauri-plugin.md#global-hotkeys). Recording pauses global hotkeys through `dom`'s
`recordingStatus`, not through `suspend()`, because `suspend()` does not cover `dispatchGlobal`.

## Menu accelerators

In WKWebView a menu accelerator reaches the page first: the capture-phase `keydown` fires, then the
menu item, and `preventDefault` on that keydown stops the item
([reference](reference/tauri-webview-input.md)). So when an active local context consumes the key,
the menu item does not fire, and in-page shortcuts and menu accelerators for the same key are
arbitrated in JS. Accelerator sync is in [tauri-plugin.md](tauri-plugin.md#menu-accelerators).
