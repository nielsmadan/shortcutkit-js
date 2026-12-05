import {
  sameCommandMatches,
  type CommandCatalog,
  type CommandMatch,
  type Platform,
} from '@shortcutkit/core';
import { paletteKeyAction, type CommandNavigation } from './command-palette-keys';
import {
  activeElementOf,
  consumeEvent,
  focusWithoutScroll,
  listenAll,
  whileLive,
  type ListenerEntry,
} from './listeners';
import { createPressArm } from './press';
import { guardHeldInput, heldKeyListeners } from './recording-guard';
import { callSafely } from './rethrow';
import { createSubscribers } from './subscribers';
import { composedTarget } from './text-input';

export type { CommandNavigation } from './command-palette-keys';

export interface CommandPaletteSnapshot {
  readonly open: boolean;
  readonly query: string;
  readonly results: readonly CommandMatch[];
  readonly selectedKey: string | undefined;
}

export interface CommandPaletteControllerOptions {
  readonly dialog?: HTMLDialogElement | undefined;
  readonly input?: HTMLInputElement | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  readonly debounceMs?: number | undefined;
}

export interface CommandPaletteController {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => CommandPaletteSnapshot;
  open(): void;
  close(): void;
  setQuery(query: string): void;
  select(key: string): void;
  move(direction: CommandNavigation): void;
  execute(key?: string | undefined): void;
  setOptions(options: CommandPaletteControllerOptions): void;
  destroy(): void;
}

interface Session {
  readonly dialog: HTMLDialogElement;
  readonly input: HTMLInputElement;
  readonly opener: Element | null;
  readonly pinnedContextIds: readonly string[];
  release: () => void;
  unsubscribe: () => void;
  stopListening: () => void;
  queryTimer: ReturnType<typeof setTimeout> | undefined;
  held: ReadonlySet<string>;
  query: string;
  results: readonly CommandMatch[];
  selectedKey: string | undefined;
  published: boolean;
  backdropPress: boolean;
}

interface SessionControls {
  readonly isLive: () => boolean;
  readonly platform: Platform;
  readonly setQuery: (query: string) => void;
  readonly select: (key: string) => void;
  readonly move: (direction: CommandNavigation) => void;
  readonly execute: (key?: string | undefined) => void;
  readonly close: () => void;
}

const CLOSED: CommandPaletteSnapshot = {
  open: false,
  query: '',
  results: [],
  selectedKey: undefined,
};

const DEFAULT_DEBOUNCE_MS = 50;

const ROW_SELECTOR = '[data-command-key]';

function noop(): void {}

function hasKey(results: readonly CommandMatch[], key: string | undefined): boolean {
  return key !== undefined && results.some((match) => match.command.key === key);
}

function navigate(
  results: readonly CommandMatch[],
  selectedKey: string | undefined,
  direction: CommandNavigation,
): string | undefined {
  const keys = results.map((match) => match.command.key);
  if (keys.length === 0) return undefined;
  const index = selectedKey === undefined ? -1 : keys.indexOf(selectedKey);
  const found = index !== -1;
  switch (direction) {
    case 'first':
      return keys[0];
    case 'last':
      return keys[keys.length - 1];
    case 'next':
      return keys[found ? (index + 1) % keys.length : 0];
    case 'previous':
      return keys[found ? (index + keys.length - 1) % keys.length : keys.length - 1];
  }
}

function rowKey(dialog: HTMLDialogElement, event: Event): string | undefined {
  const row = composedTarget(event)?.closest(ROW_SELECTOR);
  if (row === null || row === undefined || !dialog.contains(row)) return undefined;
  return row.getAttribute('data-command-key') ?? undefined;
}

function isBackdropEvent(dialog: HTMLDialogElement, event: Event): boolean {
  if (composedTarget(event) !== dialog) return false;
  const { clientX, clientY } = event as MouseEvent;
  const rect = dialog.getBoundingClientRect();
  return clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom;
}

function restoreFocus(dialog: HTMLDialogElement, opener: Element | null): void {
  if (opener === null || !opener.isConnected) return;
  const active = activeElementOf(dialog);
  const lost = active === null || active === active.ownerDocument?.body || dialog.contains(active);
  if (lost) focusWithoutScroll(opener);
}

