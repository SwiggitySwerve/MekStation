## ADDED Requirements

### Requirement: Guarded solo battle creation

A solo development preview SHALL bind the effective values and pinned version in canonical key order separately from roster and scenario checks. The service SHALL authenticate, check existing launch identity first, and resolve a fresh selection and campaign snapshot under the final write guard. It SHALL record a fingerprint of the accepted request, the actual match and its encounter linkage. Only a matching terminal result SHALL complete the encounter.

#### Scenario: Launch races a settings change

- **WHEN** an edit wins before a fresh launch with an obsolete review
- **THEN** the launch fails with the current review and no match is created
- **AND** unrelated saves do not change the settings digest

#### Scenario: The original launch already committed

- **WHEN** the owner retries the exact launch after another rules change
- **THEN** the same playable match and original rules are returned and a changed request is refused

#### Scenario: A ready unit deploys for the first time

- **WHEN** a roster unit has no saved combat state and its authoritative readiness is Ready
- **THEN** its opening condition comes from its assigned construction, with full armor, structure and mounted ammunition bins, zero heat and the assigned pilot's current wounds
- **AND** a damaged unit missing its condition is refused

#### Scenario: A second launch competes for the same deployment

- **WHEN** an encounter lacks a source binding to the selected campaign, mission and scenario, or its scenario, roster unit or pilot is already deployed in that campaign
- **THEN** launch fails without linking a match
- **AND** a completed match releases its deployment while retaining the original identities

#### Scenario: An opponent uses a campaign identity

- **WHEN** the opposing force claims a campaign unit or a pilot on the campaign roster, including a reserve pilot
- **THEN** the service refuses the deployment before linking an encounter
- **AND** pilots on either side of an active battle remain unavailable for another deployment in the same campaign
