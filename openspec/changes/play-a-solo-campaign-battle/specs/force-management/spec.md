## ADDED Requirements

### Requirement: Assignment lookup and live force totals

Checking a pilot assignment SHALL look for a duplicate in the target force without hydrating unrelated forces or calculating their unit statistics. Resolution SHALL preserve slot order, same-slot updates, cross-force reuse and missing-assignment results. Force totals SHALL use the current unit contents and live equipment dependencies.

#### Scenario: Reassigning a slot with other forces in the vault

- **WHEN** the same pilot occupies the target slot or a slot only in another force
- **THEN** the duplicate check allows the update
- **AND** a different slot in this force still produces the original duplicate refusal

#### Scenario: A bound construction or live design changes

- **WHEN** the next calculation receives different design content or a changed equipment dependency
- **THEN** it cannot reuse a stale score
- **AND** a bound construction that fails verification cannot fall back to a live design
