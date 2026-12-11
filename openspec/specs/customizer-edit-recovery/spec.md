# customizer-edit-recovery Specification

## Purpose

Defines visible browser-draft and server-library save state, immutable saved-version recovery, and independent bounded editing history for BattleMech drafts.

## Source and proof boundary

Defining candidate source: visible receipts in `BrowserDraftStatus` (`src/components/customizer/shared/BrowserDraftStatus.tsx`) and `UnitSaveStatus` (`src/components/customizer/shared/UnitSaveStatus.tsx`); saved-version restore via `useSavedHistoryDialog` / `restoreLibraryVersionToDraft`; per-unit undo cap `MAX_ENTRIES = 50` in `src/stores/unit/unitEditHistory.ts`.

Overwrite same-identity boundary (source inspection, not a THEN change): supported editor flows create UUID draft identities separate from custom-prefixed library identities. Branch inspection did not establish a supported same-ID producer, so no product defect is admitted from it. A supported same-ID producer or retained legacy fixture would be needed to reopen the suspicion. The Overwrite scenario below remains the desired requirement and is not called implemented. Other customizer browser cases do not settle it without a direct case. An untracked root archive copy is provenance only and is not merged archive closure.
## Requirements
### Requirement: Observable draft and library state
The customizer SHALL visibly distinguish completed browser writes, failed browser writes, and the last known saved library version. Library identity SHALL come from a successful server response and SHALL survive draft reload separately from source provenance.

#### Scenario: Save and edit a library design
- **GIVEN** a BattleMech draft is saved successfully as version 2
- **WHEN** the user edits it and reloads
- **THEN** the UI identifies version 2 as the last library save and reports draft changes separately from browser-write status

#### Scenario: Failed write or save
- **WHEN** a browser write or library save fails
- **THEN** the failure is visible and no successful receipt is invented

#### Scenario: Reopen Save with an unchanged designation
- **GIVEN** the unit has a saved library identity
- **WHEN** Save opens again without changing the designation
- **THEN** name validation checks the server library and offers Overwrite for the matching saved identity, while Save remains disabled until the fresh validation completes

#### Scenario: Unplaced equipment blocks library saves until placed
- **GIVEN** mounted equipment lacks a location or its critical slots, which is a construction error
- **WHEN** the user opens Save
- **THEN** the dialog reads "Fix N construction errors before saving. Cancel to keep editing your draft." and Save stays disabled, so the library holds only legal units
- **AND** the browser draft keeps saving every edit
- **AND** once every item is placed through Critical Slots, Save is enabled and the saved design reloads with those placements

### Requirement: Restore saved history into the selected draft
The customizer SHALL offer saved history for a known library identity and SHALL restore a selected historical version as one undoable draft operation. Library history SHALL remain immutable.

#### Scenario: Restore an earlier version
- **GIVEN** two open units and multiple saved versions of one unit
- **WHEN** the user restores an earlier version into that draft
- **THEN** only that draft changes, its identity remains stable, the library versions remain unchanged, and undo restores the previous draft

#### Scenario: Stale or failed history request
- **WHEN** a preview or restore request fails, the selected unit changes, or intervening edits occur
- **THEN** stale data cannot replace a different or newer draft and the user can recover without data loss

#### Scenario: Restore an otherwise identical saved draft
- **WHEN** restoring a saved version regenerates only temporary equipment identifiers
- **THEN** the draft remains clean, while actual changes to editor-only fields still mark it modified

### Requirement: Independent bounded undo and redo
The BattleMech editor SHALL record complete user operations per unit with a maximum of 50 undo entries, preserving cascaded changes and restoring normal derived metrics and validation. Session history SHALL reset on reload and SHALL exclude successful-save metadata and no-op operations.

#### Scenario: Compound edits and separate units
- **WHEN** the user changes engine structure, auto-allocates armor, and places or removes equipment, then switches units
- **THEN** each operation undoes and redoes as one complete transaction on its original unit, with correct serialized construction and derived metrics

#### Scenario: Branching and capacity
- **WHEN** the user edits after undo or exceeds 50 operations
- **THEN** redo is cleared for the branch and only the oldest undo entries are discarded

#### Scenario: Accessible editing controls
- **WHEN** the user uses a narrow viewport or keyboard shortcuts
- **THEN** recovery controls remain accessible and native input undo and open dialogs retain their keyboard behavior

#### Scenario: Save applies a designation after an earlier edit
- **GIVEN** a draft edit is followed by saving under a new variant designation
- **WHEN** the user undoes the earlier edit
- **THEN** the saved designation and library receipt remain intact while the labeled edit is undone

### Requirement: Shared save-state compatibility boundary

The unit editor save-state owner SHALL represent modification, browser-draft
write results, and last-known library receipts independently. Its transitions
SHALL preserve successful library metadata through browser-write failure and
SHALL compare library-save completion against the content actually submitted.
Its initial mech integration SHALL preserve existing persisted fields,
fingerprint bytes, undo behavior, facade exports, and registry/reset seams.

#### Scenario: Literal old draft loads after fingerprint extraction

- **GIVEN** a persisted mech draft captured before the extraction with literal library and editor fingerprints and a populated role
- **WHEN** the existing registry hydrates it, the user edits and undoes an edit, and a receipt is recorded again
- **THEN** its fingerprints remain byte-identical, its original receipt remains readable, and undo returns it to clean
- **AND** clearing the registry removes the runtime store while retaining its browser draft

#### Scenario: Existing loader defaults remain characterized

