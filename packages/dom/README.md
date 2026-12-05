# @shortcutkit/dom

Browser input for `@shortcutkit/core`: keyboard and mouse listeners, a shortcut recorder, a command palette controller, text-input and IME gating, keyboard layout lookup and localStorage persistence. Pre-alpha; the API will change.

```bash
pnpm add @shortcutkit/core @shortcutkit/dom
```

ESM only, ES2023; needs the DOM lib. Install the same version of both packages.

```ts
import { createRegistry, defineContext, syncRegistry } from '@shortcutkit/core';
import { attachInput, detectPlatform, localStorageStore } from '@shortcutkit/dom';

const list = defineContext({
  id: 'list',
  actions: { goToTop: { displayName: 'Go to Top', defaults: 'g g' } },
});

const store = localStorageStore();
const registry = await createRegistry({ contexts: [list], platform: detectPlatform(), store });
syncRegistry(registry, store);
registry.activate(list, (action) => console.log(action));
attachInput(registry);

for (const code of ['KeyG', 'KeyG']) {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }),
  );
}
```

The loop simulates typing `g g`.

## Input

`attachInput(registry, options?)` adds capture-phase listeners for `keydown`, `pointerdown`, `mousedown` and the follow-up mouse events on `window`, or on `options.target`. It returns a function that removes them.

Events that are already `defaultPrevented` are skipped. A listener that claims events this way must be registered on `window` in the capture phase before `attachInput`'s listeners. When the registry fires or advances a sequence, the event is consumed: `preventDefault` plus `stopPropagation`. Pass `stopPropagation: false` to keep the event propagating. A handler that throws still consumes the event, and its error is rethrown asynchronously.

The rest of a press: after a consumed `mousedown`, the `mouseup`, `click`, `auxclick`, `dblclick` and `contextmenu` events that follow are consumed too, and the prevented `mousedown` also blocks focus, text selection and drag start for that press. The suppression ends at the next `pointerdown`, `mousedown`, or non-repeating, non-modifier `keydown`, including one an earlier listener already prevented.

Text inputs: `textarea`, and `input` of type `text`, `search`, `email`, `url`, `tel`, `password`, `number`, `date`, `time`, `datetime-local`, `month` or `week`, unless read-only or disabled, plus `contenteditable` elements, count as editing text. The target is read through `composedPath()`, so open shadow roots work. The registry receives `editingText` and decides what fires. Key events during IME composition (`isComposing` or `keyCode` 229) are ignored. Mouse buttons 0 to 4 are routed.

Bare Enter and Space on native buttons (`button` and `input` types `button`, `submit`, `reset`) stay with the button for native activation. Modified keys and other shortcuts still route to the registry. Recording continues to capture Enter and Space.

Known gaps:

- Closed shadow roots are not seen into.
- `keyup` and pointer events of a consumed input still reach the page.
- On Windows and Linux, AltGr reports Ctrl+Alt, so `ctrl+alt+<key>` bindings fire while typing AltGr characters.
- A script's `element.click()` between a consumed press and the next press or key is consumed too.

## Recorder

`createShortcutRecorder(registry, options)` records a shortcut from the user's next keys and mouse buttons. It is framework-neutral: `subscribe` and `getSnapshot` expose `{ recording, steps, rejection }`, and `getSnapshot` returns the same object until the state changes. Creating a recorder has no side effects; `start()` begins a session, `cancel()` ends it, `setOptions(options)` replaces the options (read when each event arrives), `dismissRejection()` sets `rejection` to `undefined`, and `destroy()` cancels a session in progress and leaves the recorder usable.

```js
const recorder = createShortcutRecorder(registry, {
  element: button,
  onCommit: (shortcut) => registry.setShortcuts(editor, 'save', [shortcut]),
  onClear: () => registry.setShortcuts(editor, 'save', []),
});
button.addEventListener('click', () => recorder.start());
```

While recording:

