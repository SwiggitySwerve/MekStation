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

#### Scenario: Only a secondary record survives

- **WHEN** the last reference is a replica journal, grant, cursor, applied view, migration, replacement receipt, operation review or staged operation
- **THEN** the rehearsal SHALL block activation for each missing campaign and name each distinct source
- **AND** item and committed-rules streams for one grant SHALL identify the same replica source
- **AND** an unpaired rules stream SHALL block even if its owner is present
- **AND** malformed or ambiguous replica keys SHALL block without exposing private grant IDs

#### Scenario: A co-op session precedes its first revision

- **WHEN** a seat, claim, hosted mission or encounter references a session without a revision row
- **THEN** the registration match SHALL identify that session only if the stored match ID and campaign ID agree with the reference
- **AND** an absent match store SHALL leave the reference unchecked and block activation
- **AND** a creation claim SHALL require a reserved player slot, a recorded GM seat and a force in that campaign
- **AND** a collision with a real mission or a claim for an unknown force or mission SHALL block activation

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

#### Scenario: An earlier document could not adopt the saved row

- **GIVEN** a flush landed and a second document edited that campaign before it could adopt the server revision
- **WHEN** the next reload sees the original flush marker beside a newer local campaign, roster or pending battle result
- **THEN** the local edit SHALL survive and the browser SHALL save it against the verified revision
- **AND** browser defaults added on reload alone SHALL NOT cause a second write

#### Scenario: A pending edit survives without its roster key

- **WHEN** the verified base or landed flush carries a roster and the browser no longer has this campaign's roster
- **THEN** the next save SHALL retain that verified roster alongside the later campaign edit
- **AND** a roster present for the same campaign SHALL take precedence even when empty

#### Scenario: The verified row has no roster

- **WHEN** a verified load keeps a pending edit or a current cached campaign and the row has no roster
- **THEN** the browser SHALL keep the roster for that campaign if present and otherwise initialize an empty roster for it
- **AND** a clean cache hit SHALL NOT cause a save just to initialize the roster

#### Scenario: Reloading the roster after a saved flush

- **WHEN** the separate roster returns from browser storage with a numeric salary override
- **THEN** the roster SHALL preserve that amount, including zero, through reload and the next save
- **AND** a missing or null salary SHALL keep the role default

#### Scenario: Another write has the same rules

- **WHEN** the record at N+1 differs in a client-written field, save timestamp or origin device
- **THEN** the browser SHALL NOT adopt that record as its own flush

### Requirement: Keep lifecycle-gated campaign records out of offline caches

A campaign record read SHALL require a network response so the server can check the caller's lifecycle reader level.

#### Scenario: Offline readers cannot reuse another reader's campaign

- **WHEN** a campaign record is requested with or without a declared lifecycle reader level
- **THEN** the response SHALL include `Cache-Control: no-store` and vary by `X-MekStation-Lifecycle-Rules`
- **AND** neither the service worker nor the browser HTTP cache may supply a saved response while offline
