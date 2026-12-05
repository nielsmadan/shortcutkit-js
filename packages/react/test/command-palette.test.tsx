// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  createCommandCatalog,
  createRegistry,
  defineContext,
  type CommandCatalog,
  type CommandDefinition,
  type CommandSource,
  type ShortcutRegistry,
} from '@shortcutkit/core';
import { useMemo, useState, type ReactElement } from 'react';
import {
  CommandPalette,
  useCommandPalette,
  useCommandSource,
  useFocusShortcutContext,
} from '../src';
import { strictProvider } from './helpers';

const editor = defineContext({
  id: 'editor',
  displayName: 'Editor',
  actions: {
    save: { displayName: 'Save File', description: 'Write to disk', defaults: 'mod+s' },
    open: { displayName: 'Open File', defaults: 'mod+o' },
    close: { displayName: 'Close Tab' },
  },
});

const field = defineContext({
  id: 'field',
  displayName: 'Field',
  actions: { clear: { displayName: 'Clear Field' } },
});

let registry: ShortcutRegistry;
let catalog: CommandCatalog;
let handler: Mock<(action: string) => void>;

beforeEach(async () => {
  registry = await createRegistry({ contexts: [editor, field], platform: 'mac' });
  catalog = createCommandCatalog(registry);
  handler = vi.fn<(action: string) => void>();
  registry.activate(editor, handler);
  vi.useFakeTimers();
  // Testing Library's asyncWrapper only advances fake timers when a global `jest` exists
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
});

afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event('blur'));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderWrapped(ui: ReactElement) {
  return render(ui, { wrapper: strictProvider({ registry, input: false }) });
}

function renderPalette(initialOpen = true) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  function Host() {
    const [open, setOpen] = useState(initialOpen);
    return (
      <>
        <button data-testid="toggle" onClick={() => setOpen((value) => !value)} />
        <CommandPalette
          catalog={catalog}
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        />
      </>
    );
  }
  const result = renderWrapped(<Host />);
  return { ...result, onOpenChange };
}

const options = () => screen.queryAllByRole('option', { hidden: true });
const titles = () =>
  options().map((option) => option.querySelector('.command-palette-title')?.textContent);
const input = () => screen.getByRole('combobox', { hidden: true }) as HTMLInputElement;
const dialog = () => document.querySelector('dialog') as HTMLDialogElement;

function type(text: string) {
  act(() => {
    input().value = text;
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(100);
  });
}

function press(code: string) {
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
  });
}

describe('open prop', () => {
  it('does not report a parent-driven open back through onOpenChange', () => {
    const { onOpenChange } = renderPalette(false);
    fireEvent.click(screen.getByTestId('toggle'));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(dialog().open).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
  });
});

describe('rendering', () => {
  it('opens with an option per registry action', () => {
    renderPalette();
    expect(dialog().open).toBe(true);
    expect(titles()).toEqual(['Save File', 'Open File', 'Close Tab']);
  });

  it('shows the subtitle and shortcut label', () => {
    renderPalette();
    const [save, open, close] = options();
    expect(save?.querySelector('.command-palette-subtitle')?.textContent).toBe('Write to disk');
    expect(save?.querySelector('.command-palette-shortcut')?.textContent).toBe('⌘S');
    expect(open?.querySelector('.command-palette-subtitle')?.textContent).toBe('Editor');
    expect(close?.querySelector('.command-palette-shortcut')).toBeNull();
  });

  it('filters while typing and marks the match', () => {
    renderPalette();
    type('save');
    expect(titles()).toEqual(['Save File']);
    expect(
      Array.from(document.querySelectorAll('mark.command-palette-match')).map((m) => m.textContent),
    ).toEqual(['Save']);
  });

  it('renders the dialog closed while open is false', () => {
    renderPalette(false);
    expect(dialog().open).toBe(false);
    expect(options()).toEqual([]);
    expect(screen.getByRole('status', { hidden: true }).textContent).toBe('');
  });
});

