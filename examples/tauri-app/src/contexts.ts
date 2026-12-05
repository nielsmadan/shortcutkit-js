import { defineContext, type ShortcutContext } from '@shortcutkit/core';

export const editor = defineContext({
  id: 'editor',
  actions: {
    save: { displayName: 'Save', defaults: 'mod+s', keywords: ['write', 'store'] },
    find: { displayName: 'Find', defaults: 'mod+f', keywords: ['search'] },
    goToTop: { displayName: 'Go to Top', defaults: 'g g' },
  },
});

export const app = defineContext({
  id: 'app',
  scope: 'global',
  actions: {
    showWindow: { displayName: 'Show Window', defaults: 'ctrl+alt+meta+k' },
  },
});

export const windowContext = defineContext({
  id: 'window',
  actions: {
    commandPalette: { displayName: 'Command Palette', defaults: 'mod+k', includeInPalette: false },
  },
});

export const contexts: readonly ShortcutContext[] = [editor, app, windowContext];

export function findContext(id: string | undefined): ShortcutContext | undefined {
  return contexts.find((context) => context.id === id);
}
