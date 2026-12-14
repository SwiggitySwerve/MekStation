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

#### Scenario: A pending review survives a successful restoration

- **WHEN** the supplied records reconcile but a GM decision remains
- **THEN** the report distinguishes clean data from readiness and the command exits with status 3
- **AND** status 0 requires no blockers and no outstanding review for the supplied set