- The registry is suspended (`registry.suspend()`), so bound shortcuts do not fire, and starting a recorder cancels any other recorder of the same registry. `recordingStatus(registry)` is a `subscribe`/`getSnapshot` store that is true while one records.
- Capture-phase listeners on `window` (or `options.target`) consume every key press, Tab and Enter included. Each non-modifier key press, and each mouse press other than a bare left-click, becomes a step; key repeats, modifier-only presses and keys `isBindableKeyCode` rejects are consumed and record nothing. Keydowns during IME composition are left to the page.
- Bare Escape cancels. Bare Backspace or Delete before the first step clears (`onClear`); after a step it is recorded.
- The recording finalizes after `idleTimeoutMs` without a new step (default: the registry's `stepTimeoutMs`), on a bare left-click, when focus leaves `options.element`, on window blur, or when the page is hidden. A bare left-click inside `element` is consumed with the rest of its press; one outside it reaches the page. Finalizing with no steps is a cancel.
- `start()` focuses `element` without scrolling.

`validate(shortcut)` returns a message to reject the shortcut. A rejection ends the session without calling `onCommit` and sets `rejection` to `{ reason: 'invalid', message, shortcut }`; a validator that throws does the same with the error's message and rethrows asynchronously. On Windows and Linux a key typed with AltGr sets `rejection` to `{ reason: 'altGraph' }` and is not recorded; AltGr on a key that types nothing new records as Ctrl+Alt on Windows. A rejection stays until the next commit or clear, or until `dismissRejection()`, after which the next AltGr character is reported again.

When a session ends, keys still held stay guarded: their repeats are consumed and cannot fire the shortcut just recorded, and their `keyup`s are consumed, until each is released, a modifier is released, the window blurs or the page is hidden. The follow-up events of a consumed mouse press are consumed until the next press or non-modifier key. Callbacks run after the session has ended, so one may start another recorder or change shortcuts; a throwing callback is rethrown asynchronously.

## Command palette

`createCommandPaletteController(catalog, options)` runs a command palette over a `CommandCatalog` from `@shortcutkit/core` in a modal `<dialog>` you render. Like the recorder it is framework-neutral: `subscribe` and `getSnapshot` expose `{ open, query, results, selectedKey }`, where `results` are the catalog's `CommandMatch`es and `selectedKey` is a `Command.key`. The options are `dialog`, `input`, `onOpenChange(open)` and `debounceMs` (default 50); `setOptions` replaces them, and the elements are read on each `open()`, so getters work.

```js
const catalog = createCommandCatalog(registry);
const dialog = document.querySelector('dialog.palette');
const input = dialog.querySelector('input');
const list = dialog.querySelector('ul');
const palette = createCommandPaletteController(catalog, { dialog, input });

palette.subscribe(() => {
  const { results, selectedKey } = palette.getSnapshot();
  list.replaceChildren(
    ...results.map(({ command }) => {
      const row = document.createElement('li');
      row.dataset.commandKey = command.key;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(command.key === selectedKey));
      row.textContent = command.displayName;
      return row;
    }),
  );
});

registry.activate(app, (action) => {
  if (action === 'commandPalette') palette.open();
});
```

Bind the trigger yourself, for example `commandPalette: { displayName: 'Command Palette', defaults: 'mod+k', includeInPalette: false }`; the palette has no shortcut of its own.

Rows: each row element carries `data-command-key` set to its `Command.key`. The controller finds rows by event delegation on the dialog: moving a mouse or pen over a row selects it, clicking a row runs it, and a `mousedown` anywhere in the dialog other than the input is prevented, so focus stays in the input. A click on the backdrop closes the palette when the press also started there.

`open()` throws if the dialog or input is missing or not connected. Otherwise it calls `showModal()`, clears and focuses the input, lists the catalog's commands with the first selected, and calls `onOpenChange(true)`; calling it while open re-focuses the input and keeps the query. The controller listens to the input's `input` event, so typing updates `query` at once and the results after `debounceMs`, with the first row selected. Catalog changes while open refresh the results and keep the selection if its row survives; a refresh that changes nothing visible publishes nothing.

Keys, read from `keydown` on the dialog: ArrowUp and ArrowDown move and wrap, Mod+ArrowUp and Mod+ArrowDown jump to the ends (Mod is Command on macOS, Ctrl elsewhere), Ctrl+K and Ctrl+J also move on macOS, Enter or NumpadEnter runs the selected command, and Escape closes. Handled keys are consumed; any extra modifier, Tab, other keys, IME composition and already-prevented events are left alone. `select(key)`, `move(direction)`, `setQuery(query)`, `execute(key?)` and `close()` do the same from code. The dialog's `cancel` event is prevented, and a `close` event, such as from a `method="dialog"` form, closes the palette.

Running a command closes the session, closes the dialog, returns focus to the element focused before `open()` (if it is still connected and focus was left in the dialog or on the body), calls `onOpenChange(false)`, and only then runs the command in a `setTimeout`. A focus-scoped context is therefore active again when the command runs, and a command may open another dialog or the palette itself. Once accepted, a command always runs, even if `destroy()` follows. A registry command checks again that its context is active and warns through the catalog's logger if not. Registry commands cover every global context, the contexts active when the palette opened and any active now, so a context that deactivates when focus moves into the palette stays listed. Run a row through `execute(key)` rather than its `command.execute`: only `execute` resolves the key against the current results and closes the palette first.

While open, the registry is suspended, so in-page shortcuts don't fire; global hotkeys and menu accelerators are not suspended. When the palette closes, keys still held are guarded as after a recording, so a held Enter's repeats don't reach the page. The click that runs a row is consumed, so it doesn't reach the page. `close()` publishes the closed snapshot and calls `onOpenChange(false)`; `destroy()` ends a session silently, without focus changes or callbacks, and leaves the controller usable.

## Keyboard layout

`keyboardLayoutProvider()` returns a provider with `subscribe`, `getSnapshot` and `refresh`. The first lookup starts on the first `subscribe` or `refresh()`, so read `getSnapshot()` from a subscriber. The snapshot is the US layout until a lookup succeeds; pass `provider.getSnapshot()` as `layout` to core's label functions, such as `shortcutLabel` and `stepLabel`. The lookup uses `navigator.keyboard.getLayoutMap`, which is Chromium-only and needs a secure context; elsewhere the US layout stays. The layout refreshes on window focus while someone is subscribed, and a failed lookup warns once through the `logger` option, which defaults to the console. A host can pass its own `load` to supply the map.

## Storage

`localStorageStore()` keeps all state as JSON under the `shortcutkit.state` key; `key`, `storage`, `target` and `logger` are options, and `logger` defaults to the console. A missing value loads as empty. An unparseable value makes `load` reject, so the registry logs the error and starts from defaults.

`syncRegistry(registry, store)` from `@shortcutkit/core` follows changes from other tabs through the `storage` event, and re-reads after a back/forward cache restore (`pageshow` with `persisted`). An unparseable external value is ignored with a warning ("unparseable state"; other read failures warn "unreadable storage"). The last writer wins for the whole state.

## Platform

`detectPlatform()` returns `'mac'`, `'windows'`, `'linux'` or `'other'` from `navigator.userAgentData.platform`, falling back to `navigator.platform` and the user agent. Android reports `'other'`. Pass a navigator-like object to test it.

## Lower-level helpers

For custom hosts: `keyboardInput` and `mouseInput` turn DOM events into core inputs, `composedTarget` and `isEditingText` find the event's element and whether it edits text, and `systemLayoutMap` reads `navigator.keyboard.getLayoutMap` once.
