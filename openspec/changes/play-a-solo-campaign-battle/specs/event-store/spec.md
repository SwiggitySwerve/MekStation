## ADDED Requirements

### Requirement: Verified solo journal reads

A solo journal read SHALL check the ordered event chain through the requested revision. A cached snapshot proof SHALL be bounded to one database handle and keyed by the stored row, its ordered relations and the validation pipeline. Warm and cold reads SHALL enforce the same stream, authority, sequence, linkage, schema and projection checks.

#### Scenario: A relation changes after verification

- **WHEN** an earlier causation or entity reference changes while the head remains unchanged
- **THEN** the old proof cannot authorize the changed snapshot
- **AND** reading a page of relations produces the same ordered data and failures as reading the events individually

#### Scenario: Repeated scans exceed capacity

- **WHEN** a valid stream spans multiple pages and exceeds the proof cache capacity
- **THEN** repeated reads still return the full verified projection with bounded proof and admission history
- **AND** reading another campaign on the same handle cannot transfer authority or a projection
