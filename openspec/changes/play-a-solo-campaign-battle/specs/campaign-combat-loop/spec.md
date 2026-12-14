## ADDED Requirements

### Requirement: One reviewed solo operation

An enrolled development campaign SHALL have at most one operation under review, in play or awaiting application. Preparing it SHALL verify the owner and campaign head, derive the offer from the campaign, check the selected force and pilot assignments, and persist the pending mission, deployment and review together. A refusal SHALL leave none of those changes.

#### Scenario: Assigning a reserve

- **WHEN** the owner seats an available reserve between operations
- **THEN** both sides of the assignment change together, the former pilot stays on the roster and both pilots keep their histories
- **AND** a pending operation prevents a different assignment

#### Scenario: Reopening the review

- **WHEN** an owner repeats an identical preparation while its review is open
- **THEN** the same deployment is available without duplicating a mission, encounter, force or pilot
- **AND** another operation or reuse of the command ID with different inputs is refused

#### Scenario: The selected force does not fit

- **WHEN** the formation or deployment zones cannot hold both sides
- **THEN** the player sees the constraint and no partial deployment is saved

### Requirement: Atomic solo settlement

The local source SHALL derive the completed result from the authenticated saved battle, original deployment and current campaign. It SHALL commit the campaign ledger, condition, mission, pilot participation, wounds, experience, eligible awards, career records, contract payments, salvage allocation, repair tickets, any journal checkpoint, operation closure and a receipt in one transaction. A receipt SHALL identify the campaign and match, record the result and application time, and report affected units and pilots, payment, salvage value and new ticket count.

#### Scenario: An interrupted application

- **WHEN** a write fails after pilot credit begins but before the receipt commits
- **THEN** no consequence or receipt persists, the completed battle remains available and the owner can retry after reopening

#### Scenario: A lost reply

- **WHEN** the authorized owner applies a committed result again, including after another battle
- **THEN** the original receipt is returned without repeating any effect
- **AND** access is checked before returning that receipt

#### Scenario: Inconsistent evidence

- **WHEN** the stored match, owner, campaign, digest, receipt or applied ledger disagree during application
- **THEN** the source refuses the request without issuing replacement credit

#### Scenario: A casualty and an undeployed reserve

- **WHEN** a deployed pilot dies and the owner applies the outcome
- **THEN** the campaign records the casualty, the pilot career records the battle and survival result once, and the reserve receives no participation credit
- **AND** the roster and next deployment show the resulting availability

## MODIFIED Requirements

### Requirement: Automatic Outcome Enqueue

On `CombatOutcomeReady`, the browser campaign store SHALL append a campaign-linked session's outcome to that campaign's `pendingBattleOutcomes`, ignore unlinked sessions, and drop a duplicate `matchId`. The development solo source SHALL hold a completed operation for explicit settlement without publishing it to this browser queue.

#### Scenario: Campaign-linked completion enqueues the outcome

- **THEN** campaign C's outcome is appended

#### Scenario: Standalone skirmish is ignored

- **THEN** no campaign's queue changes

#### Scenario: Duplicate outcome is dropped

- **THEN** a second outcome with the same `matchId` changes nothing

#### Scenario: Solo completion awaits application

- **WHEN** a reviewed solo battle ends
- **THEN** the source offers the result for review and leaves its campaign effects unapplied until the owner requests settlement

### Requirement: Launched Campaign Sessions Start Battle-Ready

A fresh campaign unit SHALL start with full armor and structure from its admitted construction. A returning solo unit SHALL start with its verified remaining condition and retain its construction limits separately. A session SHALL require evidence of combat, withdrawal, concession or a reached configured turn limit before recording a terminal outcome.

#### Scenario: Fresh campaign battle survives the initiative roll

- **THEN** a fresh 4-vs-4 mission advances from Initiative to Movement with all eight units alive at full values and no terminal outcome

#### Scenario: Terminal outcomes require justifying events

- **THEN** the log justifies the terminal outcome through combat, withdrawal, concession or the recorded turn limit

#### Scenario: A survivor returns with damage

- **WHEN** a damaged survivor launches again without repairs
- **THEN** the opening preserves its saved armor, structure, heat, ammunition by bin and assigned pilot wounds

### Requirement: Engine-Derived Outcome Pilot Attribution

Unit combat deltas from a completed session SHALL carry the session unit's `pilotRef` alongside its session-scoped unit id. Outcome application SHALL resolve roster entries and vault pilots by that `pilotRef`, falling back to the unit id only when it is absent (old outcomes, fixtures). Kill attribution SHALL still look up the session unit id in the after-action report's per-unit rows. The browser processor SHALL skip an unresolvable `pilotRef` with a warning. Solo settlement SHALL require a matching roster and vault pilot for every deployed player unit and exclude opponents from player credit. Session unit ids (side–slot–unitRef composites) SHALL NOT be treated as roster pilot ids, and no test SHALL rig pilot ids to that shape.

#### Scenario: An engine-derived outcome grants XP to the assigned pilot

- **THEN** each assigned pilot is resolved by `pilotRef` and gets XP, mission count, and kills

#### Scenario: Outcomes without pilot linkage keep the legacy resolution

- **THEN** deltas without `pilotRef` resolve by unit id

#### Scenario: Unresolvable pilot linkage skips without failing

- **THEN** the browser processor skips that delta’s pilot updates with a warning and applies the rest

#### Scenario: A deployed solo pilot cannot be credited

- **WHEN** the assigned player pilot is missing or already has a conflicting career record
- **THEN** solo settlement refuses the entire application and keeps the battle available