function guardTarget(dialog: HTMLDialogElement): EventTarget {
  return dialog.ownerDocument.defaultView ?? dialog.ownerDocument;
}

function newSession(
  dialog: HTMLDialogElement,
  input: HTMLInputElement,
  opener: Element | null,
  pinnedContextIds: readonly string[],
  results: readonly CommandMatch[],
): Session {
  return {
    dialog,
    input,
    opener,
    pinnedContextIds,
    release: noop,
    unsubscribe: noop,
    stopListening: noop,
    queryTimer: undefined,
    held: new Set(),
    query: '',
    results,
    selectedKey: results[0]?.command.key,
    published: false,
    backdropPress: false,
  };
}

function sessionListeners(current: Session, controls: SessionControls): () => void {
  const { dialog, input } = current;

  const onKeyDown = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.isComposing || keyEvent.keyCode === 229 || keyEvent.defaultPrevented) return;
    const action = paletteKeyAction(keyEvent, controls.platform);
    if (action === undefined) return;
    consumeEvent(event);
    switch (action) {
      case 'execute':
        controls.execute();
        return;
      case 'close':
        controls.close();
        return;
      case 'consume':
        return;
      default:
        controls.move(action);
    }
  };

  const onPointerDown = (event: Event) => {
    current.backdropPress = isBackdropEvent(dialog, event);
  };

  const onMouseDown = (event: Event) => {
    const node = composedTarget(event);
    if (node === null || !input.contains(node)) event.preventDefault();
  };

  const onPointerMove = (event: Event) => {
    if ((event as PointerEvent).pointerType === 'touch') return;
    const key = rowKey(dialog, event);
    if (key !== undefined) controls.select(key);
  };

  const onClick = (event: Event) => {
    const backdrop = current.backdropPress && isBackdropEvent(dialog, event);
    current.backdropPress = false;
    if (backdrop) {
      controls.close();
      return;
    }
    const key = rowKey(dialog, event);
    if (key === undefined) return;
    consumeEvent(event);
    controls.execute(key);
  };

  const onCancel = (event: Event) => {
    event.preventDefault();
  };

  const onClose = () => {
    if (!dialog.open) controls.close();
  };

  const onInput = () => {
    controls.setQuery(input.value);
  };

  const entries: ListenerEntry[] = [
    ...heldKeyListeners(dialog, current),
    [dialog, 'keydown', onKeyDown, false],
    [dialog, 'pointerdown', onPointerDown, true],
    [dialog, 'mousedown', onMouseDown, true],
    [dialog, 'pointermove', onPointerMove, false],
    [dialog, 'click', onClick, false],
    [dialog, 'cancel', onCancel, false],
    [dialog, 'close', onClose, false],
    [input, 'input', onInput, false],
  ];
  return listenAll(whileLive(controls.isLive, entries));
}

