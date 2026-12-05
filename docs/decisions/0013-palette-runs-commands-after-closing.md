# 0013 — The palette runs a command after closing, with contexts pinned at open

**Status:** accepted (2026-12-05)

## Context

Swift's palette runs the chosen command and then dismisses. On the web, a focus-scoped context
deactivates as soon as the palette's input takes focus, so its actions would vanish from the list
and a registry command would find its context inactive when it runs.

## Decision

- The list is built from the global contexts, the contexts active when the palette opened
  (pinned) and any active now.
- Executing closes the session and the dialog, restores focus to the opener, calls
  `onOpenChange(false)`, and only then runs the command in `setTimeout(0)`. React flushes the
  discrete focus update and its passive effects before a macrotask, so focus-scoped contexts are
  active again when the command runs.
- An accepted command always runs, even if the palette is destroyed or unmounted first.
- A registry command re-checks `activeBindings()` when it runs and warns if its context is no
  longer active.

## Consequences

- A command can open another dialog, or the palette itself, without Swift's
  pending-intent-in-`onDismiss` pattern.
- The command runs one task after the click or Enter, so it is no longer inside the user gesture;
  APIs that need transient activation (clipboard writes, `window.open`) may be refused.
- Changing the order of close, focus restore and execute breaks focus-scoped commands; the
  controller tests pin it.
