# @shortcutkit/react

React bindings for `@shortcutkit/core` and `@shortcutkit/dom`: a provider that attaches browser input, hooks that read the registry's snapshot and shortcut labels, hooks that activate contexts while a component is mounted or focused, and a field that records shortcuts. Pre-alpha; the API will change.

```bash
pnpm add @shortcutkit/core @shortcutkit/dom @shortcutkit/react
```

ESM only, ES2023; needs the DOM lib. React 18 or 19. Install the same version of the three packages.

```tsx
import { createRegistry, defineContext } from '@shortcutkit/core';
import { ShortcutKitProvider, useShortcuts } from '@shortcutkit/react';
import { renderToString } from 'react-dom/server';

const editor = defineContext({
  id: 'editor',
  actions: { save: { displayName: 'Save', defaults: 'mod+s' } },
});

function SaveHint() {
  const { labels } = useShortcuts(editor, 'save');
  return <kbd>{labels[0]}</kbd>;
}

const registry = await createRegistry({ contexts: [editor], platform: 'mac' });
const html = renderToString(
  <ShortcutKitProvider registry={registry} input={false}>
    <SaveHint />
  </ShortcutKitProvider>,
);
console.log(html.replace(/<[^>]*>/g, ''));
```

The example renders on the server, so it passes `input={false}` and strips the markup to print `⌘S`. In the browser, create the registry before the first render, usually with `localStorageStore()` and `syncRegistry` from `@shortcutkit/dom`, and render with `createRoot`.

## Provider

`<ShortcutKitProvider registry={registry}>` makes the registry available to the hooks below and calls `attachInput(registry)` from `@shortcutkit/dom` while it is mounted. Pass `input={false}` to attach input yourself, or an object such as `input={{ target: element }}` to pass options to `attachInput`. Input is re-attached only when the registry, `target` or `stopPropagation` changes, so an inline object is fine.

Labels use `registry.platform` and the US layout. To label keys with the user's layout, pass a store with `subscribe` and `getSnapshot`, such as `keyboardLayoutProvider()` from `@shortcutkit/dom`, as `layout`. Create it once, outside the component or in `useState`, not on every render.

Hooks used outside the provider throw `ShortcutKit hooks need a <ShortcutKitProvider>`.

## Reading state

All of these re-render when the registry publishes a new snapshot, and work in server rendering.

- `useRegistry()` returns the registry, for calls such as `setShortcuts`, `reset` or `dispatch`.
- `useRegistrySnapshot()` returns the registry's snapshot: key bindings, conflicts, hint preferences and active contexts.
- `useKeyBindings()` and `useConflicts()` return those two parts of the snapshot.
- `useShortcuts(context, action)` returns `{ shortcuts, labels, isCustomized }` for one action. The object stays the same until the snapshot or the layout changes. Every activation change publishes a new snapshot, so do not use it as an effect dependency.
- `useShortcutLabel(shortcut)` returns the label of any shortcut, such as `⇧⌘S` on a Mac and `Ctrl+Shift+S` elsewhere.

## Activating contexts

`useShortcutContext(context, handler, { enabled })` activates `context` while the component is mounted and `enabled` is not `false`. The handler receives the action id. A new handler on each render is fine: the latest one runs, and the context is not re-activated.

```tsx
function Editor() {
  useShortcutContext(editor, (action) => {
    if (action === 'save') save();
  });
  return <textarea />;
}
```

`useFocusShortcutContext(context, handler)` activates `context` while focus is inside an element. Spread its result onto that element: focus moving between its descendants keeps the context active, and focus leaving it, or unmounting, deactivates it. Removing the focused descendant from the DOM sends focus to `<body>` without a blur, so the context stays active until focus enters the element and leaves it again; move focus elsewhere before removing a focused child, such as a delete button that removes its own row.

```tsx
function List() {
  const focusProps = useFocusShortcutContext(list, (action) => console.log(action));
  return <ul tabIndex={0} {...focusProps} />;
}
```

The newest activation is innermost and wins ties. React runs effects children first, so when a parent and a child activate in the same commit, the parent activates last and wins ties with the child. A child that mounts later, or a focus context that activates on focus, is newer and wins.

## Recording shortcuts

`<ShortcutRecorder value={shortcut} onChange={setShortcut} />` is a field that records a new shortcut. It is unstyled: it renders semantic markup with class names and `data-*` attributes for your CSS.

