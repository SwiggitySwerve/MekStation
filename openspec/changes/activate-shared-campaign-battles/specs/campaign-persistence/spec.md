## ADDED Requirements

### Requirement: Rehearse conversion on isolated copies

The coordinator SHALL require an explicit set of stopped copies, verify a backup and independently restore it, and confine conversion writes to a separate stage. It SHALL compare inventories, schema changes, identities, links, histories, access, delivery and continuation across the supplied stores. The originals SHALL remain unchanged.

#### Scenario: Conversion stops partway through

- **WHEN** a staged transaction is interrupted
- **THEN** the transaction rolls back and another attempt can start from the verified copies
- **AND** a replaced source, damaged backup or changed stage cannot supply a successful proof

#### Scenario: A selection is missing

- **WHEN** verified observations for the original campaign, source instance, payload and build agree with the supported default for every comparison
- **THEN** conversion can pin the selection once and record the decision
- **AND** a difference or missing proof leaves a GM choice pending after restart
- **AND** repeating conversion preserves the decisions, original histories and explained row changes

#### Scenario: The source set has an unresolved identity

- **WHEN** a campaign exists only in the browser, is unclaimed or has conflicting required links
- **THEN** the report identifies the blocker and prevents activation
- **AND** absent optional links remain available for investigation

#### Scenario: A required campaign is missing

- **WHEN** a retained row, hosted match or campaign journal names a campaign absent from the supplied campaign store
- **THEN** the rehearsal SHALL block activation and report the missing campaign ID and referencing table or journal
- **AND** retained receipts alone SHALL NOT establish an intentional deletion

#### Scenario: A solo battle outlives its encounter

- **WHEN** a solo battle is inspected before or after settlement
- **THEN** an existing encounter SHALL name the saved match and agree with the state reconstructed from events
- **AND** only a completed battle MAY lack an encounter row
- **AND** a missing or different match ID on a present row SHALL block activation and continuation

#### Scenario: A pending review survives a successful restoration

- **WHEN** the supplied records reconcile but a GM decision remains
- **THEN** the report distinguishes clean data from readiness and the command exits with status 3
- **AND** status 0 requires no blockers and no outstanding review for the supplied set

### Requirement: Recognize a saved campaign edit with server-owned rules

The browser SHALL compare a pending flush with the stored record using the schema version, campaign id, save timestamp, origin device and every body field except the server-owned house rules. The existing instance and version checks SHALL still apply.

#### Scenario: A reload or return follows a successful flush

- **GIVEN** an edit flushed at version N and retained house rules on the server
- **WHEN** the same campaign instance returns the matching write at N+1
- **THEN** the browser SHALL recognize its write and use N+1 as the base for later edits
- **AND** an edit made after the flush SHALL remain dirty

#### Scenario: Another write has the same rules

- **WHEN** the record at N+1 differs in a client-written field, save timestamp or origin device
- **THEN** the browser SHALL NOT adopt that record as its own flush