- **GIVEN** a pre-extraction persisted draft omits its optional role
- **WHEN** the existing registry merges defaults during hydration
- **THEN** the role retains main's empty-string fallback and the original stored receipt remains readable
- **AND** this extraction does not change that existing loader behavior or rewrite its stored fingerprint

#### Scenario: Independent browser and library results

- **GIVEN** a unit has a confirmed library receipt
- **WHEN** a browser write fails or a library request fails
- **THEN** no unrelated successful receipt or clean state is invented
- **AND** a browser write failure retains the existing library receipt

#### Scenario: Later edits during a library save

- **GIVEN** the editor changes after a library snapshot is submitted
- **WHEN** that submitted snapshot is confirmed saved
- **THEN** the receipt describes the submitted content and the current editor remains modified

#### Scenario: Optional field is absent in an older draft

- **GIVEN** a new optional field is absent or undefined in an older draft
- **WHEN** the field joins the canonical fingerprint projection
- **THEN** its absence does not change the existing fingerprint bytes
- **AND** temporary equipment-ID regeneration preserves draft and library fingerprints while exact edit identity remains distinct

### Requirement: Single in-flight library save

The customizer SHALL permit at most one library save request per mounted save controller at a time. While that request is pending, the save dialog SHALL display its saving state and prevent resubmission, designation changes, cancellation, and replacement by another save dialog. All terminal results SHALL release the pending state. Existing library receipt and concurrent-edit checks SHALL continue to decide whether save completion can close the source tab.

#### Scenario: Duplicate create or overwrite

- **GIVEN** a create or overwrite request is pending
- **WHEN** another confirmation occurs before a React render or with a different designation
- **THEN** only the first request reaches the library API

#### Scenario: Pending dialog dismissal

- **GIVEN** a library save is pending
- **WHEN** the user presses Cancel or Escape, clicks the close button or backdrop, or attempts to open another save dialog
- **THEN** the original save dialog remains open with its original target, designation, and close-after-save intent
- **AND** Save, Overwrite, Save As New, Suggest, and designation inputs remain disabled

#### Scenario: Successful save before closing a tab

- **GIVEN** the user chose Save when closing a modified tab
- **WHEN** the pending library write and existing browser receipt checks succeed
- **THEN** the original source tab closes exactly once after completion

#### Scenario: Failure and retry

- **GIVEN** a library save fails, throws, or returns no valid saved identity
- **WHEN** the operation completes
- **THEN** the pending state clears, the dialog remains available for retry or cancellation, and no successful library receipt or tab closure is invented

#### Scenario: Newer edits remain unsaved

- **GIVEN** the source draft changes during the library request
- **WHEN** that request succeeds
- **THEN** the existing concurrent-edit warning and dirty-state handling remain in effect and the source tab stays open

### Requirement: Compatible receipts across editable unit families

All six editable unit-store families SHALL support the same optional confirmed
library receipt. A draft without a receipt SHALL retain its existing persisted
shape and modified flag. Receipt persistence SHALL be additive and SHALL NOT
change storage keys, construction fields, store facades, or registry/reset seams.

#### Scenario: Old non-mech draft

- **GIVEN** a literal pre-change vehicle, aerospace, infantry, battle armor or ProtoMech draft without a receipt
- **WHEN** its existing registry hydrates it and the browser writes it again
- **THEN** its stored fields and modified flag are unchanged and no receipt is invented

#### Scenario: Confirmed save and later edit

- **GIVEN** an editable unit snapshot is confirmed saved under a library identity/version
- **WHEN** its receipt is recorded and the browser draft reloads
- **THEN** that identity/version and its normalized fingerprints remain available
- **AND** later editor changes remain distinguishable from the submitted snapshot

#### Scenario: Temporary identity and metadata

- **WHEN** only temporary mount IDs, ammo links to those mounts, timestamps or cached BV results change
- **THEN** normalized draft and library comparisons retain their existing content meaning

#### Scenario: Versioned custom-library load

- **GIVEN** a validated custom-library reference has a valid saved identity/version
- **WHEN** the loader admits an editable family state
- **THEN** the state carries a receipt for that loaded design
- **AND** canonical loads, unversioned references and read-only capital views do not acquire a confirmed receipt

### Requirement: Family-aware confirmed save consumers

Every editable customizer family SHALL read library status from its own store
through the shared save-state owner. A library save completion SHALL compare
current draft content with the submitted content, independently of metadata-only
or reference-only updates, and SHALL retain the confirmed submitted receipt.

#### Scenario: No-op during a deferred save

- **GIVEN** a save is pending for an editable family
- **WHEN** an empty setState or timestamp-only change occurs before valid success
- **THEN** the confirmed content is marked clean and save-and-close can finish

#### Scenario: Actual later edits

- **GIVEN** a save is pending for an editable family
- **WHEN** nested persisted content changes before success
- **THEN** that content remains modified, the submitted receipt is recorded, and the tab remains open

#### Scenario: Replaced or missing target

- **WHEN** the source store is replaced or its tab disappears during a save
- **THEN** the completion does not rename, mutate or close a replacement target

#### Scenario: Invalid response

- **WHEN** success omits a nonblank identity or positive safe integer revision
- **THEN** no confirmed receipt, clean state or close is invented and the dialog remains retryable

#### Scenario: Browser write failure after library success

- **WHEN** the library confirms success but the browser draft write fails
- **THEN** the library receipt remains available in memory, browser failure stays visible and the tab remains open
- **AND** Retry persists the correct family draft without another library request

#### Scenario: Family-specific status

- **GIVEN** different families can use the same editor ID
- **WHEN** status is read or subscribed to for one family
- **THEN** its library identity/version and content determine the displayed status, independently of another family's store