```tsx
function SaveBinding() {
  const { shortcuts } = useShortcuts(editor, 'save');
  const registry = useRegistry();
  const [first, ...rest] = shortcuts;
  return (
    <ShortcutRecorder
      aria-label="Save shortcut"
      value={first}
      onChange={(next) =>
        registry.setShortcuts(editor, 'save', next === undefined ? rest : [next, ...rest])
      }
    />
  );
}
```

Clicking the field, or pressing Enter or Space on it, starts recording. While recording, every key press becomes a step, the provider's bindings do not fire, and the field shows the steps so far followed by `…`. Recording ends when no key is pressed for the registry's step timeout, on a click, or when focus leaves the field; the shortcut then goes to `onChange`. Escape cancels. Backspace or Delete before the first step calls `onChange(undefined)`, as does the clear button. Holding a key past the end of a recording does not repeat the shortcut just recorded. Focus stays on the field afterwards.

Props:

- `value` and `onChange`: the shortcut shown, and the callback receiving a recorded shortcut or `undefined` when cleared.
- `scope`: pass `'global'` for a global context, which rejects multi-step and mouse shortcuts.
- `validate(shortcut)`: return a message to reject a shortcut, or `undefined` to accept it. Clashes with other actions are not rejected here; they appear in the registry's conflicts after saving.
- `placeholder` (default `Record Shortcut`) and `recordingPlaceholder` (default `Record shortcut…`): the text with no value, idle and recording.
- `disabled`: disables both buttons and cancels a recording in progress.
- `id` and `aria-label` go on the field button; `className` is added to the wrapper.

Markup:

```html
<span class="shortcut-recorder" data-recording="false" data-empty="false">
  <button
    type="button"
    class="shortcut-recorder-field"
    aria-label="Save shortcut"
    aria-describedby="…"
    aria-pressed="false"
  >
    ⌘S
  </button>
  <span id="…" hidden>⌘S</span>
  <button type="button" class="shortcut-recorder-clear" aria-label="Clear shortcut">×</button>
  <span id="…" class="shortcut-recorder-error" role="alert">…</span>
</span>
```

`aria-pressed` is `"true"` while recording. With `aria-label`, a hidden span repeats the field's text so the field's description still announces the value. The clear button is rendered while there is a value and no steps are being recorded. The error caption is rendered when a recording is rejected, by `scope`, `validate`, or a character typed with AltGr, until the next accepted recording, the clear button, or a new `value`. The field's `aria-describedby` lists the hidden span and the caption while they are rendered. `data-recording` and `data-empty` are `"true"` or `"false"`. A starting point:

```css
.shortcut-recorder {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}
.shortcut-recorder-field {
  min-width: 8rem;
  font: inherit;
}
.shortcut-recorder[data-empty='true']:not([data-recording='true']) .shortcut-recorder-field {
  color: GrayText;
}
.shortcut-recorder[data-recording='true'] .shortcut-recorder-field {
  outline: 2px solid AccentColor;
}
.shortcut-recorder-error {
  flex-basis: 100%;
  color: #c00;
  font-size: 0.875em;
}
```

Enter and Space start a recording through the browser's button activation, after the provider has seen the key. While an active context binds bare Enter or Space, the provider consumes that key and a focused idle recorder cannot be started from the keyboard; it still starts on click.

`useIsRecording()` is `true` while any recorder of the provider's registry is recording, for example to show an indicator or hide hints. Starting a recorder cancels any other one of the same registry.

`useShortcutRecorder({ onCommit, onClear, onCancel, validate, idleTimeoutMs })` is the hook behind the component, for building your own field. It returns a `UseShortcutRecorderResult`, `{ recording, steps, rejection, ref, start, cancel, dismissRejection }`: put `ref` on the element that receives focus while recording, call `start()` from its click handler, and call `dismissRejection()` to hide a rejection that no longer applies, such as after the value changes. The latest options are used whenever an event arrives. It listens on `window` whatever the provider's `input` target, so a field in a portal records too.

## Command palette

