import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactElement,
  type RefCallback,
} from 'react';
import {
  shortcutLabel,
  splitHighlight,
  type CommandCatalog,
  type CommandMatch,
  type CommandSource,
  type KeyboardLayout,
  type Platform,
} from '@shortcutkit/core';
import {
  createCommandPaletteController,
  type CommandNavigation,
  type CommandPaletteSnapshot,
} from '@shortcutkit/dom';
import { useLatest } from './latest';
import { useLayoutSnapshot, useShortcutKit } from './provider';

export interface UseCommandPaletteOptions {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly debounceMs?: number | undefined;
}

export type UseCommandPaletteResult = CommandPaletteSnapshot & {
  readonly dialogRef: RefCallback<HTMLDialogElement>;
  readonly inputRef: RefCallback<HTMLInputElement>;
  select(key: string): void;
  move(direction: CommandNavigation): void;
  execute(key?: string | undefined): void;
};

function useNodeRef<T>(): [{ readonly current: T | undefined }, RefCallback<T>] {
  const node = useRef<T | undefined>(undefined);
  const setNode = useCallback<RefCallback<T>>((value) => {
    node.current = value ?? undefined;
  }, []);
  return [node, setNode];
}

export function useCommandPalette(
  catalog: CommandCatalog,
  options: UseCommandPaletteOptions,
): UseCommandPaletteResult {
  const latest = useLatest(options);
  const [dialog, dialogRef] = useNodeRef<HTMLDialogElement>();
  const [input, inputRef] = useNodeRef<HTMLInputElement>();
  const controller = useMemo(
    () =>
      createCommandPaletteController(catalog, {
        onOpenChange: (open) => {
          if (open !== latest.current.open) latest.current.onOpenChange(open);
        },
        get debounceMs() {
          return latest.current.debounceMs;
        },
        get dialog() {
          return dialog.current;
        },
        get input() {
          return input.current;
        },
      }),
    [catalog, latest, dialog, input],
  );

  useEffect(() => () => controller.destroy(), [controller]);

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  const { open } = options;
  useEffect(() => {
    const isOpen = controller.getSnapshot().open;
    if (open === isOpen) return;
    if (open) controller.open();
    else controller.close();
  }, [open, controller]);

  return useMemo(
    () => ({
      ...snapshot,
      dialogRef,
      inputRef,
      select: controller.select,
      move: controller.move,
      execute: controller.execute,
    }),
    [snapshot, dialogRef, inputRef, controller],
  );
}

export interface CommandPaletteProps {
  readonly catalog: CommandCatalog;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly label?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly emptyText?: string | undefined;
  readonly formatCount?: ((count: number) => string) | undefined;
  readonly className?: string | undefined;
}

const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

function defaultFormatCount(count: number): string {
  return `${count} commands found`;
}

function useOptionIds(): (key: string) => string {
  const prefix = useId();
  const numbers = useRef(new Map<string, number>());
  return (key) => {
    const known = numbers.current.get(key);
    const number = known ?? numbers.current.size;
    if (known === undefined) numbers.current.set(key, number);
    return `${prefix}-${number}`;
  };
}

interface CommandRowProps {
  readonly match: CommandMatch;
  readonly id: string;
  readonly selected: boolean;
  readonly platform: Platform;
  readonly layout: KeyboardLayout;
}

const CommandRow = memo(function CommandRow({
  match: { command, highlight },
  id,
  selected,
  platform,
  layout,
}: CommandRowProps): ReactElement {
  return (
    <li
      className="command-palette-item"
      role="option"
      id={id}
      aria-selected={selected}
      data-selected={selected}
      data-command-key={command.key}
    >
      <span className="command-palette-title">
        {splitHighlight(command.displayName, highlight).map((part, index) =>
          part.matched ? (
            <mark key={index} className="command-palette-match">
              {part.text}
            </mark>
          ) : (
            part.text
          ),
        )}
      </span>
      {command.subtitle !== undefined && (
        <span className="command-palette-subtitle">{command.subtitle}</span>
      )}
      {command.shortcut !== undefined && (
        <kbd className="command-palette-shortcut">
          {shortcutLabel(command.shortcut, { platform, layout })}
        </kbd>
      )}
    </li>
  );
});

// Controlled: the controller also closes itself on execute, Escape and backdrop clicks, so the
// parent must set `open` to false in onOpenChange(false).
export function CommandPalette({
  catalog,
  open,
  onOpenChange,
  label = 'Command palette',
  placeholder = 'Search commands',
  emptyText = 'No commands found',
  formatCount = defaultFormatCount,
  className,
}: CommandPaletteProps): ReactElement {
  const { registry } = useShortcutKit();
  const layout = useLayoutSnapshot();
  const listId = useId();
  const optionId = useOptionIds();
  const list = useRef<HTMLUListElement | null>(null);
  const {
    open: isOpen,
    results,
    selectedKey,
    dialogRef,
    inputRef,
  } = useCommandPalette(catalog, { open, onOpenChange });

  useEffect(() => {
    if (selectedKey === undefined) return;
    const row = Array.from(list.current?.children ?? []).find(
      (child) => child.getAttribute('data-command-key') === selectedKey,
    );
    if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);

  const empty = isOpen && results.length === 0;
  const status = !isOpen ? '' : empty ? emptyText : formatCount(results.length);

  return (
    <dialog
      ref={dialogRef}
      className={className === undefined ? 'command-palette' : `command-palette ${className}`}
      aria-label={label}
    >
      <input
        ref={inputRef}
        className="command-palette-input"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-activedescendant={selectedKey === undefined ? undefined : optionId(selectedKey)}
        aria-autocomplete="list"
        aria-label={placeholder}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
      />
      <ul ref={list} id={listId} className="command-palette-list" role="listbox" aria-label={label}>
        {results.map((match) => (
          <CommandRow
            key={match.command.key}
            match={match}
            id={optionId(match.command.key)}
            selected={match.command.key === selectedKey}
            platform={registry.platform}
            layout={layout}
          />
        ))}
      </ul>
      {empty && <p className="command-palette-empty">{emptyText}</p>}
      <div role="status" className="command-palette-status" style={VISUALLY_HIDDEN}>
        {status}
      </div>
    </dialog>
  );
}

export function useCommandSource(catalog: CommandCatalog, id: string, source: CommandSource): void {
  const latest = useLatest(source);
  useEffect(
    () =>
      catalog.addSource(id, (query) => {
        const current = latest.current;
        return typeof current === 'function' ? current(query) : current;
      }),
    [catalog, id, latest],
  );

  const previous = useRef(source);
  useEffect(() => {
    if (previous.current === source) return;
    previous.current = source;
    catalog.invalidate();
  }, [catalog, source]);
}
