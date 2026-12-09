# gm-campaign-intervention-boundaries Specification

## Purpose

Defines the campaign boundary for GM interventions, including ledger-backed post-combat, economy, repair, salvage, and accumulated time-cascade domains once each implementer declares safe mutable roots and public projections.
## Requirements
### Requirement: First Slice Defers Campaign Cascades

The campaign intervention boundary SHALL support ledger-backed post-combat amendments, base/economy corrections, repair corrections, salvage corrections, and accumulated time cascades through registered domain implementers. Registered time-cascade implementers SHALL declare safe mutable roots, public projections, and manual-takeover conflict handling before applying any campaign time mutation.

#### Scenario: Base economy intervention previews without silent mutation
- **GIVEN** a GM requests a merchant transaction reversal for an owned campaign
- **WHEN** the intervention pipeline evaluates the request with the economy implementer registered
- **THEN** the system SHALL return either a ready preview or a manual-takeover preview with changed finance and inventory state references
- **AND** the system SHALL NOT mutate campaign finances or inventory before approval

#### Scenario: Post-combat, repair, and salvage interventions are routed to campaign implementers
- **GIVEN** registered intervention implementers for `post-combat`, `repair`, and `salvage`
- **WHEN** a GM previews targeted corrections for unit state, repair tickets, or salvage allocations
- **THEN** the system SHALL route those commands through the registered campaign implementers
- **AND** the preview SHALL include public net effect and GM-private metadata

#### Scenario: Time cascade intervention is routed to campaign time implementer
- **GIVEN** a registered intervention implementer for `time`
- **WHEN** a GM previews an accumulated time correction
- **THEN** the system SHALL route the command through the registered time-cascade implementer
- **AND** the system SHALL NOT advance or rewind campaign time before approval

### Requirement: Future Campaign Implementer Seams

The system SHALL document and preserve extension seams for intervention ledger implementers that target post-combat, base/economy, repair, salvage, and accumulated time domains. Supported campaign-domain implementers SHALL identify the state roots they can mutate and the public projection fields that non-GM players may see. Deferred domains SHALL identify why they cannot mutate state in the current slice.

#### Scenario: Supported campaign domain declares required state roots
- **GIVEN** a campaign-domain implementer is registered
- **WHEN** it declares its intervention domain
- **THEN** it SHALL identify the state roots it can mutate
- **AND** it SHALL identify the public projection fields that non-GM players may see

#### Scenario: Supported time domain declares cascade roots
- **GIVEN** the accumulated time domain has a registered safe implementer
- **WHEN** a GM previews a time correction
- **THEN** the preview SHALL identify the affected travel, repair progress, contract window, market refresh, pilot recovery, upkeep, and campaign date roots
- **AND** the preview SHALL explicitly mark external-store effects as projected or manual-takeover conflicts

### Requirement: Deferred Domain Logging

The system SHALL log deferred domain intervention attempts so missing campaign support is visible during testing without applying unsupported state changes.

#### Scenario: Deferred request is logged safely
- **GIVEN** a GM requests a deferred time cascade intervention
- **WHEN** the intervention pipeline returns a deferred result
- **THEN** the system SHALL log the domain, actor, target refs, and deferred reason
- **AND** the log SHALL NOT include hidden scenario notes in any player-visible output

### Requirement: Ledger-Backed Campaign Correction Domains

The system SHALL provide campaign intervention implementers for `post-combat`, `economy`, `repair`, and `salvage`. These implementers SHALL support targeted corrections for salvage allocations, repair tickets, funds transactions, parts inventory lots, and base unit state or configuration roots.

#### Scenario: GM previews targeted campaign correction
- **GIVEN** the owning GM requests a targeted campaign correction
- **WHEN** the correction references an existing supported campaign root or provides a complete replacement for that root
- **THEN** the preview SHALL be ready
- **AND** the preview SHALL include changed state references for only the affected campaign roots
- **AND** no campaign state SHALL be mutated before approval

#### Scenario: Ambiguous campaign cascade requires manual takeover
- **GIVEN** a campaign correction declares unresolved cascading conflicts
- **WHEN** the GM requests a preview
- **THEN** the preview SHALL require manual takeover
- **AND** the approval pipeline SHALL NOT append the intervention automatically

