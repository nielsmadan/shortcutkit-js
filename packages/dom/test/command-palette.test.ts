// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCommandCatalog,
  createRegistry,
  defineContext,
  formatShortcut,
  memoryStore,
  parseShortcut,
  type Platform,
} from '@shortcutkit/core';
import { createCommandPaletteController, type CommandPaletteControllerOptions } from '../src';
import { paletteKeyAction, type PaletteKeyEvent } from '../src/command-palette-keys';

const init = { bubbles: true, cancelable: true, composed: true } as const;

const cleanups: (() => void)[] = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  window.dispatchEvent(new Event('blur'));
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const editor = defineContext({
  id: 'editor',
  displayName: 'Editor',
  actions: {
    save: { displayName: 'Save File', defaults: 'mod+s' },
    undo: { displayName: 'Undo', defaults: 'mod+z' },
    format: { displayName: 'Format Document' },
  },
});

const panel = defineContext({
  id: 'panel',
  displayName: 'Panel',
  actions: { toggle: { displayName: 'Toggle Panel' } },
});

const actionKey = (contextId: string, actionId: string) =>
  JSON.stringify(['action', contextId, actionId]);
const sourceKey = (sourceId: string, id: string) => JSON.stringify(['source', sourceId, id]);

const SAVE = actionKey('editor', 'save');
const UNDO = actionKey('editor', 'undo');
const FORMAT = actionKey('editor', 'format');
const TOGGLE = actionKey('panel', 'toggle');

function append<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  parent: Element = document.body,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  parent.append(element);
  return element;
}

function keydown(target: EventTarget, options: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { ...init, ...options });
  target.dispatchEvent(event);
  return event;
}

function mouse(target: EventTarget, type: string, options: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { ...init, ...options });
  target.dispatchEvent(event);
  return event;
}

