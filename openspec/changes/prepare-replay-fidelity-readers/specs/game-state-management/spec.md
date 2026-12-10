## ADDED Requirements

### Requirement: Replay producer-rules reader compatibility

Readers SHALL read an absent GameCreated replayFidelityVersion as 1 without mutation, validate explicit positive safe integers, accept supported versions through their maximum and refuse newer versions with named reload-required. The preparation reader maximum SHALL be 2. Producers SHALL remain unchanged and SHALL NOT stamp 2 in this change. Published producer-rules versions SHALL never acquire new rules retroactively; C-1c 2b SHALL use version 3 for its separately introduced rule. Version 1 exactness SHALL require evidence; missing evidence SHALL remain unresolved in subsequent projection work.

#### Scenario: Retained legacy creation
- **WHEN** a reader loads an absent or explicit-1 creation
- **THEN** it reads version 1 and preserves the original payload and serialized bytes

#### Scenario: Unsupported or malformed creation
- **WHEN** a creation version exceeds the reader maximum
- **THEN** it blocks with reload-required before event application, acknowledgement or readiness
- **WHEN** a version is malformed
- **THEN** it reports invalid history separately

### Requirement: Authorized multiplayer reader admission

SessionJoin SHALL optionally advertise replayFidelityReaderMaxVersion as a positive safe integer; absence SHALL mean 1. The server SHALL forward it to the host. After authentication and membership verification the host SHALL compare the retained seed even on tail resumes. For an incompatible active join the host SHALL send the viewer-authorized real LobbyUpdated(active), Error(PROTOCOL_VIOLATION, reload-required reason), Close, then detach, with no GameCreated, Event or replay frames before refusal. Non-active metadata SHALL NOT be fabricated as active. A production socket SHALL remain outside live fan-out until compatibility succeeds, with a bounded SessionJoin timeout.

#### Scenario: Incompatible active reader
- **WHEN** an authenticated current member joins an active version-2 match without capability
- **THEN** baseline, Error and Close arrive in that order before detachment with no seed or replay frames

#### Scenario: Supported or legacy reader
- **WHEN** a reader advertises a maximum at least the seed version, or an absent capability joins a version-1 match
- **THEN** the existing replay path remains available

#### Scenario: Unauthorized or malformed request
- **WHEN** identity or membership fails
- **THEN** no lobby or compatibility details are disclosed
- **WHEN** the wire capability is invalid
- **THEN** the socket validator refuses the request without replay

#### Scenario: Reader never completes its join

- **WHEN** an authenticated socket never sends a valid SessionJoin
- **THEN** its bounded handshake timeout closes it without seed or replay delivery

### Requirement: Visible terminal reader reload

The client and session hook SHALL expose reload-required as terminal, close transport, cancel reconnects and withhold readiness and receipts for rejected seeds. Lobby and spectator pages SHALL render a shared Reload action instead of indefinite joining or loading. Cold recovery and Replay Library SHALL distinguish unsupported versions from corruption.

#### Scenario: Reload request reaches either page
- **WHEN** the server refuses the reader or a future seed reaches a prepared client
- **THEN** the hook reports reload-required and both pages offer Reload without reconnecting indefinitely

### Requirement: Preparation rollout limitation

This preparation SHALL document that old pre-preparation lobby tabs may already receive creation/start events before launch. Deployment SHALL NOT claim those tabs automatically gain the new error handling. Their refresh or retirement SHALL be a prerequisite or accepted limitation of the separate writer rollout.

#### Scenario: Original lobby tab survives deployment
- **WHEN** an original pre-preparation lobby tab remains open
- **THEN** its pre-launch seed delivery and missing new Reload UI remain an explicit accepted limitation
