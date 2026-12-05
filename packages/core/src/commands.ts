import { filterCommands } from './command-filter';
import type { ActionRef } from './context';
import { Emitter } from './emitter';
import { consoleLogger, type Logger, type ShortcutRegistry } from './registry';
import type { Shortcut } from './shortcut';

export interface CommandDefinition {
  readonly id: string;
  readonly displayName: string;
  readonly subtitle?: string | undefined;
  readonly keywords?: readonly string[] | undefined;
  readonly shortcut?: Shortcut | undefined;
  readonly execute: () => void;
}

export interface Command {
  // Opaque and unique within a list.
  readonly key: string;
  readonly displayName: string;
  readonly subtitle: string | undefined;
  readonly keywords: readonly string[];
  readonly shortcut: Shortcut | undefined;
  readonly action: ActionRef | undefined;
  readonly execute: () => void;
}

export interface CommandMatch {
  readonly command: Command;
  readonly score: number;
  // Code-point indices into command.displayName.
  readonly highlight: readonly number[];
}

export type CommandSource =
  readonly CommandDefinition[] | ((query: string) => readonly CommandDefinition[]);

export interface CommandListOptions {
  readonly contextIds?: Iterable<string> | undefined;
}

export interface CommandCatalogOptions {
  readonly logger?: Logger | undefined;
}

export interface CommandCatalog {
  readonly registry: ShortcutRegistry;
  addSource(id: string, source: CommandSource): () => void;
  invalidate(): void;
  commands(query: string, options?: CommandListOptions | undefined): readonly CommandMatch[];
  subscribe(listener: () => void): () => void;
}

export function registryCommands(
  registry: ShortcutRegistry,
  options?: (CommandListOptions & { readonly logger?: Logger | undefined }) | undefined,
): Command[] {
  const logger = options?.logger ?? consoleLogger;
  const ids = new Set([
    ...(options?.contextIds ?? []),
    ...registry.getSnapshot().activations.map((activation) => activation.contextId),
    ...registry.contexts.filter((context) => context.scope === 'global').map((c) => c.id),
  ]);
  const contexts = new Map(registry.contexts.map((context) => [context.id, context]));
  return registry.bindings(ids).groups.flatMap((group) => {
    const context = contexts.get(group.contextId);
    return group.entries.flatMap((entry): Command[] => {
      const definition = context?.actions[entry.actionId];
      if (definition === undefined || !definition.includeInPalette) return [];
      const ref: ActionRef = { contextId: entry.contextId, actionId: entry.actionId };
      return [
        {
          key: JSON.stringify(['action', ref.contextId, ref.actionId]),
          displayName: entry.displayName,
          subtitle: entry.description ?? group.displayName,
          keywords: definition.keywords,
          shortcut: entry.shortcuts[0],
          action: ref,
          execute: () => {
            const live = registry
              .activeBindings()
              .groups.some(
                (g) =>
                  g.contextId === ref.contextId &&
                  g.entries.some((e) => e.actionId === ref.actionId),
              );
            if (live) registry.dispatchRef(ref);
            else {
              logger.warn(
                `command "${ref.actionId}" not run: context "${ref.contextId}" is not active`,
              );
            }
          },
        },
      ];
    });
  });
}

interface Source {
  readonly id: string;
  readonly source: CommandSource;
}

export function createCommandCatalog(
  registry: ShortcutRegistry,
  options?: CommandCatalogOptions | undefined,
): CommandCatalog {
  const logger = options?.logger ?? consoleLogger;
  const emitter = new Emitter<void>();
  const warned = new Map<string, Set<string>>();
  let sources: readonly Source[] = [];
  let unsubscribeRegistry: (() => void) | undefined;

  const warnOnce = (sourceId: string, message: string): void => {
    const messages = warned.get(sourceId) ?? new Set<string>();
    if (messages.has(message)) return;
    warned.set(sourceId, messages.add(message));
    logger.warn(`command source "${sourceId}" skipped: ${message}`);
  };

  const sourceCommands = (entry: Source, query: string): Command[] => {
    let definitions: readonly CommandDefinition[];
    try {
      definitions = typeof entry.source === 'function' ? entry.source(query) : entry.source;
    } catch (error) {
      warnOnce(
        entry.id,
        `provider threw: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
    if (!Array.isArray(definitions)) {
      warnOnce(entry.id, 'provider did not return a list');
      return [];
    }
    const seen = new Set<string>();
    const invalid = definitions.find((definition) => {
      if (definition.id === '' || seen.has(definition.id)) return true;
      seen.add(definition.id);
      return false;
    });
    if (invalid !== undefined) {
      warnOnce(
        entry.id,
        invalid.id === '' ? 'empty command id' : `duplicate command id "${invalid.id}"`,
      );
      return [];
    }
    return definitions.map((definition) => ({
      key: JSON.stringify(['source', entry.id, definition.id]),
      displayName: definition.displayName,
      subtitle: definition.subtitle,
      keywords: definition.keywords ?? [],
      shortcut: definition.shortcut,
      action: undefined,
      execute: definition.execute,
    }));
  };

  return {
    registry,
    addSource(id, source) {
      if (id === '') throw new Error('Command source id must not be empty');
      if (sources.some((entry) => entry.id === id)) {
        throw new Error(`Command source "${id}" is already registered`);
      }
      const entry: Source = { id, source };
      sources = [...sources, entry];
      emitter.emit();
      return () => {
        if (!sources.includes(entry)) return;
        sources = sources.filter((other) => other !== entry);
        warned.delete(entry.id);
        emitter.emit();
      };
    },
    invalidate: () => emitter.emit(),
    commands(query, listOptions) {
      const trimmed = query.trim();
      const all = [
        ...registryCommands(registry, { contextIds: listOptions?.contextIds, logger }),
        ...sources.flatMap((entry) => sourceCommands(entry, trimmed)),
      ];
      return filterCommands(all, trimmed);
    },
    subscribe(listener) {
      const unsubscribe = emitter.subscribe(listener);
      if (unsubscribeRegistry === undefined) {
        unsubscribeRegistry = registry.subscribe(() => emitter.emit());
      }
      return () => {
        unsubscribe();
        if (!emitter.hasListeners) {
          unsubscribeRegistry?.();
          unsubscribeRegistry = undefined;
        }
      };
    },
  };
}
