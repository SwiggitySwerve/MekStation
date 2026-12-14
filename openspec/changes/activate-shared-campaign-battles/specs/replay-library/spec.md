## MODIFIED Requirements

### Requirement: Development producer rule compatibility

The current writer and maximum reader SHALL use producer 3. It SHALL require a strict, complete battle rules block even for defaults. Its recorded rules and campaign deployment semantics SHALL remain fixed. A change to either requires a later producer version. Published releases 1 and 2 SHALL retain their original contracts. Historical facts SHALL remain reviewable wherever supported without adding inferred values. Explicit historical continuation SHALL require verified provenance and a supported unit family.

#### Scenario: A historical opening lacks recorded choices

- **WHEN** a reader reviews a supported historical opening
- **THEN** it reports “Rules not recorded” and leaves the original bytes unchanged
- **AND** a producer 2 stamp alone cannot authorize historical continuation

#### Scenario: A verified historical interactive shot

- **GIVEN** an external source verifies a producer 2 BattleMech opening from `d5b4184e848829c6f087996691178522d7d90f72`
- **WHEN** the explicit continuation reader resumes an interactive ranged attack
- **THEN** each pilot wound adds +1 and hull-down gives +2 even without cover
- **AND** the historical session preserves leg hits without redirecting or absorbing them
- **AND** the reader refuses to infer these calculations for a mixed-family opening or a provenance claim inside the recording

#### Scenario: An incomplete current opening claims defaults

- **WHEN** a required choice, seed, block or version is missing or unsupported for producer 3
- **THEN** the reader rejects it before continuing

#### Scenario: A public writer receives a private match

- **WHEN** a replay request names a reserved development or co-op match, supplies private condition or lacks the necessary server binding for campaign rules
- **THEN** the writer refuses it before writing a recording or changing the public index

#### Scenario: A reader predates the writer

- **WHEN** a client requests a stored game or joins a hosted session with an insufficient reader maximum
- **THEN** it receives a reload reason before receiving an incompatible opening
- **AND** a missing capability is treated as version 1
