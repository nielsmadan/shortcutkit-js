import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShortcutRegistry } from '../src/registry';
import {
  createCommandCatalog,
  defineContext,
  filterCommands,
  formatShortcut,
  parseShortcut,
  registryCommands,
  sameCommandMatches,
  splitHighlight,
  type ActionFiredEvent,
  type Command,
  type CommandDefinition,
  type ShortcutContext,
} from '../src';

const editor = defineContext({
  id: 'editor',
  displayName: 'Editor',
  actions: {
    save: {
      displayName: 'Save File',
      defaults: ['mod+s', 'ctrl+s'],
      keywords: ['write', 'persist'],
    },
    undo: { displayName: 'Undo', description: 'Revert the last edit', defaults: 'mod+z' },
    format: { displayName: 'Format Document' },
    hidden: { displayName: 'Hidden', includeInPalette: false, defaults: 'mod+h' },
  },
});

const canvas = defineContext({
  id: 'canvas',
  actions: { zoom: { displayName: 'Zoom In', defaults: 'mod+equal' } },
});

const app = defineContext({
  id: 'app',
  scope: 'global',
  displayName: 'App',
  actions: { quit: { displayName: 'Quit App', defaults: 'mod+q' } },
});

function make(contexts: readonly ShortcutContext[] = [editor, canvas, app]) {
  const logger = { warn: vi.fn(), error: vi.fn() };
  const registry = new ShortcutRegistry({ contexts, platform: 'mac', logger });
  const events: ActionFiredEvent[] = [];
  registry.onActionFired((event) => events.push(event));
  return { registry, logger, events };
}

const names = (commands: readonly Command[]) => commands.map((command) => command.displayName);