describe('navigation and execution', () => {
  it('moves the selection with ArrowDown', () => {
    renderPalette();
    const selected = () =>
      options().findIndex((option) => option.getAttribute('aria-selected') === 'true');
    expect(selected()).toBe(0);
    press('ArrowDown');
    expect(selected()).toBe(1);
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
  });

  it('runs the selected action after the timers and closes', () => {
    const { onOpenChange } = renderPalette();
    onOpenChange.mockClear();
    press('Enter');
    expect(onOpenChange.mock.calls).toEqual([[false]]);
    expect(dialog().open).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(handler.mock.calls).toEqual([['save']]);
  });

  it('runs a focus-scoped action after focus returns to its element', () => {
    const handler = vi.fn<(action: string) => void>();
    function Scoped() {
      const focusProps = useFocusShortcutContext(field, handler);
      return <input data-testid="scoped" {...focusProps} />;
    }
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Scoped />
          <CommandPalette catalog={catalog} open={open} onOpenChange={setOpen} />
          <button data-testid="open" onClick={() => setOpen(true)} />
        </>
      );
    }
    renderWrapped(<Host />);
    const scoped = screen.getByTestId('scoped');
    act(() => scoped.focus());
    fireEvent.click(screen.getByTestId('open'));
    type('clear field');
    expect(titles()).toEqual(['Clear Field']);
    press('Enter');
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(handler.mock.calls).toEqual([['clear']]);
  });

  it('still runs the command when the palette unmounts on close', () => {
    function Host() {
      const [open, setOpen] = useState(true);
      return open ? <CommandPalette catalog={catalog} open onOpenChange={setOpen} /> : null;
    }
    renderWrapped(<Host />);
    press('Enter');
    expect(document.querySelector('dialog')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(handler.mock.calls).toEqual([['save']]);
  });
});

describe('scrolling', () => {
  it('scrolls the newly selected option into view', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    renderPalette();
    scroll.mockClear();
    press('ArrowDown');
    expect(scroll.mock.contexts).toEqual([options()[1]]);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
  });
});