`<CommandPalette catalog={catalog} open={open} onOpenChange={setOpen} />` is a searchable list of the registry's actions and your own commands, in a modal `<dialog>`. It needs `<ShortcutKitProvider>` and a `CommandCatalog` from `createCommandCatalog(registry)` in `@shortcutkit/core`. Create the catalog once, next to the registry, not during render: a new catalog rebuilds the palette, and `useCommandSource` adds commands only to the catalog it is given. It is unstyled, like the recorder. There is no built-in trigger: bind your own action and open the palette from its handler, and keep that action out of the list with `includeInPalette: false`.

```tsx
const app = defineContext({
  id: 'app',
  actions: {
    commandPalette: { displayName: 'Command Palette', defaults: 'mod+k', includeInPalette: false },
  },
});

function App({ catalog }: { catalog: CommandCatalog }) {
  const [open, setOpen] = useState(false);
  useShortcutContext(app, (action) => {
    if (action === 'commandPalette') setOpen(true);
  });
  useCommandSource(catalog, 'tools', [
    { id: 'clear', displayName: 'Clear log', execute: clearLog },
  ]);
  return <CommandPalette catalog={catalog} open={open} onOpenChange={setOpen} />;
}
```

The component is controlled, and the parent must honour `onOpenChange(false)`: the palette also closes itself when a command runs, on Escape and on a backdrop click, and `open` has to follow. Setting `open` to `false` closes it without calling `onOpenChange`. While it is open the registry is suspended, so in-page shortcuts do not fire; global hotkeys and menu accelerators still do. A chosen command runs after the palette has closed and focus is back where it was, so focus-scoped contexts are active again; it runs even if the palette unmounts at once.

- `useCommandSource(catalog, id, source)` adds commands for as long as the component is mounted. `source` is an array of `{ id, displayName, subtitle?, keywords?, shortcut?, execute }`, or a function of the query returning one. Passing a new array or function re-lists the commands. `id` is part of each command's key and must be unique among the catalog's sources, so a second mounted component using the same `id` throws.
- `useCommandPalette(catalog, { open, onOpenChange, debounceMs })` is the hook behind the component, for building your own markup. It returns `{ open, query, results, selectedKey, dialogRef, inputRef, select, move, execute }`. Put `dialogRef` on a `<dialog>` and `inputRef` on an uncontrolled `<input>` inside it, and give each row `data-command-key={command.key}`. Run a row with `execute(key)`, not its `command.execute`, so the palette closes and focus returns before the command runs.
- Props of `<CommandPalette>`: `label` (`Command palette`), `placeholder` (`Search commands`), `emptyText` (`No commands found`), `formatCount` (a function of the count, default "n commands found", announced in a live region; it gets a count of at least 1, and an empty list announces `emptyText`) and `className`, added to the dialog.

Markup: `dialog.command-palette > input.command-palette-input[role=combobox]`, `ul.command-palette-list[role=listbox] > li.command-palette-item[role=option][data-selected]` with `.command-palette-title` (matched characters in `mark.command-palette-match`), `.command-palette-subtitle` and `kbd.command-palette-shortcut`, then `p.command-palette-empty` and a visually hidden `.command-palette-status`. A starting point:

```css
.command-palette {
  display: none;
  width: min(36rem, 90vw);
  margin: 12vh auto auto;
  padding: 0;
  border: 1px solid #8884;
  border-radius: 0.5rem;
  overflow: hidden;
}
.command-palette[open] {
  display: block;
}
.command-palette::backdrop {
  background: #0006;
}
.command-palette-input {
  box-sizing: border-box;
  width: 100%;
  padding: 0.75rem 1rem;
  border: 0;
  border-bottom: 1px solid #8884;
  font: inherit;
  outline: none;
}
.command-palette-list {
  max-height: 50vh;
  margin: 0;
  padding: 0.25rem;
  overflow-y: auto;
  list-style: none;
}
.command-palette-item {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  padding: 0.4rem 0.75rem;
  border-radius: 0.25rem;
  cursor: default;
}
.command-palette-item[data-selected='true'] {
  background: Highlight;
  color: HighlightText;
}
.command-palette-title {
  flex: 1;
}
.command-palette-match {
  background: none;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}
.command-palette-subtitle {
  font-size: 0.875em;
  opacity: 0.7;
}
.command-palette-shortcut {
  font: inherit;
  font-size: 0.875em;
  opacity: 0.8;
}
.command-palette-empty {
  margin: 0;
  padding: 1rem;
  text-align: center;
  opacity: 0.7;
}
```
