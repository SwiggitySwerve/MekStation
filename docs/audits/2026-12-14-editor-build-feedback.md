# Current build feedback in the BattleMech editor

December 14, 2026 · [Phase 6](../../openspec/planning/ACTIVE-CHANGES-ROADMAP.md) · [Change](../../openspec/changes/unify-editor-build-feedback/proposal.md)

## What a player saw

I added two ER PPCs to an Atlas AS7-D and switched to Preview. The status bar counted three errors and one warning, Preview counted only the three errors, and the first notification still said seven tons over. The design weighed 114 t against a 100 t limit. On the phone the notification actions also extended outside their container.

The workbench now validates the current design once and supplies that result to its tabs. Preview names the highest priority issue and opens the same Build Status panel as the header. In this example it reports the 14 t excess, both unplaced items and the 41 points of excess heat. Each placement link targets its own copy. Escape returns to the control that opened the panel. A notification stops offering a correction as soon as the edit it describes has been replaced or resolved.

## Evidence

- The six calculation and consumer suites passed 85 tests before and after sharing the build, before changing feedback. There was no change to the validation rules, heat calculation, persisted unit or drawing code.
- The workbench, Preview and notification tests failed on the earlier implementation. The Chromium journey also failed on the stale notification. The corrected checks exercise navigation with a keyboard, status at 1366 and 390 CSS pixels and repeated copies of the same item.
- In a production Chromium session, the observed interval from the second add to the corrected status was 333 ms before the change and 33 ms after it. These are single observations on a shared machine. They measure this edit only.
- Ten focused tests passed without mutations. They caught seven independent changes to sharing, validation delay, focus restoration, heat inclusion, priority, dismissal and copy identity. The substitutions ran in the test transformer with identical production files before and after.
- The integrated check uses an isolated build with the Phase 5 changes. The earlier partial tree expected only one future-armor error. The integrated test requires both rule identifiers. The repository's isolated database check also refused an early run with a custom run name. The repeat used the runner's own database name. The layout check now waits for the destination grid before comparing the workspace on either side of a selection.

The integrated run passed 224 tests in 20 named suites and 39 Chromium journeys across eight files, with no retries, skips or failures. Coverage includes Letter and A4 exports, print recovery, draft and library versions, saved designs in combat, refit handoff, and playing and settling both a new and a converted solo campaign on disposable stores. Both TypeScript projects, the strict asset check, the production build, the architecture audit and strict validation of the proposal and three related specifications passed.

## Scope

These measurements cover the BattleMech workbench. Other families, creation and fitting workflows have separate acceptance work. No live campaign or user library was modified.
