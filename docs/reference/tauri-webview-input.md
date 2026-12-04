# Tauri webview input on macOS

How keyboard, mouse, menu and global-shortcut input behaves in a Tauri app's WKWebView, as found
by the input spike that preceded the Tauri adapter. The spike itself was deleted once these were
recorded.

## What we verified

Verified against macOS 26, Tauri 2.12.4 and WKWebView by the spike's automatic run, recorded
2026-10-19:

- **`navigator.keyboard` is absent**, so `getLayoutMap()` is unavailable.
- **An app menu built from JS with accelerators installs.**
- **Registration success does not mean the shortcut will fire.** `register('CommandOrControl+Space')`
  succeeds and `isRegistered` returns true although Spotlight owns that shortcut.
- **An unparseable accelerator rejects with muda's parser message**, e.g.
  `Couldn't recognize "Hyper" as a valid key for hotkey`.

Verified by the spike's manual steps, recorded 2026-10-19 (macOS and Tauri versions not recorded;
presumably the same setup as above):

- **No alert sound for unhandled keys**, with or without `preventDefault`, in the page or in a text
  field (`⌘1` included). The beep feared in
  [wry#799](https://github.com/tauri-apps/wry/issues/799) does not occur.
- **A menu accelerator reaches the page first.** The capture-phase `keydown` fires, then the menu
  item about 4 ms later, in the page and in text fields alike. `preventDefault` on that `keydown`
  stops the menu item (checked with focus outside text fields).
- **`MenuItem.setAccelerator` rebinds at runtime**: the new combo fires the item, the old one no
  longer does.
- **Bare function keys work as menu accelerators**: `F6` fired its item right after the page's
  `keydown`. `F5`, `Escape` and `Ctrl+1` reach the page as ordinary keys; WKWebView has no browser
  accelerator keys.
- **Dead keys** (Option+E, then E) emit `compositionstart`, a `keydown` with `key: 'Dead'`,
  `isComposing: true` and `keyCode: 229`, then `compositionend` with `'é'` and a final `keydown`
  with `key: 'é'`, `keyCode: 229` but `isComposing: false`. Same shape in `input`, `textarea` and
  `contenteditable`. During composition the dead key's `keyup` reports `key: '´'` with
  `isComposing: true`; the `keyup` after `compositionend` reports `key: 'e'`.
- **Mouse**: the middle button is `button: 1` (`buttons: 4`) with `mousedown` and `auxclick`
  (`buttons: 0` on the latter); the right button is `button: 2` with `contextmenu`.
- **Trackpad pinch** fires both WebKit `gesturestart`/`gestureend` (with `scale`, `rotation`) and
  `wheel` events with `ctrlKey`; rotate fires only the gesture events.
- **Carbon global hotkeys of another app swallow the key before the webview sees it** (seen with
  the spike machine's Juggler bindings such as ⌘⇧K).

Not verified, and kept as manual checks in
[`examples/tauri-app/README.md`](../../examples/tauri-app/README.md): global shortcuts firing from
another app, whether Spotlight still wins `⌘Space` after registering it, back and forward mouse
buttons, and CJK input methods.

## Gotchas

- An IME gate on `isComposing` alone lets the dead key's final keydown through; check
  `keyCode === 229` too.

## How this affects us

- Layout labels on macOS come from the plugin's native lookup, not the webview
  (`packages/tauri/guest-js/layout.ts`, `packages/tauri/src/layout.rs`).
- The system-shortcut conflict check stays necessary, since registering a reserved shortcut
  succeeds (`packages/tauri/src/system.rs`).
- `keyboardInput` drops keydowns with `isComposing` or `keyCode === 229`
  (`packages/dom/src/input.ts:16`).
- In-page shortcuts and menu accelerators for the same key are arbitrated in JS: a consumed
  keydown stops the menu item.
- Gesture support has room to use `gesture*` and `ctrlKey` `wheel` events when it is built
  ([0004](../decisions/0004-keys-and-mouse-first-gestures-deferred.md)).

## Upstream

- Tauri: https://v2.tauri.app/
- wry: https://github.com/tauri-apps/wry