function pointer(target: EventTarget, type: string, options: PointerEventInit = {}): PointerEvent {
  const event = new PointerEvent(type, { ...init, ...options });
  target.dispatchEvent(event);
  return event;
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

interface SetupOptions extends CommandPaletteControllerOptions {
  readonly platform?: Platform;
}

async function setup(options: SetupOptions = {}) {
  vi.useFakeTimers();
  const { platform = 'mac', ...controllerOptions } = options;
  const registry = await createRegistry({
    contexts: [editor, panel],
    platform,
    store: memoryStore(),
  });
  const handler = vi.fn();
  cleanups.push(registry.activate(editor, handler));
  const catalog = createCommandCatalog(registry);
  const opener = append('button');
  opener.focus();
  const dialog = append('dialog');
  const input = append('input', dialog);
  const list = append('ul', dialog);
  const empty = append('p', dialog);
  const onOpenChange = vi.fn();
  const controller = createCommandPaletteController(catalog, {
    dialog,
    input,
    onOpenChange,
    ...controllerOptions,
  });
  cleanups.push(() => controller.destroy());
  const row = (key: string) => {
    const item = append('li', list);
    item.dataset['commandKey'] = key;
    const title = append('span', item);
    title.textContent = key;
    return { item, title };
  };
  const keys = () => controller.getSnapshot().results.map((match) => match.command.key);
  return {
    registry,
    catalog,
    handler,
    opener,
    dialog,
    input,
    empty,
    onOpenChange,
    controller,
    row,
    keys,
  };
}

describe('paletteKeyAction', () => {
  const key = (code: string, extra: Partial<PaletteKeyEvent> = {}): PaletteKeyEvent => ({
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    ...extra,
  });

  it.each([
    ['ArrowUp', {}, 'previous'],
    ['ArrowDown', {}, 'next'],
    ['KeyK', { ctrlKey: true }, 'previous'],
    ['KeyJ', { ctrlKey: true }, 'next'],
    ['ArrowUp', { metaKey: true }, 'first'],
    ['ArrowDown', { metaKey: true }, 'last'],
    ['Enter', {}, 'execute'],
    ['NumpadEnter', {}, 'execute'],
    ['Escape', {}, 'close'],
    ['Enter', { repeat: true }, 'consume'],
    ['NumpadEnter', { repeat: true }, 'consume'],
    ['Escape', { repeat: true }, 'consume'],
  ] as const)('decodes %s %o on mac as %s', (code, extra, action) => {
    expect(paletteKeyAction(key(code, extra), 'mac')).toBe(action);
  });

  it.each([
    ['ArrowUp', {}, 'previous'],
    ['ArrowDown', {}, 'next'],
    ['ArrowUp', { ctrlKey: true }, 'first'],
    ['ArrowDown', { ctrlKey: true }, 'last'],
    ['Enter', {}, 'execute'],
    ['NumpadEnter', {}, 'execute'],
    ['Escape', {}, 'close'],
    ['Enter', { repeat: true }, 'consume'],
    ['Escape', { repeat: true }, 'consume'],
  ] as const)('decodes %s %o on windows as %s', (code, extra, action) => {
    expect(paletteKeyAction(key(code, extra), 'windows')).toBe(action);
  });

  it.each([
    ['KeyK', { ctrlKey: true }, 'windows'],
    ['KeyJ', { ctrlKey: true }, 'windows'],
    ['ArrowDown', { shiftKey: true }, 'mac'],
    ['ArrowUp', { metaKey: true, shiftKey: true }, 'mac'],
    ['ArrowUp', { metaKey: true }, 'windows'],
    ['ArrowDown', { ctrlKey: true }, 'mac'],
    ['Enter', { altKey: true }, 'mac'],
    ['Tab', {}, 'mac'],
    ['KeyA', {}, 'mac'],
  ] as const)('leaves %s %o on %s undecoded', (code, extra, platform) => {
    expect(paletteKeyAction(key(code, extra), platform)).toBeUndefined();
  });
});

describe('createCommandPaletteController', () => {
  describe('open', () => {
    it('suspends the registry, shows the dialog and focuses the input', async () => {
      const { registry, dialog, input, controller, onOpenChange } = await setup();
      controller.open();
      expect(registry.isSuspended).toBe(true);
      expect(dialog.open).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(controller.getSnapshot()).toMatchObject({ open: true, query: '', selectedKey: SAVE });
      expect(onOpenChange.mock.calls).toEqual([[true]]);
    });

    it('lists the commands with the first selected', async () => {
      const { controller, keys } = await setup();
      controller.open();
      expect(keys()).toEqual([SAVE, UNDO, FORMAT]);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });

    it('keeps the typed query when opened again', async () => {
      const { controller, input, opener, onOpenChange } = await setup();
      controller.open();
      type(input, 'und');
      opener.focus();
      controller.open();
      expect(controller.getSnapshot().query).toBe('und');
      expect(input.value).toBe('und');
      expect(document.activeElement).toBe(input);
      expect(onOpenChange.mock.calls).toEqual([[true]]);
    });

    it('throws without a dialog and leaves the registry unsuspended', async () => {
      const { registry, controller, input } = await setup();
      controller.setOptions({ input });
      expect(() => controller.open()).toThrow(/dialog/);
      expect(registry.isSuspended).toBe(false);
      expect(controller.getSnapshot().open).toBe(false);
    });

    it('rethrows a failing showModal and releases the suspension', async () => {
      const { registry, dialog, controller } = await setup();
      vi.spyOn(dialog, 'showModal').mockImplementation(() => {
        throw new Error('boom');
      });
      expect(() => controller.open()).toThrow('boom');
      expect(registry.isSuspended).toBe(false);
      expect(controller.getSnapshot().open).toBe(false);
    });
  });

  describe('query', () => {
    it('publishes the query at once and the results after the debounce', async () => {
      const { controller, input, keys } = await setup();
      controller.open();
      controller.move('next');
      type(input, 'format');
      expect(controller.getSnapshot().query).toBe('format');
      expect(keys()).toEqual([SAVE, UNDO, FORMAT]);
      vi.advanceTimersByTime(49);
      expect(keys()).toEqual([SAVE, UNDO, FORMAT]);
      vi.advanceTimersByTime(1);
      expect(keys()).toEqual([FORMAT]);
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });

    it('resets a surviving selection to the first row when the query applies', async () => {
      const { controller, input, keys } = await setup();
      controller.open();
      controller.move('next');
      type(input, 'do');
      vi.advanceTimersByTime(50);
      expect(keys()).toEqual([FORMAT, UNDO, SAVE]);
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });

    it('refreshes once with the last of two quick inputs', async () => {
      const { controller, catalog, input, keys } = await setup();
      controller.open();
      const commands = vi.spyOn(catalog, 'commands');
      type(input, 'f');
      vi.advanceTimersByTime(20);
      type(input, 'undo');
      vi.advanceTimersByTime(50);
      expect(commands.mock.calls.map(([query]) => query)).toEqual(['undo']);
      expect(keys()).toEqual([UNDO]);
    });

    it('applies a pending query on invalidate and cancels the timer', async () => {
      const { controller, catalog, input, keys } = await setup();
      controller.open();
      controller.move('last');
      type(input, 'undo');
      const commands = vi.spyOn(catalog, 'commands');
      catalog.invalidate();
      expect(keys()).toEqual([UNDO]);
      expect(controller.getSnapshot().selectedKey).toBe(UNDO);
      vi.advanceTimersByTime(100);
      expect(commands).toHaveBeenCalledTimes(1);
    });

    it('does not publish when an invalidate yields equal results', async () => {
      const { controller, catalog } = await setup();
      controller.open();
      const listener = vi.fn();
      controller.subscribe(listener);
      catalog.invalidate();
      expect(listener).not.toHaveBeenCalled();
    });

    it('uses debounceMs', async () => {
      const { controller, input, keys } = await setup({ debounceMs: 200 });
      controller.open();
      type(input, 'undo');
      vi.advanceTimersByTime(199);
      expect(keys()).toEqual([SAVE, UNDO, FORMAT]);
      vi.advanceTimersByTime(1);
      expect(keys()).toEqual([UNDO]);
    });

    it('setQuery updates the input value', async () => {
      const { controller, input } = await setup();
      controller.open();
      controller.setQuery('save');
      expect(input.value).toBe('save');
      expect(controller.getSnapshot().query).toBe('save');
    });
  });

  describe('navigation', () => {
    it('wraps in both directions', async () => {
      const { controller } = await setup();
      controller.open();
      const selected = () => controller.getSnapshot().selectedKey;
      controller.move('previous');
      expect(selected()).toBe(FORMAT);
      controller.move('next');
      expect(selected()).toBe(SAVE);
      controller.move('next');
      expect(selected()).toBe(UNDO);
    });

    it('jumps to the first and last rows', async () => {
      const { controller } = await setup();
      controller.open();
      controller.move('last');
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
      controller.move('first');
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });

    it('leaves the selection undefined in an empty list', async () => {
      const { controller, input, keys } = await setup();
      controller.open();
      type(input, 'zzzz');
      vi.advanceTimersByTime(50);
      expect(keys()).toEqual([]);
      controller.move('next');
      expect(controller.getSnapshot().selectedKey).toBeUndefined();
    });

    it('flushes a pending query first', async () => {
      const { controller, input, keys } = await setup();
      controller.open();
      type(input, 'format');
      controller.move('first');
      expect(keys()).toEqual([FORMAT]);
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });

    it('select ignores a key outside the results', async () => {
      const { controller } = await setup();
      controller.open();
      controller.select(TOGGLE);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
      controller.select(FORMAT);
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });
  });

  describe('keyboard', () => {
    it('consumes handled keys', async () => {
      const { controller, input } = await setup();
      controller.open();
      const event = keydown(input, { code: 'ArrowDown' });
      expect(event.defaultPrevented).toBe(true);
      expect(controller.getSnapshot().selectedKey).toBe(UNDO);
      const last = keydown(input, { code: 'ArrowDown', metaKey: true });
      expect(last.defaultPrevented).toBe(true);
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });

    it('leaves a composing keydown alone', async () => {
      const { controller, input } = await setup();
      controller.open();
      const event = keydown(input, { code: 'ArrowDown', isComposing: true });
      expect(event.defaultPrevented).toBe(false);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });

    it('skips a keydown an earlier listener already prevented', async () => {
      const { controller, input, dialog } = await setup();
      controller.open();
      const prevent = (event: Event) => event.preventDefault();
      dialog.addEventListener('keydown', prevent, { capture: true });
      cleanups.push(() => dialog.removeEventListener('keydown', prevent, { capture: true }));
      const event = keydown(input, { code: 'ArrowDown' });
      expect(event.defaultPrevented).toBe(true);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });

    it('leaves a keyCode 229 keydown alone', async () => {
      const { controller, input } = await setup();
      controller.open();
      const event = keydown(input, { code: 'ArrowDown', keyCode: 229 } as KeyboardEventInit);
      expect(event.defaultPrevented).toBe(false);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });

    it.each(['Enter', 'Escape'])('consumes a repeated %s and stays open', async (code) => {
      const { controller, input, handler } = await setup();
      controller.open();
      const event = keydown(input, { code, repeat: true });
      expect(event.defaultPrevented).toBe(true);
      vi.advanceTimersByTime(0);
      expect(controller.getSnapshot()).toMatchObject({ open: true, selectedKey: SAVE });
      expect(handler).not.toHaveBeenCalled();
    });

    it('leaves Tab alone', async () => {
      const { controller, input } = await setup();
      controller.open();
      expect(keydown(input, { code: 'Tab' }).defaultPrevented).toBe(false);
    });

    it('closes on Escape and restores focus to the opener', async () => {
      const { controller, input, opener, dialog, registry, onOpenChange } = await setup();
      controller.open();
      expect(keydown(input, { code: 'Escape' }).defaultPrevented).toBe(true);
      expect(controller.getSnapshot()).toEqual({
        open: false,
        query: '',
        results: [],
        selectedKey: undefined,
      });
      expect(dialog.open).toBe(false);
      expect(registry.isSuspended).toBe(false);
      expect(document.activeElement).toBe(opener);
      expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });
  });

  describe('execute', () => {
    it('runs the command after closing, with focus back on the opener', async () => {
      const { controller, input, opener, dialog, registry, handler } = await setup();
      const seen: unknown[] = [];
      handler.mockImplementation((action: string) =>
        seen.push({
          action,
          dialogOpen: dialog.open,
          suspended: registry.isSuspended,
          focused: document.activeElement === opener,
        }),
      );
      controller.open();
      controller.move('next');
      keydown(input, { code: 'Enter' });
      expect(controller.getSnapshot().open).toBe(false);
      expect(handler).not.toHaveBeenCalled();
      vi.advanceTimersByTime(0);
      expect(seen).toEqual([
        { action: 'undo', dialogOpen: false, suspended: false, focused: true },
      ]);
    });

    it('runs once for Enter pressed twice', async () => {
      const { controller, input, handler } = await setup();
      controller.open();
      keydown(input, { code: 'Enter' });
      keydown(input, { code: 'Enter' });
      vi.advanceTimersByTime(0);
      expect(handler.mock.calls).toEqual([['save']]);
    });

    it('stays open for a key the pending query excludes', async () => {
      const { controller, input, handler, keys } = await setup();
      controller.open();
      type(input, 'format');
      controller.execute(SAVE);
      expect(controller.getSnapshot().open).toBe(true);
      expect(keys()).toEqual([FORMAT]);
      vi.advanceTimersByTime(100);
      expect(handler).not.toHaveBeenCalled();
    });

    it('executes the first match of a pending query', async () => {
      const { controller, input, handler } = await setup();
      controller.open();
      type(input, 'format');
      controller.execute();
      vi.advanceTimersByTime(0);
      expect(handler.mock.calls).toEqual([['format']]);
    });

    it('lets a command reopen the palette', async () => {
      const { controller, catalog, input } = await setup();
      catalog.addSource('palette', [
        { id: 'reopen', displayName: 'Reopen', execute: () => controller.open() },
      ]);
      controller.open();
      type(input, 'reopen');
      controller.execute(sourceKey('palette', 'reopen'));
      vi.advanceTimersByTime(0);
      expect(controller.getSnapshot()).toMatchObject({ open: true, query: '' });
      expect(input.value).toBe('');
    });

    it('still runs an accepted command after destroy', async () => {
      const { controller, handler } = await setup();
      controller.open();
      controller.execute();
      controller.destroy();
      vi.advanceTimersByTime(0);
      expect(handler.mock.calls).toEqual([['save']]);
    });
  });

  describe('pinned contexts', () => {
    it('keeps a context listed after it deactivates and runs it once reactivated', async () => {
      const { controller, registry, keys } = await setup();
      const deactivate = registry.activate(panel, () => {});
      controller.open();
      deactivate();
      expect(keys()).toEqual([SAVE, UNDO, FORMAT, TOGGLE]);
      const panelHandler = vi.fn();
      cleanups.push(registry.activate(panel, panelHandler));
      controller.execute(TOGGLE);
      vi.advanceTimersByTime(0);
      expect(panelHandler.mock.calls).toEqual([['toggle']]);
    });
  });

  describe('changes while open', () => {
    it('keeps the selected key when a shortcut changes', async () => {
      const { controller, registry } = await setup();
      controller.open();
      controller.move('next');
      registry.setShortcuts(editor, 'undo', [parseShortcut('mod+y', 'mac')]);
      const { selectedKey, results } = controller.getSnapshot();
      expect(selectedKey).toBe(UNDO);
      const undo = results.find((match) => match.command.key === UNDO);
      expect(undo?.command.shortcut && formatShortcut(undo.command.shortcut)).toBe('meta+y');
    });

    it('selects the first row when the selected row’s source is removed', async () => {
      const { controller, catalog, keys } = await setup();
      const remove = catalog.addSource('extra', [
        { id: 'one', displayName: 'One', execute: () => {} },
      ]);
      controller.open();
      controller.select(sourceKey('extra', 'one'));
      remove();
      expect(keys()).toEqual([SAVE, UNDO, FORMAT]);
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
    });
  });

  describe('reentrancy and focus', () => {
    it('stays open when onOpenChange(false) reopens, despite a stale close event', async () => {
      const { controller, dialog, onOpenChange } = await setup();
      onOpenChange.mockImplementation((open: boolean) => {
        if (!open) controller.open();
      });
      controller.open();
      controller.close();
      expect(controller.getSnapshot().open).toBe(true);
      expect(dialog.open).toBe(true);
      dialog.dispatchEvent(new Event('close'));
      expect(controller.getSnapshot().open).toBe(true);
      expect(onOpenChange.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('keeps the new session open when a subscriber reopens during close', async () => {
      const { controller, dialog } = await setup();
      let reopened = false;
      controller.subscribe(() => {
        if (!controller.getSnapshot().open && !reopened) {
          reopened = true;
          controller.open();
        }
      });
      controller.open();
      controller.close();
      expect(controller.getSnapshot().open).toBe(true);
      expect(dialog.open).toBe(true);
    });

    it('closes the dialog and rethrows when showModal throws after opening', async () => {
      const { controller, dialog, registry } = await setup();
      vi.spyOn(dialog, 'showModal').mockImplementation(() => {
        dialog.setAttribute('open', '');
        throw new Error('boom');
      });
      expect(() => controller.open()).toThrow('boom');
      expect(registry.isSuspended).toBe(false);
      expect(controller.getSnapshot().open).toBe(false);
      expect(dialog.open).toBe(false);
    });

    it('reports only the close when a subscriber closes on the open snapshot', async () => {
      const { controller, onOpenChange } = await setup();
      controller.subscribe(() => {
        if (controller.getSnapshot().open) controller.close();
      });
      controller.open();
      expect(controller.getSnapshot().open).toBe(false);
      expect(onOpenChange.mock.calls).toEqual([[false]]);
    });

    it('drops the command when a subscriber closes during the execute refresh', async () => {
      const { controller, input, handler } = await setup();
      controller.open();
      type(input, 'format');
      controller.subscribe(() => {
        if (controller.getSnapshot().open) controller.close();
      });
      controller.execute();
      vi.advanceTimersByTime(0);
      expect(controller.getSnapshot().open).toBe(false);
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not focus the opener after it was removed', async () => {
      const { controller, opener } = await setup();
      controller.open();
      opener.remove();
      const focus = vi.spyOn(opener, 'focus');
      controller.close();
      expect(focus).not.toHaveBeenCalled();
      expect(controller.getSnapshot().open).toBe(false);
    });

    it('leaves focus alone when it moved outside the dialog', async () => {
      const { controller } = await setup();
      const other = append('button');
      controller.open();
      other.focus();
      controller.close();
      expect(document.activeElement).toBe(other);
    });
  });

  describe('held input', () => {
    it('guards a held Enter after executing', async () => {
      const { controller, input } = await setup();
      controller.open();
      keydown(input, { code: 'Enter' });
      vi.advanceTimersByTime(0);
      expect(keydown(window, { code: 'Enter', repeat: true }).defaultPrevented).toBe(true);
      expect(keydown(window, { code: 'KeyA' }).defaultPrevented).toBe(false);
    });

    it('does not guard a key pressed and released during the session', async () => {
      const { controller, input } = await setup();
      controller.open();
      keydown(input, { code: 'KeyA' });
      input.dispatchEvent(new KeyboardEvent('keyup', { ...init, code: 'KeyA' }));
      keydown(input, { code: 'Enter' });
      vi.advanceTimersByTime(0);
      expect(keydown(window, { code: 'KeyA', repeat: true }).defaultPrevented).toBe(false);
    });

    it('guards held keys when destroyed', async () => {
      const { controller, input } = await setup();
      controller.open();
      keydown(input, { code: 'KeyB' });
      controller.destroy();
      expect(keydown(window, { code: 'KeyB', repeat: true }).defaultPrevented).toBe(true);
    });
  });

  describe('pointer', () => {
    it('selects a row on pointermove except for touch', async () => {
      const { controller, row } = await setup();
      controller.open();
      const { title } = row(FORMAT);
      pointer(title, 'pointermove', { pointerType: 'touch' });
      expect(controller.getSnapshot().selectedKey).toBe(SAVE);
      pointer(title, 'pointermove', { pointerType: 'mouse' });
      expect(controller.getSnapshot().selectedKey).toBe(FORMAT);
    });

    it('executes a clicked row', async () => {
      const { controller, row, handler } = await setup();
      controller.open();
      const { title } = row(UNDO);
      expect(mouse(title, 'mousedown').defaultPrevented).toBe(true);
      mouse(title, 'mouseup');
      const pageClick = vi.fn();
      document.addEventListener('click', pageClick);
      cleanups.push(() => document.removeEventListener('click', pageClick));
      expect(mouse(title, 'click').defaultPrevented).toBe(true);
      expect(pageClick).not.toHaveBeenCalled();
      expect(controller.getSnapshot().open).toBe(false);
      vi.advanceTimersByTime(0);
      expect(handler.mock.calls).toEqual([['undo']]);
    });

    it('prevents mousedown outside the input only', async () => {
      const { controller, empty, input } = await setup();
      controller.open();
      expect(mouse(empty, 'mousedown').defaultPrevented).toBe(true);
      expect(mouse(input, 'mousedown').defaultPrevented).toBe(false);
    });

    it('closes on a backdrop click outside the dialog rect only', async () => {
      const { controller, dialog } = await setup();
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 200, 200));
      controller.open();
      pointer(dialog, 'pointerdown', { clientX: 150, clientY: 150 });
      mouse(dialog, 'click', { clientX: 150, clientY: 150 });
      expect(controller.getSnapshot().open).toBe(true);
      pointer(dialog, 'pointerdown', { clientX: 150, clientY: 150 });
      mouse(dialog, 'click', { clientX: 10, clientY: 10 });
      expect(controller.getSnapshot().open).toBe(true);
      pointer(dialog, 'pointerdown', { clientX: 10, clientY: 10 });
      mouse(dialog, 'click', { clientX: 150, clientY: 150 });
      expect(controller.getSnapshot().open).toBe(true);
      pointer(dialog, 'pointerdown', { clientX: 10, clientY: 10 });
      mouse(dialog, 'click', { clientX: 10, clientY: 10 });
      expect(controller.getSnapshot().open).toBe(false);
    });
  });

  describe('native dialog events', () => {
    it('prevents cancel', async () => {
      const { controller, dialog } = await setup();
      controller.open();
      const event = new Event('cancel', { cancelable: true });
      dialog.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(controller.getSnapshot().open).toBe(true);
    });

    it('closes when the dialog closes natively', async () => {
      const { controller, dialog, onOpenChange, registry } = await setup();
      controller.open();
      dialog.close();
      expect(controller.getSnapshot().open).toBe(false);
      expect(registry.isSuspended).toBe(false);
      expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });
  });

  describe('destroy', () => {
    it('releases the suspension silently', async () => {
      const { controller, registry, dialog, onOpenChange } = await setup();
      controller.open();
      onOpenChange.mockClear();
      controller.destroy();
      expect(registry.isSuspended).toBe(false);
      expect(dialog.open).toBe(false);
      expect(onOpenChange).not.toHaveBeenCalled();
    });

    it('leaves the controller usable', async () => {
      const { controller, dialog } = await setup();
      controller.open();
      controller.destroy();
      controller.open();
      expect(controller.getSnapshot().open).toBe(true);
      expect(dialog.open).toBe(true);
    });
  });
});