export function createCommandPaletteController(
  catalog: CommandCatalog,
  initialOptions?: CommandPaletteControllerOptions | undefined,
): CommandPaletteController {
  let options = initialOptions ?? {};
  let snapshot = CLOSED;
  let session: Session | undefined;
  const subscribers = createSubscribers();

  const publish = (next: CommandPaletteSnapshot) => {
    snapshot = next;
    subscribers.notify();
  };

  const announce = (current: Session) => {
    if (!current.published) return;
    publish({
      open: true,
      query: current.query,
      results: current.results,
      selectedKey: current.selectedKey,
    });
  };

  const cancelPendingQuery = (current: Session) => {
    clearTimeout(current.queryTimer);
    current.queryTimer = undefined;
  };

  const refresh = (current: Session) => {
    const wasPending = current.queryTimer !== undefined;
    cancelPendingQuery(current);
    const results = catalog.commands(current.query, { contextIds: current.pinnedContextIds });
    if (session !== current) return;
    const selectedKey =
      wasPending || !hasKey(results, current.selectedKey)
        ? results[0]?.command.key
        : current.selectedKey;
    const changed =
      !sameCommandMatches(current.results, results) || selectedKey !== current.selectedKey;
    current.results = results;
    current.selectedKey = selectedKey;
    if (changed) announce(current);
  };

  const stop = (current: Session) => {
    if (session === current) session = undefined;
    cancelPendingQuery(current);
    current.release();
    current.unsubscribe();
    current.stopListening();
  };

  const endSession = (current: Session) => {
    stop(current);
    guardHeldInput(catalog.registry, guardTarget(current.dialog), {
      held: current.held,
      press: createPressArm(),
    });
  };

  const close = () => {
    const current = session;
    if (current === undefined) return;
    endSession(current);
    publish(CLOSED);
    const { dialog, opener } = current;
    if (session === undefined && dialog.open) dialog.close();
    if (session === undefined) restoreFocus(dialog, opener);
    callSafely(() => options.onOpenChange?.(false));
  };

  const setQuery = (query: string) => {
    const current = session;
    if (current === undefined || query === current.query) return;
    current.query = query;
    announce(current);
    if (session !== current) return;
    if (current.input.value !== query) current.input.value = query;
    cancelPendingQuery(current);
    current.queryTimer = setTimeout(() => {
      if (session === current) refresh(current);
    }, options.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  };

  const select = (key: string) => {
    const current = session;
    if (current === undefined || key === current.selectedKey) return;
    if (!hasKey(current.results, key)) return;
    current.selectedKey = key;
    announce(current);
  };

  const move = (direction: CommandNavigation) => {
    const current = session;
    if (current === undefined) return;
    if (current.queryTimer !== undefined) {
      refresh(current);
      if (session !== current) return;
    }
    const selectedKey = navigate(current.results, current.selectedKey, direction);
    if (selectedKey === current.selectedKey) return;
    current.selectedKey = selectedKey;
    announce(current);
  };

  const execute = (key?: string | undefined) => {
    const current = session;
    if (current === undefined) return;
    refresh(current);
    if (session !== current) return;
    const target = key ?? current.selectedKey;
    const match = current.results.find((candidate) => candidate.command.key === target);
    if (match === undefined) return;
    const { command } = match;
    try {
      close();
    } finally {
      // Runs after focus is back on the opener, so focus-scoped contexts are active again.
      setTimeout(() => callSafely(command.execute), 0);
    }
  };

  const open = () => {
    const existing = session;
    if (existing !== undefined) {
      focusWithoutScroll(existing.input);
      return;
    }
    const { dialog, input } = options;
    if (dialog === undefined || !dialog.isConnected) {
      throw new Error('Command palette dialog is missing or not connected');
    }
    if (input === undefined || !input.isConnected) {
      throw new Error('Command palette input is missing or not connected');
    }
    const opener = activeElementOf(dialog);
    const pinnedContextIds = [
      ...new Set(catalog.registry.getSnapshot().activations.map((a) => a.contextId)),
    ];
    const results = catalog.commands('', { contextIds: pinnedContextIds });
    const current = newSession(dialog, input, opener, pinnedContextIds, results);
    session = current;
    const wasOpen = dialog.open;
    try {
      current.release = catalog.registry.suspend();
      current.unsubscribe = catalog.subscribe(() => {
        if (session === current) refresh(current);
      });
      current.stopListening = sessionListeners(current, {
        isLive: () => session === current,
        platform: catalog.registry.platform,
        setQuery,
        select,
        move,
        execute,
        close,
      });
      if (!wasOpen) dialog.showModal();
      if (session !== current) return;
      input.value = '';
      focusWithoutScroll(input);
    } catch (error) {
      stop(current);
      if (!wasOpen && dialog.open) dialog.close();
      throw error;
    }
    if (session !== current) return;
    current.published = true;
    announce(current);
    if (session !== current) return;
    callSafely(() => options.onOpenChange?.(true));
  };

  const destroy = () => {
    const current = session;
    if (current === undefined) return;
    endSession(current);
    snapshot = CLOSED;
    if (current.dialog.open) current.dialog.close();
  };

  return {
    subscribe: subscribers.subscribe,
    getSnapshot: () => snapshot,
    open,
    close,
    setQuery,
    select,
    move,
    execute,
    setOptions: (next) => {
      options = next;
    },
    destroy,
  };
}
