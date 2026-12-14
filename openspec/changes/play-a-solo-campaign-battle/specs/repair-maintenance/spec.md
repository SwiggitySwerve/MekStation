## ADDED Requirements

### Requirement: Outstanding repairs at solo settlement

The solo source SHALL calculate new repair work against the unit's construction limits after accounting for work already committed by active tickets. It SHALL preserve the actual damaged condition until work is performed. Completed and cancelled tickets SHALL reserve no future work.

#### Scenario: The second battle causes no additional loss

- **WHEN** a survivor returns with the same deficits and the original tickets are still queued
- **THEN** settlement retains those tickets and creates no duplicates

#### Scenario: Additional loss on a unit under repair

- **WHEN** a later battle increases a deficit with existing active tickets
- **THEN** only the uncovered deficit for that unit and location, bin or component can produce additional work
