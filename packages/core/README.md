# @shortcutkit/core

User-rebindable keyboard and mouse shortcuts: contexts, multi-step sequences, conflict detection,
persistence with migrations and hint preferences. Pre-alpha; the API will change.

`core` uses no DOM or Node APIs; it needs only `setTimeout`, `clearTimeout` and `console` from its
environment. Hosts feed it key and mouse inputs and supply a store. `@shortcutkit/dom` provides
browser input, keyboard layout lookup and a localStorage store, and `@shortcutkit/react` provides
React hooks, and `@shortcutkit/tauri` provides the Tauri store, global hotkeys and menu sync in
[shortcutkit-js](https://github.com/nielsmadan/shortcutkit-js).

```bash
pnpm add @shortcutkit/core
```

ESM only, ES2023.

```ts
import { createRegistry, defineContext, memoryStore, modifiers } from '@shortcutkit/core';

const editor = defineContext({
  id: 'editor',
  actions: {
    save: { displayName: 'Save', defaults: 'mod+s' },
    comment: { displayName: 'Comment Line', defaults: 'mod+k mod+c' },
  },
});

const registry = await createRegistry({
  contexts: [editor],
  platform: 'mac',
  store: memoryStore(),
});
registry.activate(editor, (action) => console.log(action));

registry.handleInput({ type: 'key', code: 'KeyS', modifiers: modifiers(['meta']) });
```

`handleInput` returns `'fired'`, `'advanced'` or `'ignored'`; consume the event unless it is
`'ignored'`.

`registry.suspend()` pauses matching, for example while a shortcut is being recorded: `handleInput`
returns `'ignored'` until the returned release function is called, and sequences in progress are
reset. Pass a filter to ignore only the inputs for which it returns `true`; a filtered suspension
resets nothing. `dispatch` is unaffected. `registry.isSuspended` is `true` while an unfiltered
suspension is held. `onDebugEvent` listeners receive each ignored input with the outcome `{ type: 'suspended' }`.
`registry.stepTimeoutMs` is the time allowed between the steps of a sequence.
`registry.refreshConflicts()` re-reads the `systemShortcuts` option and republishes the snapshot with recomputed conflicts.

`unsupportedInScope(shortcut, scope)` returns why a shortcut cannot be bound in a context of that
scope (`'multiStepInGlobal'` or `'mouseInGlobal'`), or `undefined`; `describeUnsupported(reason)`
returns an English message for it.

Stores that see writes from other windows implement `SyncedShortcutStore.onExternalChange`,
reporting the store's current value as `load()` would resolve it.
`syncRegistry(registry, store)` applies those writes, while unsaved local edits stay in charge.

## Command palette

Actions are listed in a command palette unless declared with `includeInPalette: false`, which is
independent of `includeInSettings`. `keywords` adds search terms that don't show in the list.

```ts
const catalog = createCommandCatalog(registry);
const remove = catalog.addSource('files', (query) => [
  { id: 'open', displayName: `Open "${query}"`, execute: () => {} },
]);
const matches = catalog.commands('save', { contextIds: ['editor'] });
```

`createCommandCatalog(registry, { logger })` lists the registry's commands, then those of each
source in registration order, filtered by a fuzzy match over the display name, the subtitle (an
action's description, else its context name) and the keywords. Shortcut text isn't searched. Each
`CommandMatch` carries its score and the display name's matched code-point indices, which
`splitHighlight(text, highlight)` turns into runs. The registry commands cover every global
context, the active contexts and any `contextIds` passed, so a focus-scoped context stays listed
while the palette itself holds focus. Running one re-checks that its context is still active; if
not, it logs a warning and does nothing.

A source is a list of `CommandDefinition`s or a synchronous provider `(query) => definitions`,
called with the trimmed query on every `commands()` call. `addSource` returns an idempotent remover
and throws on an empty or duplicate source id. A source that throws, or yields an empty or
duplicate command id, is skipped for that call and warned about once per distinct message, so
arbitrary typed text can't break the palette. Call `catalog.invalidate()` when a provider's output
changes; `catalog.subscribe` also fires on source changes and on every registry snapshot change.
`sameCommandMatches(a, b)` compares two result lists by what a renderer shows.

## License

MIT
