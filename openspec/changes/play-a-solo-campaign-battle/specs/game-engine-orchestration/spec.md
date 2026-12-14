## ADDED Requirements

### Requirement: Solo player actions and visible history

The server SHALL accept a player decision only for the current battle position and authorized side. The player view SHALL derive displayed state from the visible event sequence, withholding sealed opposing choices until reveal, the private seed, continuation rolls, command log and opposing combat profiles. The server SHALL retain the complete evidence for recovery.

#### Scenario: Reopen during a sealed choice

- **WHEN** the owner resumes while the opponent has a sealed declaration
- **THEN** the visible log and state still hide that declaration
- **AND** an action based on an obsolete event count changes nothing

#### Scenario: An earlier result invalidates a locked choice

- **WHEN** the engine emits an invalidated attack while advancing a locked WeaponAttack phase and confirms a phase change or game end in that batch
- **THEN** the complete resolution stays in order and recovery can continue past it
- **AND** an invalid new declaration still consumes no activation or dice

### Requirement: Verified solo history reuse

The source MAY reuse verification of the same committed match digest within a bounded cache on the same database handle. It SHALL still verify the saved content, owner, campaign and encounter linkage, and reconstruct the continuation state from the saved record. Unknown history SHALL pass full command replay before its verification is reused.

#### Scenario: Alternating completed matches

- **WHEN** the owner repeatedly opens two unchanged matches
- **THEN** each can retain its own verification without keeping mutable sessions in the cache
- **AND** modified evidence, lost authority or a mismatched live encounter cannot be accepted on the strength of a cache hit
