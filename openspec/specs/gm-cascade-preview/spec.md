# gm-cascade-preview Specification

## Purpose

Defines the preview-before-commit pipeline for GM interventions, including pure cascade projection, approval, cancellation, unsupported-domain handling, and separation from normal player undo.
## Requirements
### Requirement: Preview Before Commit

The system SHALL compute a cascade preview before applying any GM intervention. The preview SHALL include public net effect, GM-private context, affected state references, projected event effects, and conflicts. No state mutation SHALL occur until the GM approves the preview or completes manual takeover.

#### Scenario: Preview does not mutate state
- **GIVEN** a current game state `S`
- **WHEN** the GM requests a preview for a damage correction
- **THEN** the system SHALL return the projected net effect
- **AND** the current game state SHALL remain equal to `S`
- **AND** no intervention event SHALL be appended

### Requirement: Approval and Cancellation

The system SHALL append an intervention record only after GM approval and successful application by the registered domain implementer. When a caller applies the approved state outside the implementer (a campaign store, a co-op host or a live engine), the system SHALL append the intervention record and its action ledger record only after that apply succeeded. Cancelling a preview, blocking a preview, or failing to apply an approved preview SHALL append no intervention and SHALL leave state unchanged. The system SHALL refuse an approval or a record whose intervention id the ledger already holds.

#### Scenario: Approval appends accepted intervention
- **GIVEN** a ready GM intervention preview
- **WHEN** the GM approves the preview and the registered domain implementer applies it
- **THEN** the system SHALL append the approved intervention to canonical history
- **AND** the derived game state SHALL reflect the approved net effect

#### Scenario: Cancellation appends nothing
- **GIVEN** a ready GM intervention preview
- **WHEN** the GM cancels the preview
- **THEN** no intervention record SHALL be appended
- **AND** derived game state SHALL remain unchanged

#### Scenario: Unsupported approval appends nothing
- **GIVEN** a ready GM intervention preview whose domain cannot be applied by a registered implementer
- **WHEN** the GM attempts to approve the preview
- **THEN** the approval result SHALL be blocked
- **AND** no intervention ledger record SHALL be appended
- **AND** no action ledger record SHALL be appended
- **AND** derived game state SHALL remain unchanged

#### Scenario: Refused caller apply appends nothing
- **GIVEN** a ready campaign correction preview approved by the GM
- **WHEN** the campaign store or co-op host refuses or throws on the approved update
- **THEN** no intervention ledger record and no action ledger record SHALL be appended
- **AND** a time cascade's roster recovery patches SHALL NOT be applied

#### Scenario: Engine refusal appends nothing
- **GIVEN** a ready tactical GM preview approved by the GM
- **WHEN** the live engine throws while applying it
- **THEN** the approval result SHALL be blocked
- **AND** no intervention ledger record SHALL be appended

#### Scenario: One preview is applied once
- **GIVEN** a tactical GM preview that was approved and recorded
- **WHEN** the same preview is approved again
- **THEN** the approval result SHALL be blocked before the engine applies anything
- **AND** the ledger SHALL still hold one record for it

### Requirement: Conflict and Manual Takeover Result

The preview pipeline SHALL return a manual-takeover result when the system cannot safely resolve a cascade automatically. The system SHALL NOT append the intervention until the GM resolves or accepts the conflict handling.

#### Scenario: Conflict requires manual takeover
- **GIVEN** a GM intervention preview with conflicts the system cannot resolve safely
- **WHEN** the preview is returned
- **THEN** the preview status SHALL indicate manual takeover is required
- **AND** the system SHALL NOT append the intervention until the GM resolves or accepts the conflict handling

### Requirement: Deferred Domain Result

The preview pipeline SHALL return explicit deferred or unsupported results for domains that are not implemented in the current slice. The accumulated `time` domain SHALL be supported when a time-cascade implementer is registered, while unregistered domains SHALL remain explicit unsupported or deferred results.

#### Scenario: Registered time domain previews without mutation
- **GIVEN** the accumulated time domain implementer is registered
- **WHEN** the GM previews a travel or accumulated time correction
- **THEN** the preview pipeline SHALL return a ready, blocked, or manual-takeover result from the implementer
- **AND** campaign time, travel state, repair progress, contract windows, markets, pilot recovery, and upkeep SHALL remain unchanged until approval

#### Scenario: Registered economy domain is not deferred
- **GIVEN** the economy domain implementer is registered
- **WHEN** the GM previews a merchant transaction reversal
- **THEN** the preview pipeline SHALL return a ready, blocked, or manual-takeover result from the implementer
- **AND** the preview SHALL NOT be normalized to deferred merely because it targets campaign economy state

#### Scenario: Unknown domain remains unsupported
- **GIVEN** no implementer is registered for a campaign domain
- **WHEN** the GM previews a correction for that domain
- **THEN** the preview pipeline SHALL return a deferred or unsupported result
- **AND** the system SHALL NOT mutate campaign state

### Requirement: Campaign Correction Preview Shape

The preview pipeline SHALL represent post-combat and base-economy corrections with public net effect, GM-private context, affected campaign state references, projected campaign effects, and conflicts before commit.

#### Scenario: Campaign preview exposes public and private projections separately
- **GIVEN** a GM requests a salvage, repair, funds, inventory, or base-state correction
- **WHEN** the preview is produced
- **THEN** the preview SHALL include player-visible net effect in the public projection
- **AND** the preview SHALL preserve GM reason, default outcome, hidden notes, and manual takeover notes in the private projection only

