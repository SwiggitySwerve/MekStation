## ADDED Requirements

### Requirement: Solo battle rules authority

The development service SHALL bind a solo principal at creation and authenticate it again inside each write guard. Only SetHouseRules SHALL commit a complete validated selection. It SHALL compare the snapshot version or exact journal head, protect the rules revision separately, persist a receipt atomically and refuse unresolved authority. Ordinary snapshot writes SHALL preserve stored choices and exclude caller-supplied initial choices. Journal authority SHALL replay the selection from events.

#### Scenario: Retrying a confirmed operation

- **WHEN** the authenticated owner resubmits the same command after a restart
- **THEN** the original receipt is returned even if another save has advanced the head
- **AND** different inputs under that ID and stale fresh commands write nothing

#### Scenario: A disconnected host does not establish ownership

- **WHEN** a caller lacks the bound credential or the campaign has shared authority
- **THEN** an edit, including a retry, fails without a write or publication

#### Scenario: The selection is unchanged

- **WHEN** the owner submits a new command whose normalized selection is already effective
- **THEN** the source saves its receipt without advancing the rules revision or campaign head
