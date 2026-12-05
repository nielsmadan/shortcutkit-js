import type { Platform } from '@shortcutkit/core';

export type CommandNavigation = 'previous' | 'next' | 'first' | 'last';

export type PaletteKeyAction = CommandNavigation | 'execute' | 'close' | 'consume';

export type PaletteKeyEvent = Pick<
  KeyboardEvent,
  'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat'
>;

type Chord = 'bare' | 'mod' | 'macCtrl' | 'other';

function chordOf(event: PaletteKeyEvent, mac: boolean): Chord {
  const { ctrlKey, altKey, shiftKey, metaKey } = event;
  if (altKey || shiftKey || (ctrlKey && metaKey)) return 'other';
  if (mac ? metaKey : ctrlKey) return 'mod';
  if (mac && ctrlKey) return 'macCtrl';
  return ctrlKey || metaKey ? 'other' : 'bare';
}

function bareAction(event: PaletteKeyEvent): PaletteKeyAction | undefined {
  switch (event.code) {
    case 'ArrowUp':
      return 'previous';
    case 'ArrowDown':
      return 'next';
    case 'Enter':
    case 'NumpadEnter':
      return event.repeat ? 'consume' : 'execute';
    case 'Escape':
      return event.repeat ? 'consume' : 'close';
    default:
      return undefined;
  }
}

function modAction(code: string): PaletteKeyAction | undefined {
  switch (code) {
    case 'ArrowUp':
      return 'first';
    case 'ArrowDown':
      return 'last';
    default:
      return undefined;
  }
}

function macCtrlAction(code: string): PaletteKeyAction | undefined {
  switch (code) {
    case 'KeyK':
      return 'previous';
    case 'KeyJ':
      return 'next';
    default:
      return undefined;
  }
}

export function paletteKeyAction(
  event: PaletteKeyEvent,
  platform: Platform,
): PaletteKeyAction | undefined {
  switch (chordOf(event, platform === 'mac')) {
    case 'bare':
      return bareAction(event);
    case 'mod':
      return modAction(event.code);
    case 'macCtrl':
      return macCtrlAction(event.code);
    case 'other':
      return undefined;
  }
}