#### Scenario: Manual campaign preview cannot be approved automatically
- **GIVEN** a campaign preview includes a conflict marked as requiring manual takeover
- **WHEN** the GM attempts normal preview approval
- **THEN** the approval pipeline SHALL return blocked
- **AND** no intervention ledger record or action ledger record SHALL be appended

### Requirement: Time Cascade Preview Shape

The preview pipeline SHALL represent accumulated time cascades with public net effect, GM-private context, affected campaign state references, projected time effects, generated day summaries, and conflicts before commit.

#### Scenario: Time preview exposes public and private projections separately
- **GIVEN** a GM requests a time advancement, travel window, repair progression, market refresh, pilot recovery, upkeep, or accumulated campaign effect correction
- **WHEN** the preview is produced
- **THEN** the preview SHALL include player-visible net effect in the public projection
- **AND** the preview SHALL preserve GM reason, default outcome, hidden notes, conflict analysis, and manual takeover notes in the private projection only

#### Scenario: Manual time preview cannot be approved automatically
- **GIVEN** a time preview includes a conflict marked as requiring manual takeover
- **WHEN** the GM attempts normal preview approval
- **THEN** the approval pipeline SHALL return blocked
- **AND** no intervention ledger record or action ledger record SHALL be appended

### Requirement: Command-Backed Campaign Correction Preview Proof

The GM cascade preview pipeline SHALL keep a command-backed proof that post-combat and base-economy corrections are previewed before commit, preserve public/private projection boundaries, and block automatic approval when manual takeover is required.

#### Scenario: Campaign preview proof covers public and private projections

- **GIVEN** a GM campaign correction for salvage, repair, funds, inventory, or base unit state
- **WHEN** the campaign ledger QC validator runs
- **THEN** it SHALL validate anchors proving the preview contains player-visible net effect
- **AND** it SHALL validate anchors proving GM-private reason, default outcome, hidden notes, and manual takeover notes remain private

#### Scenario: Campaign preview proof covers blocked approval

- **GIVEN** a campaign correction preview with unresolved conflicts or invalid targets
- **WHEN** the campaign ledger QC validator runs
- **THEN** it SHALL validate focused tests proving normal approval appends no intervention record
- **AND** it SHALL validate focused tests proving normal approval appends no action ledger record

### Requirement: Command-Backed Time Cascade Preview Proof

The GM cascade preview pipeline SHALL keep a command-backed proof that time-cascade corrections are previewed before commit, preserve public/private projection boundaries, and block automatic approval when manual takeover is required.

#### Scenario: Time preview proof covers public and private projections

- **GIVEN** a GM time-cascade correction for date advancement, travel, repair progression, market refresh, finance upkeep, or external-effect projection
- **WHEN** the time-cascade QC validator runs
- **THEN** it SHALL validate anchors proving the preview contains player-visible net effect
- **AND** it SHALL validate anchors proving GM-private reason, default outcome, hidden notes, conflict analysis, and manual takeover notes remain private

#### Scenario: Time preview proof covers blocked approval

- **GIVEN** a time-cascade preview with invalid days, stale base state, unknown destination, or unprojected external effects
- **WHEN** the time-cascade QC validator runs
- **THEN** it SHALL validate focused tests proving normal approval appends no intervention record
- **AND** it SHALL validate focused tests proving normal approval appends no action ledger record

### Requirement: Pipeline-Owned Preview Freshness

The cascade pipeline SHALL bind every preview kind to the state used to compute its projection. Approval SHALL reject a ready preview with missing freshness or changed source state before applying its domain effects or appending either ledger. Campaign freshness SHALL compare campaign identity, version and date. Tactical freshness SHALL compare a state fingerprint built through existing hashing utilities.

#### Scenario: Campaign changes after any correction preview

- **GIVEN** a ready repair, salvage, funds, inventory, base-unit, unit reload or time preview
- **WHEN** campaign identity, version or date changes before approval
- **THEN** approval SHALL return blocked and preserve the current state
- **AND** neither ledger SHALL gain a record
- **AND** the campaign page SHALL send no co-op host intent for that approval

#### Scenario: Tactical state changes after preview

- **GIVEN** a ready combat or unit-reload preview
- **WHEN** the current tactical state fingerprint differs at approval
- **THEN** approval SHALL return blocked before engine application
- **AND** neither ledger SHALL gain a record

#### Scenario: Regenerated preview may be approved

- **GIVEN** a stale preview was blocked
- **WHEN** the GM generates a new ready preview against current state and approves without an intervening change
- **THEN** the registered domain implementer SHALL apply the projection
- **AND** the successful approval SHALL append one intervention record

### Requirement: Transient Preview Lifecycle Metadata

Freshness metadata SHALL remain on transient previews and SHALL NOT appear in approved records, campaign saves, projected event payloads or co-op wire payloads. Canonical intervention record statuses SHALL be approved or manual only. Previewed and cancelled SHALL remain transient lifecycle states rather than canonical ledger statuses.

#### Scenario: Approval preserves existing persistence shapes

- **GIVEN** a fresh ready preview carrying pipeline freshness
- **WHEN** approval succeeds and campaign state is serialized or a co-op funds intent is built
- **THEN** freshness SHALL be absent from both ledgers, the save and the intent

#### Scenario: Preview and cancellation append nothing

- **GIVEN** a GM generates a preview and then cancels it
- **WHEN** the canonical intervention and action ledgers are read
- **THEN** neither SHALL contain a previewed or cancelled record
