## ADDED Requirements

### Requirement: Solo review and withdrawal

For an enrolled workspace the source SHALL require the same open review before and after launch preparation. The deployment SHALL bind the selected roster instances and pilots, the scenario, and an equal number of canonical opponents. The offer, map, turn limit, effective rules and opposing force SHALL be reviewable before launch. A changed deployment SHALL require withdrawal and a fresh review.

#### Scenario: A review closes during preparation

- **WHEN** another request cancels the review while preparation is running
- **THEN** the pending launch fails without creating or linking a match
- **AND** calling the headless launch service cannot bypass this check

#### Scenario: Withdrawal with shared vault records

- **WHEN** the owner cancels an unlaunched review
- **THEN** the service releases the pending mission and closes the review in one transaction
- **AND** only staging still matching the stored server fingerprints and free of surviving references may be deleted
- **AND** an edited encounter retained with the exact unlaunched binding loses that binding

#### Scenario: Missing proof or a launched match

- **WHEN** a review lacks staging evidence
- **THEN** withdrawal preserves its vault records
- **AND** a launched operation cannot be withdrawn, even after combat ends
