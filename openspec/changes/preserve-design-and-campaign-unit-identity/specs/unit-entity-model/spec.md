## ADDED Requirements

### Requirement: Design identity and revision

The system SHALL identify a design by source, family and design ID. Assignment SHALL pin its revision or an immutable snapshot. Editing the source SHALL leave existing assignments unchanged. A new library copy SHALL have its own identity even when its name matches the original.

#### Scenario: Copy and revise a design

- **WHEN** a player assigns version 1 of a library copy and saves version 2
- **THEN** the assigned unit retains version 1 and the original design is unchanged
- **AND** if version 1 becomes unavailable, the system reports the missing revision and derives no repair limits from version 2

#### Scenario: Create without a source design

- **WHEN** a player saves a new draft and reopens it in another tab
- **THEN** the library identity survives the change of tab and no catalog origin is inferred from its name

#### Scenario: Keep the assigned construction

- **WHEN** the server accepts a new roster assignment
- **THEN** it keeps the construction read from its own catalog or the named library revision in the same transaction
- **AND** a later catalog edit, library pruning or deletion of the library design leaves that copy unchanged
- **AND** an existing assignment without proof of its original construction does not acquire today's catalog contents as historical evidence

#### Scenario: A stored copy disappears

- **WHEN** the server still has an assignment but cannot verify its construction
- **THEN** it reports the affected roster unit and refuses to substitute another design
- **AND** recovery of a recorded assignment requires a matching digest

#### Scenario: A legacy custom assignment lacks a revision

- **WHEN** an existing custom roster entry has neither a captured copy nor a saved version
- **THEN** preserve the entry on a later save and report the missing evidence before a new launch or repair calculation
- **AND** refuse a new custom enrollment without a saved version
- **AND** leave historical recordings unchanged

#### Scenario: Two units share a missing catalog reference

- **WHEN** only one has a verified assigned copy
- **THEN** that copy can admit only its own roster instance in its own campaign
- **AND** the other unit still needs its own verifiable construction

#### Scenario: A force changes slots

- **WHEN** two force assignments exchange places
- **THEN** the campaign and roster identifiers move together with the unit
- **AND** the force totals still reflect the construction each unit received

#### Scenario: Repair limits from an earlier save

- **WHEN** a saved custom unit has repair limits without evidence of the assigned design and version
- **THEN** verify the limits against the assigned construction before reuse and preserve the unit's current damage
- **AND** if the construction is unavailable, identify the affected version and leave those limits unavailable

### Requirement: Installed equipment and edits

A save and reopen SHALL preserve each installation, its type, placement, occupied slots and links. An edit SHALL change only the selected facts and their dependent values. The system SHALL report conflicting facts that prevent a faithful save before writing.

#### Scenario: One distributed system

- **WHEN** six critical slots across two torsos identify one Triple Strength Myomer system and the movement summary omits it
- **THEN** reopening preserves one system and all six placements
- **AND** removing the system and saving again leaves neither the system nor its slots

#### Scenario: A placement is readable but not editable

- **WHEN** the editor can retain a source placement but cannot edit it, including Triple Strength Myomer alongside a Supercharger
- **THEN** an unedited save or unrelated edit preserves the original token and position without creating another installation
- **AND** an edit that would overwrite the placement or make its meaning ambiguous is refused before writing, with the draft still open
- **AND** changing an armor or structure type removes only the old markers for the changed type

#### Scenario: Two installations of one type

- **WHEN** the player moves one of two identical installations
- **THEN** each retains its own links and the other stays in place
- **AND** removing the linked installation clears its link without selecting the other copy

### Requirement: Family facts and derived values

The system SHALL retain family-specific facts separately from computed totals and recorded historical results. BattleMechs and ProtoMechs use their respective locations, vehicles their sections, aerospace and capital units their arcs, battle armor its troopers and infantry its personnel. A missing value SHALL remain distinct from zero. An operation requiring unavailable facts or unsupported family capabilities SHALL fail before writing and identify the missing fact or capability.

#### Scenario: Missing infantry mass

- **WHEN** a calculation requires a mass that the infantry record cannot supply
- **THEN** the operation reports missing mass without substituting BattleMech defaults

#### Scenario: Zero movement

- **WHEN** a design explicitly has zero jump movement
- **THEN** reopening retains zero and does not request a missing value

### Requirement: Campaign unit and battle identity

Each campaign SHALL track pilot assignment and condition by roster unit ID. A battle unit ID SHALL resolve within its match through the launch manifest. Ambiguous results SHALL remain unattributed.

#### Scenario: Deployment order changes

- **WHEN** two units of one design swap slots between matches and results arrive after reload
- **THEN** each result applies to the roster entry recorded for that match regardless of slot, name or current pilot