const definition = (id: string, displayName = id, extra: Partial<CommandDefinition> = {}) => ({
  id,
  displayName,
  execute: () => {},
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('palette fields on an action', () => {
  it('defaults to included with no keywords', () => {
    expect(editor.actions.undo.includeInPalette).toBe(true);
    expect(editor.actions.undo.keywords).toEqual([]);
  });

  it('keeps explicit values', () => {
    expect(editor.actions.hidden.includeInPalette).toBe(false);
    expect(editor.actions.save.keywords).toEqual(['write', 'persist']);
  });
});

describe('registryCommands', () => {
  it('lists active locals and all globals in registration order, unbound actions included', () => {
    const { registry } = make();
    registry.activate(editor, () => {});
    expect(names(registryCommands(registry))).toEqual([
      'Save File',
      'Undo',
      'Format Document',
      'Quit App',
    ]);
  });

  it('lists only globals when nothing is active', () => {
    const { registry } = make();
    expect(names(registryCommands(registry))).toEqual(['Quit App']);
  });

  it('lists a context named in contextIds although it is inactive', () => {
    const { registry } = make();
    registry.activate(editor, () => {});
    expect(names(registryCommands(registry, { contextIds: ['canvas'] }))).toEqual([
      'Save File',
      'Undo',
      'Format Document',
      'Zoom In',
      'Quit App',
    ]);
  });

  it('falls back from the description to the context name for the subtitle', () => {
    const { registry } = make();
    registry.activate(editor, () => {});
    const commands = registryCommands(registry);
    expect(commands.map((command) => command.subtitle)).toEqual([
      'Editor',
      'Revert the last edit',
      'Editor',
      'App',
    ]);
  });

  it('carries the first effective shortcut and follows an override', () => {
    const { registry } = make();
    registry.activate(editor, () => {});
    const shortcutOf = (name: string) => {
      const shortcut = registryCommands(registry).find((c) => c.displayName === name)?.shortcut;
      return shortcut === undefined ? undefined : formatShortcut(shortcut);
    };
    expect(shortcutOf('Save File')).toBe('meta+s');
    expect(shortcutOf('Format Document')).toBeUndefined();
    registry.setShortcuts(editor, 'save', [parseShortcut('mod+shift+s', 'mac')]);
    expect(shortcutOf('Save File')).toBe('shift+meta+s');
  });

  it('gives each command a distinct key, an action ref and its keywords', () => {
    const { registry } = make();
    registry.activate(editor, () => {});
    const [save] = registryCommands(registry);
    expect(save?.action).toEqual({ contextId: 'editor', actionId: 'save' });
    expect(save?.key).toBe(JSON.stringify(['action', 'editor', 'save']));
    expect(save?.keywords).toEqual(['write', 'persist']);
  });

  it('runs the active handler as a programmatic action', () => {
    const { registry, events } = make();
    const handler = vi.fn();
    registry.activate(editor, handler);
    registryCommands(registry)[0]?.execute();
    expect(handler).toHaveBeenCalledWith('save');
    expect(events).toEqual([{ contextId: 'editor', actionId: 'save', source: 'programmatic' }]);
  });

  it('warns instead of running once the context has deactivated', () => {
    const { registry, logger } = make();
    const handler = vi.fn();
    const deactivate = registry.activate(editor, handler);
    const command = registryCommands(registry, { logger })[0];
    deactivate();
    command?.execute();
    expect(handler).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      'command "save" not run: context "editor" is not active',
    );
  });
});

describe('filterCommands', () => {
  const list = (): Command[] => {
    const { registry } = make();
    registry.activate(editor, () => {});
    return registryCommands(registry);
  };

  it('keeps the order for an empty or whitespace query', () => {
    const commands = list();
    for (const query of ['', '   ']) {
      const matches = filterCommands(commands, query);
      expect(names(matches.map((m) => m.command))).toEqual(names(commands));
      expect(matches.every((m) => m.score === 0 && m.highlight.length === 0)).toBe(true);
    }
  });

  it('ranks a better match first and keeps ties in original order', () => {
    const commands: Command[] = ['Open Tab', 'Tab', 'Open Tabs'].map((displayName, i) => ({
      key: String(i),
      displayName,
      subtitle: undefined,
      keywords: [],
      shortcut: undefined,
      action: undefined,
      execute: () => {},
    }));
    expect(names(filterCommands(commands, 'tab').map((m) => m.command))).toEqual([
      'Tab',
      'Open Tab',
      'Open Tabs',
    ]);
  });

  it('matches case-insensitively and highlights the display name', () => {
    const [match] = filterCommands(list(), 'UND');
    expect(match?.command.displayName).toBe('Undo');
    expect(match?.highlight).toEqual([0, 1, 2]);
  });

  it('matches on the subtitle without highlighting', () => {
    const [match] = filterCommands(list(), 'revert');
    expect(match?.command.displayName).toBe('Undo');
    expect(match?.highlight).toEqual([]);
  });

  it('matches on a keyword with an empty highlight', () => {
    const [match] = filterCommands(list(), 'persist');
    expect(match?.command.displayName).toBe('Save File');
    expect(match?.highlight).toEqual([]);
  });

  it('does not search shortcut text', () => {
    expect(filterCommands(list(), 'meta+z')).toEqual([]);
  });

  it('gives no highlight when lowercasing changes the code-point count', () => {
    const command: Command = {
      key: 'k',
      displayName: 'İstanbul',
      subtitle: undefined,
      keywords: [],
      shortcut: undefined,
      action: undefined,
      execute: () => {},
    };
    const [match] = filterCommands([command], 'stan');
    expect(match?.command.key).toBe('k');
    expect(match?.highlight).toEqual([]);
  });
});

describe('createCommandCatalog', () => {
  it('lists registry commands before sources, and sources in registration order', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    catalog.addSource('b', [definition('b1', 'Beta')]);
    catalog.addSource('a', [definition('a1', 'Alpha')]);
    expect(names(catalog.commands('').map((m) => m.command))).toEqual([
      'Quit App',
      'Beta',
      'Alpha',
    ]);
  });

  it('passes contextIds through to the registry commands', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    expect(names(catalog.commands('', { contextIds: ['canvas'] }).map((m) => m.command))).toContain(
      'Zoom In',
    );
  });

  it('skips a provider that returns a non-list, warning once', () => {
    const { registry, logger } = make();
    const catalog = createCommandCatalog(registry, { logger });
    catalog.addSource('bad', (() => undefined) as never);
    expect(names(catalog.commands('').map((m) => m.command))).toEqual(['Quit App']);
    catalog.commands('');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      'command source "bad" skipped: provider did not return a list',
    );
  });

  it('passes a provider the trimmed query and filters its output', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    const provider = vi.fn((query: string) => [
      definition('r', `Result ${query}`),
      definition('x', 'Other'),
    ]);
    catalog.addSource('p', provider);
    const matches = catalog.commands('  res  ');
    expect(provider).toHaveBeenCalledWith('res');
    expect(names(matches.map((m) => m.command))).toEqual(['Result res']);
  });

  it('defaults subtitle, keywords and shortcut for a source command', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    catalog.addSource('s', [definition('one')]);
    const command = catalog.commands('one')[0]?.command;
    expect(command).toMatchObject({
      key: JSON.stringify(['source', 's', 'one']),
      subtitle: undefined,
      keywords: [],
      shortcut: undefined,
      action: undefined,
    });
  });

  it('throws on an empty or duplicate source id', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    expect(() => catalog.addSource('', [])).toThrow(/empty/);
    catalog.addSource('s', []);
    expect(() => catalog.addSource('s', [])).toThrow(/already registered/);
  });

  it('skips a throwing provider, lists the others and warns once', () => {
    const { registry, logger } = make();
    const catalog = createCommandCatalog(registry, { logger });
    catalog.addSource('bad', () => {
      throw new Error('boom');
    });
    catalog.addSource('good', [definition('g', 'Good')]);
    expect(names(catalog.commands('').map((m) => m.command))).toEqual(['Quit App', 'Good']);
    catalog.commands('');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith('command source "bad" skipped: provider threw: boom');
  });

  it('warns once per distinct message, and again after the source is re-added', () => {
    const { registry, logger } = make();
    const catalog = createCommandCatalog(registry, { logger });
    const provider = (query: string) => {
      throw new Error(`bad ${query}`);
    };
    const remove = catalog.addSource('bad', provider);
    catalog.commands('a');
    catalog.commands('b');
    catalog.commands('a');
    expect(logger.warn.mock.calls).toEqual([
      ['command source "bad" skipped: provider threw: bad a'],
      ['command source "bad" skipped: provider threw: bad b'],
    ]);
    remove();
    catalog.addSource('bad', provider);
    catalog.commands('a');
    expect(logger.warn).toHaveBeenLastCalledWith(
      'command source "bad" skipped: provider threw: bad a',
    );
    expect(logger.warn).toHaveBeenCalledTimes(3);
  });

  it('skips a source with a duplicate command id and logs it', () => {
    const { registry, logger } = make();
    const catalog = createCommandCatalog(registry, { logger });
    catalog.addSource('dup', [definition('a'), definition('a')]);
    expect(names(catalog.commands('').map((m) => m.command))).toEqual(['Quit App']);
    expect(logger.warn).toHaveBeenCalledWith(
      'command source "dup" skipped: duplicate command id "a"',
    );
  });

  it('skips a source with an empty command id and logs it', () => {
    const { registry, logger } = make();
    const catalog = createCommandCatalog(registry, { logger });
    catalog.addSource('e', [definition('')]);
    expect(catalog.commands('').length).toBe(1);
    expect(logger.warn).toHaveBeenCalledWith('command source "e" skipped: empty command id');
  });

  it('gives the same command id in two sources distinct keys', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    catalog.addSource('s1', [definition('same', 'One')]);
    catalog.addSource('s2', [definition('same', 'Two')]);
    const keys = catalog.commands('').map((m) => m.command.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('removes a source, and the remover is idempotent', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    const remove = catalog.addSource('s', [definition('x', 'Extra')]);
    remove();
    catalog.addSource('s', [definition('y', 'Why')]);
    remove();
    expect(names(catalog.commands('').map((m) => m.command))).toEqual(['Quit App', 'Why']);
  });

  it('notifies on add, remove, invalidate and a registry change', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    const listener = vi.fn();
    catalog.subscribe(listener);
    const remove = catalog.addSource('s', []);
    expect(listener).toHaveBeenCalledTimes(1);
    remove();
    expect(listener).toHaveBeenCalledTimes(2);
    catalog.invalidate();
    expect(listener).toHaveBeenCalledTimes(3);
    registry.setShortcuts(app, 'quit', [parseShortcut('mod+w', 'mac')]);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('follows the registry only while it has listeners', () => {
    const { registry } = make();
    const subscribe = vi.spyOn(registry, 'subscribe');
    const catalog = createCommandCatalog(registry);
    expect(subscribe).not.toHaveBeenCalled();
    const stop = catalog.subscribe(() => {});
    expect(subscribe).toHaveBeenCalledTimes(1);
    stop();
    const listener = vi.fn();
    registry.setShortcuts(app, 'quit', [parseShortcut('mod+w', 'mac')]);
    catalog.subscribe(listener);
    expect(subscribe).toHaveBeenCalledTimes(2);
    registry.setShortcuts(app, 'quit', [parseShortcut('mod+e', 'mac')]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps notifying other listeners when one throws', () => {
    const { registry } = make();
    const catalog = createCommandCatalog(registry);
    const second = vi.fn();
    catalog.subscribe(() => {
      throw new Error('listener');
    });
    catalog.subscribe(second);
    catalog.invalidate();
    expect(second).toHaveBeenCalledTimes(1);
    expect(() => vi.runAllTimers()).toThrow('listener');
  });
});

describe('splitHighlight', () => {
  it('splits into consecutive matched and unmatched runs', () => {
    expect(splitHighlight('Save File', [0, 1, 5])).toEqual([
      { text: 'Sa', matched: true },
      { text: 've ', matched: false },
      { text: 'F', matched: true },
      { text: 'ile', matched: false },
    ]);
  });

  it('indexes by code point across a non-BMP character', () => {
    expect(splitHighlight('a😀b', [1])).toEqual([
      { text: 'a', matched: false },
      { text: '😀', matched: true },
      { text: 'b', matched: false },
    ]);
  });

  it('returns one unmatched run without a highlight', () => {
    expect(splitHighlight('Undo', [])).toEqual([{ text: 'Undo', matched: false }]);
  });
});

describe('sameCommandMatches', () => {
  const build = (subtitle: string) => {
    const { registry } = make();
    return createCommandCatalog(registry)
      .commands('')
      .map((match) => ({
        ...match,
        command: { ...match.command, subtitle },
      }));
  };

  it('is true for equal lists and false for a changed subtitle', () => {
    expect(sameCommandMatches(build('a'), build('a'))).toBe(true);
    expect(sameCommandMatches(build('a'), build('b'))).toBe(false);
  });

  it.each([
    ['key', (c: Command) => ({ ...c, key: 'other' })],
    ['displayName', (c: Command) => ({ ...c, displayName: 'Other' })],
    ['shortcut', (c: Command) => ({ ...c, shortcut: parseShortcut('mod+9', 'mac') })],
  ])('is false for a changed %s', (_name, change) => {
    const base = build('a');
    const changed = base.map((m) => ({ ...m, command: change(m.command) }));
    expect(sameCommandMatches(base, changed)).toBe(false);
  });

  it('is false for a changed highlight', () => {
    const base = build('a').map((m) => ({ ...m, highlight: [0] }));
    const changed = base.map((m) => ({ ...m, highlight: [1] }));
    expect(sameCommandMatches(base, changed)).toBe(false);
  });

  it('is false for a different length', () => {
    expect(sameCommandMatches(build('a'), [])).toBe(false);
  });
});
