## ADDED Requirements

### Requirement: Development producer rule compatibility

Development producer 3 SHALL require a strict, complete battle rules block even for defaults. Its recorded rules and campaign deployment semantics SHALL remain fixed. A change to either requires a later producer version. Published releases 1 and 2 and production writers SHALL retain their contracts. Historical facts SHALL remain reviewable wherever supported without adding inferred values to the recording. The explicit development continuation reader SHALL require verified provenance and a supported unit family for historical calculations.

#### Scenario: A historical opening lacks recorded choices

- **WHEN** the development reader reviews a supported historical opening
- **THEN** it reports “Rules not recorded” and leaves the original bytes unchanged
- **AND** a producer 2 stamp alone cannot authorize historical continuation

#### Scenario: A verified historical interactive shot

- **GIVEN** an external source verifies a producer 2 BattleMech opening from `d5b4184e848829c6f087996691178522d7d90f72`
- **WHEN** the development reader resumes an interactive ranged attack
- **THEN** each pilot wound adds +1 and hull-down gives +2 even without cover
- **AND** the historical session preserves leg hits without redirecting or absorbing them
- **AND** the reader refuses to infer these calculations for a mixed-family opening or a provenance claim inside the recording

#### Scenario: An incomplete development opening claims defaults

- **WHEN** a required choice, block or version is missing or unsupported
- **THEN** the reader rejects it before continuing

#### Scenario: A public writer receives a private match

- **WHEN** a replay request names a reserved development match or carries a development opening
- **THEN** the writer refuses it before writing a recording or changing the public index
