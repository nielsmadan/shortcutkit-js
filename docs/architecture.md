# Architecture

How the packages fit together, where hosts plug into `core`, and how shortcut state is persisted
and kept in step across windows. Usage of each export is in the package READMEs; this doc covers
what those do not.

- [Packages and dependency direction](#packages-and-dependency-direction)
- [Host seams in core](#host-seams-in-core)
- [Registry model](#registry-model)
- [Persistence](#persistence)
- [Multi-window sync](#multi-window-sync)
- [React adapter](#react-adapter)

## Packages and dependency direction

```
@shortcutkit/core          no DOM, no Node, no host APIs
  ^
@shortcutkit/dom           browser input, recorder, command palette, layout, localStorage store
  ^            ^
@shortcutkit/react   @shortcutkit/tauri  +  tauri-plugin-shortcutkit (Rust)
```

- `dom`, `react` and `tauri` take their siblings as peer dependencies (`workspace:^`), so an app
  installs one copy of each; see "One copy of dom" under [React adapter](#react-adapter) for why
  that matters.
- `tauri` depends on `dom` for `recordingStatus` (to pause global hotkeys while recording) and
  `systemLayoutMap` (its layout lookup tries the webview first). It does not depend on `react`.
- `core` declares the only globals it uses, `setTimeout`, `clearTimeout` and `console`, in
  `packages/core/src/globals.d.ts`, so it type-checks without the DOM or Node libs. The step
  timeout and the save debounce are both `setTimeout`.
- Workspace packages import each other's built `dist/`, not their sources. See `AGENTS.md`
  ("Commands") for the rebuild rule this implies.

Why: [0001](decisions/0001-tauri-first-host-neutral-core.md),
[0005](decisions/0005-framework-neutral-stores-react-first.md),
[0007](decisions/0007-esm-only-bundles-resolved-through-dist.md).

## Host seams in core

A host (DOM, Tauri, a future Electron or plain-web adapter) connects through these, never by
changing `core`:

| Seam              | Where                                                                                               | Implemented by                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Input             | `handleInput` (`packages/core/src/registry.ts:413`)                                                 | `attachInput` in `dom`; see [input.md](input.md)                   |
| Store             | `ShortcutStore` (`registry.ts:47`), `SyncedShortcutStore` (`packages/core/src/sync.ts:10`)          | `memoryStore`, `localStorageStore` (`dom`), `tauriStore` (`tauri`) |
| Keyboard layout   | `KeyboardLayout` (`packages/core/src/display.ts:11`), `KeyboardLayoutMap.get`-compatible            | `keyboardLayoutProvider` (`dom`), fed by `tauriLayoutMap` in Tauri |
| System shortcuts  | `systemShortcuts` registry option, re-read by `refreshConflicts()` (`registry.ts:659`)              | `loadSystemShortcuts` / `watchSystemShortcuts` (`tauri`, macOS)    |
| Global hotkeys    | `globalBindings()` (`registry.ts:306`) out, `dispatchGlobal()` (`registry.ts:470`) in               | `attachGlobalHotkeys` (`tauri`)                                    |
| Menu accelerators | `menuCollisions(MenuShortcut[])` (`registry.ts:302`) for checks; `subscribe` + `shortcuts` for sync | `syncMenuAccelerators`, `predefinedMenuShortcuts` (`tauri`)        |

The layout is a display concern only: it feeds the label functions, never matching, because
matching is by physical key ([0002](decisions/0002-key-identity-is-keyboardevent-code.md)).

## Registry model

- **Contexts are declarations, the registry is the runtime.** `defineContext`
  (`packages/core/src/context.ts:48`) returns plain data; action ids are the keys of its
  `actions` object and are typed through to `activate`, `dispatch` and `setShortcuts`. Context and
  action ids are persistence keys: rename them only through a migration.
- **Defaults are strings**, parsed per platform when the registry is constructed, so `mod`
  resolves to `meta` on macOS and `ctrl` elsewhere. Conflicts among the defaults are logged as an
  app programming error at construction.
- **Grammar**: space-separated steps, `+`-joined modifiers (`ctrl`, `alt`, `shift`, `meta`, and
  parse-only `mod`), a key token derived from `KeyboardEvent.code` (`KeyK` is `k`), or
  `left-click` / `middle-click` / `right-click` / `buttonN`
  (`packages/core/src/grammar.ts:64`). Tokens are lowercase and case-sensitive.
- **Activation stack**: `activate()` pushes; the newest activation is innermost and wins ties.
  Routing is described in [input.md](input.md#matching-in-core).
- **Global contexts** (`scope: 'global'`) are never activated. Their actions run through
  `setGlobalHandler` when a host calls `dispatchGlobal`. They allow only single-step key
  shortcuts (`unsupportedInScope`, `packages/core/src/conflicts.ts:167`), which conflict analysis
  and the recorder both use.
- **State out** is one framework-neutral store: `subscribe` / `getSnapshot` returning bindings,
  conflicts, hint preferences and activations; the snapshot object changes only on publish.
  Events are `onActionFired`, `onSaveResult` and `onDebugEvent`; debug events are built only
  while a listener is attached.
- **Observer isolation**: a throwing `subscribe`, `onActionFired` or `onDebugEvent` listener is
  rethrown on a timer (`packages/core/src/emitter.ts`), so a broken logger cannot break matching
  or make every keystroke look consumed.

## Persistence

The persisted value is `RawState` (`packages/core/src/state.ts:37`): overrides keyed by context
id, then action id, each a list of canonical shortcut strings, plus hint preferences. It is plain
JSON, so custom migrations edit strings. An empty list means "unbound"; a missing entry means
"use the defaults". `encodeRawState` sorts keys and drops default preferences, which makes
states comparable by string (`sameRawState`).

Lifecycle of the registry against its store (`registry.ts:232-538`):

| Call                      | Migrations                             | Notes                                                                                                                                                              |
| ------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createRegistry` → `load` | best-effort: a throwing one is skipped | The only public constructor, so an unloaded registry never saves over persisted overrides. A load failure starts from defaults. A migrated result is written back. |
| `reload()`                | strict: all or nothing                 | Flushes first; returns `stale` if a local edit landed while reading, and the edit wins.                                                                            |
| `applyState(value)`       | strict                                 | For state pushed from elsewhere. Refused with `pendingChanges` while local edits are dirty or saving.                                                              |
| mutations                 | n/a                                    | Mark dirty; a debounced save (250 ms default) or `flush()` writes the whole state.                                                                                 |

`load`, `reload` and `applyState` replace Swift's `prepare` / `commit`.

Migrations (`packages/core/src/migrations.ts:6`) run on every load in declaration order, so each
must be idempotent; append new ones, never edit a shipped one.

Why JSON and not the Swift version's TOML: [0003](decisions/0003-json-state-lossless-toml-deferred.md).

## Multi-window sync

Each window (or tab) runs its own registry and matcher. They share state only through the store:

1. A window's save goes through its store.
2. A `SyncedShortcutStore` reports another window's write through `onExternalChange`.
3. `syncRegistry` (`sync.ts:28`) skips a state equal to the registry's own (applying it would
   reset a sequence in progress), applies the rest, and on `pendingChanges` flushes, so the local
   edit wins and a save that failed earlier is retried.

Last writer wins for the whole state. The first registry to load migrates and writes back, since
migrations are declared in JS.

**A store reports what it holds now, not the event payload**, unless its events are guaranteed to
arrive in write order. `localStorageStore` (`packages/dom/src/storage.ts`) re-reads its key on
every `storage` event and on a back/forward-cache restore (`pageshow` with `persisted`) instead of
trusting `event.newValue`: a late event would otherwise carry an outdated value and tabs would
diverge.

**The Tauri store adds revisions** to close the gaps an async store leaves (a write landing while
this window's own save is in flight, or between `load()` and subscribing). The mechanism is in
[tauri-plugin.md](tauri-plugin.md#state-file-and-revisions); it needed no change to core's store
interface. Why a custom plugin: [0010](decisions/0010-own-tauri-store-plugin-with-revisions.md).

## React adapter

`@shortcutkit/react` only binds the framework-neutral stores; all logic stays in `core` and `dom`
([0005](decisions/0005-framework-neutral-stores-react-first.md)).

- **Peer range `^18.0.0 || ^19.0.0`.** No React-19-only APIs (`use`, `useEffectEvent`, `ref` as a
  prop on function components). Development and tests use React 19, every test inside
  `<StrictMode>`.
- **Every store is read with `useSyncExternalStore(subscribe, getSnapshot, getSnapshot)`**; the
  third argument makes server rendering work.
- **Latest handlers live in refs updated in `useInsertionEffect`** (`packages/react/src/latest.ts`).
  Assigning during render fails the `react-hooks/refs` lint rule, and `useLayoutEffect` warns
  during React 18 server rendering; `useInsertionEffect` runs before layout effects in both
  versions and is silent on the server.
- **The recorder controller is memoized on the registry**, so a provider registry swap rebinds
  mounted recorders. Construction has no side effects and `destroy()` only cancels, so
  StrictMode's unmount/remount or a discarded memo cost at most a cancelled recording.
- **The provider re-attaches input only when `registry`, `target` or `stopPropagation` changes**
  (`packages/react/src/provider.tsx`), so an inline `input` object is fine.
- **The recorder always listens on `window`**, not the provider's `input.target`: a recorder in a
  portal outside that target would otherwise record nothing while the registry stayed suspended,
  and a window capture listener still runs before an `attachInput` on an element. Scoping input to
  an iframe's window would need a `target` option on the hook.
- **Effects run children first**, so when a parent and a child activate in the same commit the
  parent is pushed last, is innermost and wins ties.
- **`useFocusShortcutContext`** keeps a `focused` state and passes it to `useShortcutContext` as
  `enabled`, so a registry or context change while focused re-activates through the one path.
  React flushes effects of discrete events synchronously, so a key pressed right after focus
  matches.
- **One copy of `dom` per app.** The active-recorder slot and `recordingStatus` are kept per
  registry in a module-level `WeakMap` in `packages/dom/src/recorder.ts`. Preemption,
  `useIsRecording` and the Tauri global-hotkey pause all depend on it; a second copy of `dom` sees
  only its own recorders.

Gotcha: a focus-scoped context stays active when its focused descendant is removed from the DOM,
because `useFocusShortcutContext` learns about focus only through `onFocus` / `onBlur` and a
deleted node delivers no `onBlur`. It stays active until focus enters the element and leaves it
again; detecting the removal would need a `MutationObserver` or an `activeElement` check. The
react README tells adopters to move focus first.
