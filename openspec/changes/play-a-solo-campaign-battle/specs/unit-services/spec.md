## ADDED Requirements

### Requirement: Exact catalog counts and fresh live scores

A catalog count request SHALL use the same family and search criteria as a full list without loading unit definitions for Battle Value or serializing entries. Indexed ID resolution SHALL preserve the first matching entry and respect replacement indexes. Force and live catalog scoring SHALL share the equipment dependency revision without loading unused catalogs.

#### Scenario: Counting a filtered family

- **WHEN** a client requests a count with a family and search string
- **THEN** the returned count equals the number of entries in the corresponding full response
- **AND** invalid count selectors are refused and ordinary list responses retain their data

#### Scenario: A catalog changes during scoring

- **WHEN** equipment, ammunition or a name mapping changes while a live family calculation is running
- **THEN** a subsequent lookup uses the new dependencies and the earlier result cannot populate the current cache
- **AND** explicitly selected historical report values remain independent of live catalog revisions
