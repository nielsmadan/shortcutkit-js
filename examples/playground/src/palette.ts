import {
  shortcutLabel,
  splitHighlight,
  type CommandCatalog,
  type CommandMatch,
  type KeyboardLayout,
} from '@shortcutkit/core';
import { createCommandPaletteController, type CommandPaletteController } from '@shortcutkit/dom';

interface LayoutSource {
  getSnapshot(): KeyboardLayout;
  subscribe(listener: () => void): () => void;
}

const EMPTY_TEXT = 'No commands found';

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function renderTitle(text: string, highlight: readonly number[]): HTMLElement {
  const title = element('span', 'command-palette-title');
  title.append(
    ...splitHighlight(text, highlight).map((part) => {
      if (!part.matched) return part.text;
      const mark = element('mark', 'command-palette-match');
      mark.textContent = part.text;
      return mark;
    }),
  );
  return title;
}

function setSelected(row: Element | undefined, selected: boolean): void {
  row?.setAttribute('aria-selected', String(selected));
  row?.setAttribute('data-selected', String(selected));
}

function renderRow(
  { command, highlight }: CommandMatch,
  id: string,
  shortcut: string | undefined,
): HTMLElement {
  const row = element('li', 'command-palette-item');
  row.id = id;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.dataset['selected'] = 'false';
  row.dataset['commandKey'] = command.key;
  row.append(renderTitle(command.displayName, highlight));
  if (command.subtitle !== undefined) {
    const subtitle = element('span', 'command-palette-subtitle');
    subtitle.textContent = command.subtitle;
    row.append(subtitle);
  }
  if (shortcut !== undefined) {
    const kbd = element('kbd', 'command-palette-shortcut');
    kbd.textContent = shortcut;
    row.append(kbd);
  }
  return row;
}

export function createPalette(
  catalog: CommandCatalog,
  dialog: HTMLDialogElement,
  layout: LayoutSource,
): { controller: CommandPaletteController; destroy: () => void } {
  const input = element('input', 'command-palette-input');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-label', 'Search commands');
  input.placeholder = 'Search commands';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const list = element('ul', 'command-palette-list');
  list.id = 'palette-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Command palette');
  input.setAttribute('aria-controls', list.id);
  const empty = element('p', 'command-palette-empty');
  empty.textContent = EMPTY_TEXT;
  const status = element('div', 'command-palette-status');
  status.setAttribute('role', 'status');
  dialog.replaceChildren(input, list, empty, status);

  const controller = createCommandPaletteController(catalog, { dialog, input });

  const shortcutOf = ({ command }: CommandMatch): string | undefined =>
    command.shortcut === undefined
      ? undefined
      : shortcutLabel(command.shortcut, {
          platform: catalog.registry.platform,
          layout: layout.getSnapshot(),
        });

  const optionIds = new Map<string, string>();
  const optionId = (key: string): string => {
    const known = optionIds.get(key);
    if (known !== undefined) return known;
    const id = `palette-option-${optionIds.size}`;
    optionIds.set(key, id);
    return id;
  };
  const rowFor = (key: string | undefined): Element | undefined =>
    Array.from(list.children).find((row) => row.getAttribute('data-command-key') === key);

  let rendered: readonly CommandMatch[] | undefined;
  let renderedKey: string | undefined;
  const render = () => {
    const { open, results, selectedKey } = controller.getSnapshot();
    const rebuilt = results !== rendered;
    const moved = selectedKey !== renderedKey;
    if (rebuilt) {
      rendered = results;
      list.replaceChildren(
        ...results.map((match) => renderRow(match, optionId(match.command.key), shortcutOf(match))),
      );
    }
    if (rebuilt || moved) {
      if (!rebuilt) setSelected(rowFor(renderedKey), false);
      renderedKey = selectedKey;
      const selectedRow = rowFor(selectedKey);
      setSelected(selectedRow, true);
      if (selectedRow === undefined) input.removeAttribute('aria-activedescendant');
      else input.setAttribute('aria-activedescendant', selectedRow.id);
      if (moved) selectedRow?.scrollIntoView({ block: 'nearest' });
    }
    input.setAttribute('aria-expanded', String(results.length > 0));
    empty.hidden = !open || results.length > 0;
    status.textContent = !open
      ? ''
      : results.length === 0
        ? EMPTY_TEXT
        : `${results.length} commands found`;
  };
  const stopController = controller.subscribe(render);
  const stopLayout = layout.subscribe(() => {
    rendered = undefined;
    render();
  });
  render();
  return {
    controller,
    destroy: () => {
      stopController();
      stopLayout();
      controller.destroy();
    },
  };
}
