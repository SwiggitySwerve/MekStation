## ADDED Requirements

### Requirement: New producer fidelity stamp

Every newly produced game history SHALL carry GameCreated.payload.replayFidelityVersion equal to 2. This metadata SHALL introduce no gameplay rule, RNG consumption, event reordering or exactness guarantee.

#### Scenario: New game paths
- **WHEN** the engine, interactive session, multiplayer bootstrap, direct runner or runtime demo produces a new history
- **THEN** its creation payload carries version 2
- **AND** removing only that stamp restores each moved lock's exact prior encoder bytes and prior hash

### Requirement: Retained histories preserve producer metadata

Import, storage, recovery, adoption and live mirror paths SHALL retain explicit versions and SHALL leave an absent stamp absent, interpreted as 1 without mutation.

#### Scenario: Legacy and stamped histories round trip
- **WHEN** a history with absent, 1 or 2 metadata crosses IndexedDB, cold recovery, server recovery, adoption or the live mirror
- **THEN** semantic content and the stamp are retained
- **AND** bytes read from storage remain unchanged by recovery
- **AND** the historical committed recording remains byte-identical

### Requirement: Published fidelity rules are append only

Published versions 1 and 2 SHALL remain rule-free. New semantic rules SHALL require exactly the next writer number and SHALL retain existing rule definitions and thresholds. Consumers SHALL reject rules introduced at a published rule-free version.

#### Scenario: Future release 3 witness
- **WHEN** a detached C-1c 2b rule is introduced at 3 after writer 2
- **THEN** it is disabled for log 2 and enabled for logs 3 and 4
- **AND** introduction at 2, skipped versions, deletion or modification of a published rule fails validation

### Requirement: Stored-log readers declare their maximum

A stored-log GET SHALL refuse a log when any GameCreated is stamped above the requester's reader maximum, whatever malformed stamps precede or follow it. Every caller SHALL send the shared reader-maximum constant rather than a literal version.

#### Scenario: Mixed malformed and future stamps
- **WHEN** a log holds a malformed stamp and a stamp above the requester's maximum, in either order
- **THEN** the route refuses it with the reload reason and sends no log

#### Scenario: Caller declares a literal maximum
- **WHEN** a caller spells the reader maximum as a literal or omits the shared constant
- **THEN** the caller scan fails