#### Scenario: Approved campaign correction replays from ledger record
- **GIVEN** a ready campaign correction preview
- **WHEN** the GM approves it
- **THEN** the intervention ledger SHALL append an approved campaign intervention record
- **AND** replaying the record's projected effects SHALL derive the same corrected campaign state

### Requirement: Ledger-Backed Time Cascade Domain

The system SHALL provide a campaign intervention implementer for `time`. The implementer SHALL support targeted time advancement, optional travel destination changes, repair progression, contract window updates, market refreshes, pilot recovery projections, upkeep, and accumulated campaign effects.

#### Scenario: GM previews targeted time cascade
- **GIVEN** the owning GM requests a targeted time cascade
- **WHEN** the correction references an owned campaign and a positive day count
- **THEN** the preview SHALL be ready unless conflicts require manual takeover
- **AND** the preview SHALL include changed state references for only the affected campaign roots
- **AND** no campaign state SHALL be mutated before approval

#### Scenario: Ambiguous time cascade requires manual takeover
- **GIVEN** a time cascade declares unresolved external-store or stale-state conflicts
- **WHEN** the GM requests a preview
- **THEN** the preview SHALL require manual takeover
- **AND** the approval pipeline SHALL NOT append the intervention automatically

#### Scenario: Approved time cascade replays from ledger record
- **GIVEN** a ready time cascade preview
- **WHEN** the GM approves it
- **THEN** the intervention ledger SHALL append an approved time intervention record
- **AND** replaying the record's projected effects SHALL derive the same corrected campaign state

### Requirement: Campaign Correction QC Coverage Matrix

The campaign intervention boundary SHALL expose a QC coverage matrix for supported post-combat/base-economy GM correction domains and families.

#### Scenario: Supported domains remain represented

- **WHEN** the campaign ledger QC validator runs
- **THEN** it SHALL verify registered support for `post-combat`, `economy`, `repair`, and `salvage`
- **AND** missing support for any represented domain SHALL fail validation with a targeted reason

#### Scenario: Supported correction families remain represented

- **WHEN** the campaign ledger QC validator runs
- **THEN** it SHALL verify salvage allocation, repair ticket, funds transaction, inventory lot, and base unit state correction families
- **AND** missing support for any represented family SHALL fail validation with a targeted reason

### Requirement: Time Cascade QC Coverage Matrix

The campaign intervention boundary SHALL expose a QC coverage matrix for the supported time-cascade GM correction domain and family.

#### Scenario: Supported time domain remains represented

- **WHEN** the time-cascade QC validator runs
- **THEN** it SHALL verify registered support for `time`
- **AND** missing support for the represented domain SHALL fail validation with a targeted reason

#### Scenario: Supported time correction family remains represented

- **WHEN** the time-cascade QC validator runs
- **THEN** it SHALL verify `time-advance` correction-family coverage
- **AND** missing support for the represented family SHALL fail validation with a targeted reason

#### Scenario: Safe mutable roots remain represented

- **WHEN** the time-cascade QC validator runs
- **THEN** it SHALL verify anchors for date, travel, repair, contract, market, finance, and campaign-owned unit-state roots
- **AND** it SHALL verify external-store effects remain explicit projected effects or manual-takeover conflicts

### Requirement: Player-Safe Campaign Ledger Route

The campaign GM intervention route SHALL separate mutable GM controls from player-public ledger review. A viewer without campaign GM authority SHALL be allowed to inspect public campaign correction effects when they are part of that campaign mirror, but SHALL NOT access GM-private metadata or mutation controls.

#### Scenario: Player mirror direct route is read-only

- **GIVEN** a campaign mirror containing approved GM campaign or time-cascade projected effects
- **AND** the local viewer has no campaign GM authority
- **WHEN** the viewer opens the GM ledger route directly
- **THEN** the route SHALL render public summaries for the projected effects
- **AND** it SHALL not render preview, approve, or manual-takeover buttons
- **AND** it SHALL not render GM rationale, hidden notes, default outcome, or manual takeover notes

#### Scenario: Owning GM route remains mutable