describe('useCommandPalette', () => {
  function Custom({ debounceMs }: { readonly debounceMs?: number }) {
    const [open, setOpen] = useState(true);
    const palette = useCommandPalette(catalog, { open, onOpenChange: setOpen, debounceMs });
    return (
      <dialog ref={palette.dialogRef}>
        <input ref={palette.inputRef} />
        <ul>
          {palette.results.map(({ command }) => (
            <li
              key={command.key}
              data-command-key={command.key}
              data-selected={command.key === palette.selectedKey}
            >
              {command.displayName}
            </li>
          ))}
        </ul>
        <button data-testid="last" onClick={() => palette.move('last')} />
        <button
          data-testid="select-open"
          onClick={() => palette.select(JSON.stringify(['action', 'editor', 'open']))}
        />
        <button data-testid="run" onClick={() => palette.execute()} />
      </dialog>
    );
  }
  const rows = () => Array.from(document.querySelectorAll('li'));
  const selectedRow = () => document.querySelector('li[data-selected="true"]')?.textContent;
  const customInput = () => document.querySelector('dialog input') as HTMLInputElement;

  it('drives custom markup with move, select and execute', () => {
    renderWrapped(<Custom />);
    expect(rows().map((row) => row.textContent)).toEqual(['Save File', 'Open File', 'Close Tab']);
    fireEvent.click(screen.getByTestId('last'));
    expect(selectedRow()).toBe('Close Tab');
    fireEvent.click(screen.getByTestId('select-open'));
    expect(selectedRow()).toBe('Open File');
    fireEvent.click(screen.getByTestId('run'));
    expect(dialog().open).toBe(false);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(handler.mock.calls).toEqual([['open']]);
  });

  it('runs a clicked custom row', () => {
    renderWrapped(<Custom />);
    const row = rows().find((candidate) => candidate.textContent === 'Close Tab');
    fireEvent.click(row as HTMLElement);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(handler.mock.calls).toEqual([['close']]);
  });

  it('reads the latest debounceMs', () => {
    const { rerender } = renderWrapped(<Custom debounceMs={500} />);
    rerender(<Custom debounceMs={10} />);
    act(() => {
      customInput().value = 'save';
      customInput().dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(rows().map((row) => row.textContent)).toEqual(['Save File']);
  });
});

describe('closing', () => {
  it('calls onOpenChange(false) on Escape', () => {
    const { onOpenChange } = renderPalette();
    onOpenChange.mockClear();
    press('Escape');
    expect(onOpenChange.mock.calls).toEqual([[false]]);
    expect(dialog().open).toBe(false);
  });

  it('closes without onOpenChange when the parent sets open to false', () => {
    const { onOpenChange } = renderPalette();
    onOpenChange.mockClear();
    fireEvent.click(screen.getByTestId('toggle'));
    expect(dialog().open).toBe(false);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(registry.isSuspended).toBe(false);
  });
});

describe('status text', () => {
  it('announces the result count', () => {
    renderPalette();
    expect(screen.getByRole('status', { hidden: true }).textContent).toBe('3 commands found');
  });

  it('uses the label, className and formatCount props', () => {
    renderWrapped(
      <CommandPalette
        catalog={catalog}
        open
        onOpenChange={() => {}}
        label="Run a command"
        className="mine"
        formatCount={(count) => `${count} hits`}
      />,
    );
    expect(dialog().className).toBe('command-palette mine');
    expect(dialog().getAttribute('aria-label')).toBe('Run a command');
    expect(screen.getByRole('listbox', { hidden: true }).getAttribute('aria-label')).toBe(
      'Run a command',
    );
    expect(screen.getByRole('status', { hidden: true }).textContent).toBe('3 hits');
  });

  it('shows the empty text and keeps the list', () => {
    renderPalette();
    type('zzzzqq');
    expect(screen.getByRole('status', { hidden: true }).textContent).toBe('No commands found');
    expect(document.querySelector('.command-palette-empty')?.textContent).toBe('No commands found');
    expect(screen.getByRole('listbox', { hidden: true })).toBeTruthy();
  });
});

describe('useCommandSource', () => {
  function Sourced({ source, show = true }: { source: CommandSource; show?: boolean }) {
    return (
      <>
        {show && <Source source={source} />}
        <CommandPalette catalog={catalog} open onOpenChange={() => {}} />
      </>
    );
  }
  function Source({ source }: { source: CommandSource }) {
    useCommandSource(catalog, 'tools', source);
    return null;
  }
  const item = (id: string): CommandDefinition => ({ id, displayName: id, execute: () => {} });

  it('lists, updates and removes its commands', () => {
    const { rerender } = renderWrapped(<Sourced source={[item('Alpha Tool')]} />);
    expect(titles()).toContain('Alpha Tool');
    rerender(<Sourced source={[item('Beta Tool')]} />);
    expect(titles()).toContain('Beta Tool');
    expect(titles()).not.toContain('Alpha Tool');
    rerender(<Sourced source={[]} show={false} />);
    expect(titles()).toEqual(['Save File', 'Open File', 'Close Tab']);
  });

  it('resolves a function source with the query', () => {
    renderWrapped(<Sourced source={(query) => (query === '' ? [] : [item(`Log ${query}`)])} />);
    type('zed');
    expect(titles()).toContain('Log zed');
  });

  it('does not invalidate on re-renders with a stable source', () => {
    const invalidate = vi.spyOn(catalog, 'invalidate');
    function Same() {
      const [open, setOpen] = useState(false);
      useCommandSource(
        catalog,
        'inline',
        useMemo(() => [item('Inline Tool')], []),
      );
      const palette = useCommandPalette(catalog, { open, onOpenChange: setOpen });
      return (
        <>
          <button data-testid="open" onClick={() => setOpen(true)} />
          <dialog ref={palette.dialogRef}>
            <input ref={palette.inputRef} />
          </dialog>
        </>
      );
    }
    renderWrapped(<Same />);
    fireEvent.click(screen.getByTestId('open'));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('invalidates the catalog when the source identity changes', () => {
    const invalidate = vi.spyOn(catalog, 'invalidate');
    function Host({ source }: { source: CommandSource }) {
      useCommandSource(catalog, 'inline', source);
      return null;
    }
    const first = [item('One')];
    const { rerender } = renderWrapped(<Host source={first} />);
    rerender(<Host source={first} />);
    expect(invalidate).not.toHaveBeenCalled();
    rerender(<Host source={[item('Two')]} />);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});

describe('catalog swap', () => {
  it('lists the new catalog and releases the old suspension', async () => {
    const other = await createRegistry({ contexts: [field], platform: 'mac' });
    other.activate(field, () => {});
    const otherCatalog = createCommandCatalog(other);
    function Host({ current }: { current: CommandCatalog }) {
      return <CommandPalette catalog={current} open onOpenChange={() => {}} />;
    }
    const { rerender } = renderWrapped(<Host current={catalog} />);
    expect(registry.isSuspended).toBe(true);
    rerender(<Host current={otherCatalog} />);
    expect(titles()).toEqual(['Clear Field']);
    expect(registry.isSuspended).toBe(false);
    expect(other.isSuspended).toBe(true);
  });
});
