# 0009 — Recorder deviations from Swift ShortcutField

**Status:** accepted (2026-10-30)

## Context

Swift ShortcutField is the behavioural spec for the recorder. A few of its behaviours are right for
AppKit and wrong on the web, mostly around focus and keyboard users.

## Decision

The recorder follows ShortcutField except:

- **Focus alone never starts recording**; a click, Enter or Space on the field does.
- **Focus stays on the field after a session.** Swift blurs it, which on the web drops keyboard
  users at `<body>`.
- **`<ShortcutRecorder>` hides × once a step is recorded**; Swift shows it for the whole
  recording. Pressing × mid-recording is a mousedown outside the field, which finalizes and commits
  the steps before the clear runs, so the user would see the recording saved and then wiped.
- **A rejection caption also goes away on a clear or a new `value`**, not only on the next accepted
  commit, since it is stale once the value it argued about changed. The controller's
  `dismissRejection()` does this, so custom fields built on the hook get the same path; in
  `<ShortcutRecorder>` it runs in an effect, so the caption outlives a new value by one effect
  flush.

## Consequences

- Adopters porting from the Swift field see different focus behaviour.
- Starting from the keyboard relies on native button activation, so `attachInput` leaves bare
  Enter and Space on native buttons alone. An active context that binds bare Enter or Space while
  the field has focus still blocks keyboard start; a click works.