- **GIVEN** a single-player campaign owner or co-op host opens the GM ledger route
- **WHEN** the route renders
- **THEN** the GM preview, approval, and manual-takeover controls SHALL remain available
- **AND** the GM-private projection MAY include private metadata for that owner/host viewer

### Requirement: Campaign GM cascade preview
Campaign GM interventions SHALL preview automatic cascades for accounting fixes, merchant reversal, roster recovery, repair/salvage adjustment, travel/time correction, and unit reload reconciliation before approval.

#### Scenario: GM approves automatic cascade
- **WHEN** a GM reviews a campaign intervention with resolvable cascade effects
- **THEN** the preview SHALL show net changes to funds, inventory, units, dates, logs, and mission state before commit

#### Scenario: GM takes manual control on conflict
- **WHEN** automatic cascade projection detects conflicting or ambiguous state changes
- **THEN** the intervention SHALL require manual takeover or explicit conflict resolution before commit

### Requirement: Co-op GM Funds Corrections Reach the Campaign Record's Intervention History

When a co-op host's GM funds correction commits through the live campaign host as the host-only `ApplyGmIntervention` command, the host SHALL append one entry for it to the saved campaign record's `gmInterventionEvents` through the record rewrite the host already runs inside that command's append transaction, with no second writer and no new campaign event type. The entry SHALL hold the correction's public summary, its signed C-bill delta, its intervention id and the commit sequence of the `FundsChanged` event that applied it, and SHALL hold no GM-private metadata. A resend of an already committed command and a refused command SHALL add no entry. The guest SHALL never receive the entry: the guest's frames and the campaign its mirror projects carry the committed `FundsChanged` only. A solo campaign's approval SHALL keep writing its entry through the owner's own campaign save.

#### Scenario: A co-op funds approval is listed in the record's intervention history

- **GIVEN** a journal-native co-op campaign with a live host
- **WHEN** the GM's `ApplyGmIntervention` for a funds correction commits a `FundsChanged` at sequence N
- **THEN** the saved record's `gmInterventionEvents` SHALL end with one `funds-transaction` entry whose `publicSummary` is the correction's summary, whose `after.transaction.amountCents` is the signed delta in cents, whose `interventionId` is the command's intervention id and whose `transactionId` is `campaign-event:<campaignId>:<N>`
- **AND** the entry SHALL carry no GM rationale, hidden notes, default outcome or manual-takeover notes
- **AND** the GM's own ledger SHALL list the entry after the page reloads the record

#### Scenario: A resend or a refusal adds no entry

- **GIVEN** a co-op funds correction already committed under one intent id
- **WHEN** the same intent is resent, or a correction is refused by the host
- **THEN** the saved record's `gmInterventionEvents` SHALL gain no entry

#### Scenario: The guest mirror never receives the history

- **GIVEN** a guest joined to the same co-op campaign
- **WHEN** the GM's funds correction commits
- **THEN** the guest's frame for it SHALL be the committed `FundsChanged` with only its delta, reason and resulting balance
- **AND** no frame the guest receives and no campaign its mirror projects SHALL carry an intervention history entry or the intervention id

#### Scenario: A solo approval's entry is unchanged

- **GIVEN** a single-player campaign with no co-op session
- **WHEN** the owner approves a funds correction
- **THEN** the approval's projected effect SHALL be appended to `gmInterventionEvents` by the owner's own campaign save
- **AND** no campaign command SHALL be sent

### Requirement: GM Repair Completion Replay
GM repair completion SHALL record the concrete repaired unit, consumed inventory and completed ticket using existing projected effect families. Preview SHALL NOT mutate state. Replaying the approved effects SHALL yield the same campaign state across save and reload.

#### Scenario: Repair approval survives save and replay
- **GIVEN** an approved GM repair completion and its starting campaign
- **WHEN** the campaign and ledger record are saved, reloaded and replayed
- **THEN** replay SHALL reproduce the approved unit, inventory, ticket and intervention state exactly

#### Scenario: Canned action skips terminal work
- **GIVEN** terminal tickets ahead of active tickets in a queue
- **WHEN** the canned GM completion command is built
- **THEN** it SHALL target the first active ticket

### Requirement: GM Control Plane Approval State

