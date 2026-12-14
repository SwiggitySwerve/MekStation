## ADDED Requirements

### Requirement: Authority for shared battle rules

The campaign source SHALL check the authenticated actor, active GM seat, live host binding and current durable authority at commit. It SHALL use the campaign rules command for edits. An import, direct save, tactical seat or guest approval SHALL NOT grant edit access.

#### Scenario: Authority changes in the queue

- **WHEN** a GM loses the seat or the host stops accepting commands before a queued save reaches the commit
- **THEN** the save is refused without committing a campaign, journal entry or receipt

#### Scenario: A save was committed before the reply was lost

- **WHEN** the authorized GM retries the same command after an intervening edit
- **THEN** the source recognizes the committed request without reapplying the old settings
- **AND** a revoked actor cannot reuse the receipt as authority
