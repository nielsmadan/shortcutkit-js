import type { Command, CommandMatch } from './commands';
import { fuzzyMatch } from './key-bindings';
import { type Shortcut, sameShortcut } from './shortcut';

function nameHighlight(displayName: string, matched: readonly number[]): readonly number[] {
  return [...displayName.toLowerCase()].length === [...displayName].length ? matched : [];
}

function matchCommand(command: Command, query: string): CommandMatch | undefined {
  const name = fuzzyMatch(query, command.displayName);
  const scores = [
    name?.score,
    ...[command.subtitle ?? '', ...command.keywords].map((text) =>
      text === '' ? undefined : fuzzyMatch(query, text)?.score,
    ),
  ].filter((score) => score !== undefined);
  if (scores.length === 0) return undefined;
  return {
    command,
    score: Math.max(...scores),
    highlight: name === undefined ? [] : nameHighlight(command.displayName, name.matched),
  };
}

export function filterCommands(commands: readonly Command[], query: string): CommandMatch[] {
  const trimmed = query.trim();
  if (trimmed === '') {
    return commands.map((command) => ({ command, score: 0, highlight: [] }));
  }
  return commands
    .flatMap((command, index) => {
      const match = matchCommand(command, trimmed);
      return match === undefined ? [] : [{ match, index }];
    })
    .sort((a, b) => b.match.score - a.match.score || a.index - b.index)
    .map((item) => item.match);
}

export function splitHighlight(
  text: string,
  highlight: readonly number[],
): { readonly text: string; readonly matched: boolean }[] {
  const marked = new Set(highlight);
  const runs: { text: string; matched: boolean }[] = [];
  [...text].forEach((char, index) => {
    const matched = marked.has(index);
    const last = runs[runs.length - 1];
    if (last !== undefined && last.matched === matched) last.text += char;
    else runs.push({ text: char, matched });
  });
  return runs;
}

function sameOptionalShortcut(a: Shortcut | undefined, b: Shortcut | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && sameShortcut(a, b));
}

export function sameCommandMatches(
  a: readonly CommandMatch[],
  b: readonly CommandMatch[],
): boolean {
  return (
    a.length === b.length &&
    a.every((left, index) => {
      const right = b[index];
      if (right === undefined) return false;
      return (
        left.command.key === right.command.key &&
        left.command.displayName === right.command.displayName &&
        left.command.subtitle === right.command.subtitle &&
        sameOptionalShortcut(left.command.shortcut, right.command.shortcut) &&
        left.highlight.length === right.highlight.length &&
        left.highlight.every((value, i) => value === right.highlight[i])
      );
    })
  );
}