The campaign GM ledger control plane SHALL hold its preview, approval and manual-takeover state as one state with a token per generated preview. It SHALL refuse a control action that carries a stale token or that the current phase does not accept, and a refused action SHALL change nothing. While an approval is in flight the control plane SHALL accept neither a new preview nor a second approval. A refused approval MAY be retried. An approval whose apply threw SHALL be shown as failed, SHALL record nothing, and SHALL NOT be approvable again until a new preview is generated. A manual takeover SHALL be recorded at most once per preview.

#### Scenario: Approve in flight locks the controls
- **GIVEN** a ready preview whose approval is waiting for its apply answer
- **WHEN** the GM clicks approve again or generates a new preview
- **THEN** neither action SHALL be accepted
- **AND** the update SHALL be applied once

#### Scenario: Throwing apply is shown as failed
- **GIVEN** a ready preview
- **WHEN** the approval's apply throws
- **THEN** the control plane SHALL show the apply as failed with its reason
- **AND** no ledger row SHALL be recorded
- **AND** approve SHALL stay disabled until a new preview is generated

#### Scenario: Manual takeover records once
- **GIVEN** a preview that requires manual takeover
- **WHEN** the GM takes manual control twice
- **THEN** one manual record SHALL be appended
- **AND** the manual-takeover control SHALL be disabled

### Requirement: GM Ledger Rows Keep Persisted History

The campaign GM ledger SHALL show the campaign's persisted intervention rows together with the rows recorded in the current session. A persisted row and a session row of the same intervention id SHALL be shown once, as the session row. A persisted row without an intervention id SHALL always be shown. A co-op GM funds intent SHALL carry the approval's own intervention id, so the host's history entry and the session row name the same intervention.

#### Scenario: Persisted rows survive the first action
- **GIVEN** a campaign with persisted GM intervention rows
- **WHEN** the GM approves a new correction
- **THEN** the persisted rows and the new row SHALL all be shown

#### Scenario: One intervention is one row
- **GIVEN** an approved correction whose effect the campaign has written back
- **WHEN** the ledger renders
- **THEN** that correction SHALL appear as one row carrying its GM-private metadata

### Requirement: Distinct Effects Survive Ledger Row Merging

The campaign GM ledger SHALL retain distinct persisted effects of one intervention as distinct rows when merging them with session history. A session approval SHALL replace at most one persisted row of that intervention and its private metadata SHALL appear once. Rendered row identifiers SHALL be unique. Persisted rows without an intervention id SHALL remain visible. With no session history, all persisted effects SHALL remain visible through player-safe projection.

#### Scenario: Repair completion has two saved effects
- **GIVEN** a repair approval with persisted repair-ticket and base-unit-state effects sharing one intervention id and one session approval row
- **WHEN** the ledger merges saved and session rows
- **THEN** both effects SHALL remain distinct with unique row identifiers
- **AND** the private approval metadata SHALL appear once and SHALL NOT enter the player projection

#### Scenario: Reload and legacy saves
- **GIVEN** persisted multi-effect interventions and legacy rows without intervention ids
- **WHEN** the campaign reloads without session history
- **THEN** all persisted rows SHALL remain visible with their distinct identities and player-safe summaries

### Requirement: GM Ledger Browser Proof Runs on Pull Requests

The existing pull-request Chromium regression gates SHALL execute the GM campaign ledger control-plane spec once across their two shards, on one worker with zero retries. The spec SHALL await the exposed campaign store before accessing it and SHALL assert repair completion's distinct ticket and unit-state effects. Campaign time assertions SHALL wait for a readable initial date. The CI planner and workflow invocation SHALL agree on the selected file inventory.

#### Scenario: GM ledger test file enters the PR gate
- **GIVEN** a code or E2E pull request
- **WHEN** the two E2E shards allocate their live test census
- **THEN** all seven GM ledger browser tests SHALL be selected once on one shard with zero retries

#### Scenario: E2E store exposure follows page hydration
- **GIVEN** the campaign page is visible before the E2E store hook is published
- **WHEN** the spec reads campaign time or clears client state
- **THEN** the spec SHALL wait for store exposure rather than reporting a campaign hydration failure
