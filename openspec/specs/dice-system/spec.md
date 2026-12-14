# Dice System Specification

## Purpose

Single source of truth for gameplay randomness. `D6Roller` returns one die and `DiceRoller` returns a full 2d6 result. Rollers are injected everywhere (combat, falls, physical attacks and others) so that tests are deterministic, seeds can be set, and replays and server-authoritative play work.

## Requirements

### Requirement: D6Roller Type Definition

`D6Roller` SHALL be a no-argument function returning a uniformly distributed integer from 1 to 6. Any function that accepts one SHALL use the injected roller instead of the default.

#### Scenario: D6Roller returns valid d6 range

- **WHEN** a `D6Roller` is called
- **THEN** it SHALL return an integer from 1 to 6, uniform over enough samples

#### Scenario: D6Roller is injectable

- **WHEN** a function receives a custom `D6Roller`
- **THEN** it SHALL call that roller and its behavior SHALL follow the roller's output

### Requirement: DiceRoller Type Definition

`DiceRoller` SHALL return `{dice, total, isSnakeEyes, isBoxcars}`, where `dice` is a readonly array of exactly two values from 1 to 6. `isSnakeEyes` is true only for a total of 2, and `isBoxcars` only for 12.

#### Scenario: DiceRoller returns complete result object

- **THEN** the result SHALL have `dice` (two values, each 1-6), `total`, `isSnakeEyes` and `isBoxcars`

#### Scenario: DiceRoller detects snake eyes (2)

- **GIVEN** a roll of [1, 1]
- **THEN** `total` SHALL be 2, `isSnakeEyes` true and `isBoxcars` false

#### Scenario: DiceRoller detects boxcars (12)

- **GIVEN** a roll of [6, 6]
- **THEN** `total` SHALL be 12, `isBoxcars` true and `isSnakeEyes` false

#### Scenario: DiceRoller normal roll (neither snake eyes nor boxcars)

- **GIVEN** a roll of [3, 4]
- **THEN** `total` SHALL be 7 and both flags false

### Requirement: Default D6 Roller Implementation

`diceTypes.ts` SHALL export `defaultD6Roller`, a `D6Roller` backed by `Math.random()`.

#### Scenario: defaultD6Roller uses Math.random

- **WHEN** it is called repeatedly
- **THEN** results SHALL vary over [1, 6] and approximate a uniform distribution

#### Scenario: defaultD6Roller is exported

- **THEN** `defaultD6Roller` SHALL be a named export usable as a `D6Roller`

### Requirement: rollD6 Function

`rollD6(roller = defaultD6Roller)` SHALL roll one die with the injected roller.

#### Scenario: rollD6 with default roller

- **WHEN** `rollD6()` is called
- **THEN** it SHALL use `defaultD6Roller` and return 1-6

#### Scenario: rollD6 with custom roller

- **GIVEN** a roller that always returns 4
- **THEN** `rollD6(customRoller)` SHALL return 4 after exactly one roller call

#### Scenario: rollD6 deterministic with seeded roller

- **GIVEN** a seeded roller producing [3, 5, 2, 6, 1]
- **THEN** five `rollD6` calls SHALL return [3, 5, 2, 6, 1], and the same seed SHALL repeat the sequence

### Requirement: roll2d6 Function

`roll2d6(roller = defaultD6Roller)` SHALL roll two dice and return the full result. Over many rolls its distribution SHALL match 2d6: 2 ≈ 1/36, 7 ≈ 6/36, 12 ≈ 1/36, with nothing outside [2, 12].

#### Scenario: roll2d6 with default roller

- **WHEN** `roll2d6()` is called
- **THEN** it SHALL use `defaultD6Roller` and return two dice, each 1-6

#### Scenario: roll2d6 with custom roller

- **GIVEN** a roller that always returns 3
- **THEN** the result SHALL be `{dice: [3, 3], total: 6}` with both flags false

#### Scenario: roll2d6 deterministic with seeded roller

- **GIVEN** a seeded roller producing [2, 5, 1, 1, 4, 6]
- **THEN** three calls SHALL return `{dice: [2, 5], total: 7}`, `{dice: [1, 1], total: 2, isSnakeEyes: true}` and `{dice: [4, 6], total: 10}`

#### Scenario: roll2d6 probability distribution

- **GIVEN** 36,000 default rolls
- **THEN** totals SHALL be about 2.8% for 2, 16.7% for 7 and 2.8% for 12, with none outside [2, 12]

### Requirement: Injectable Dependency Injection Pattern

Every dice function SHALL accept an injected roller. The same seeded roller SHALL reproduce every roll and outcome, including attack result, hit location and damage. Different seeds SHALL change at least one roll. The unseeded default SHALL be unpredictable.

#### Scenario: Seeded roller enables deterministic testing

- **GIVEN** two identical scenarios with the same seeded roller
- **THEN** all rolls and outcomes SHALL be identical

#### Scenario: Different seeds produce different results

- **GIVEN** two identical scenarios with different seeds
- **THEN** at least one roll SHALL differ, and outcomes MAY differ

#### Scenario: Roller injection in combat context

- **GIVEN** a combat resolver called with a seeded roller
- **THEN** the attack outcome, hit location and damage SHALL be reproducible

#### Scenario: No seed uses true randomness

- **WHEN** `roll2d6` runs repeatedly with `defaultD6Roller`
- **THEN** results SHALL vary without a predictable sequence

### Requirement: Cross-Module Usage

Combat resolution, fall mechanics and physical attacks SHALL take all their randomness from these functions with the injected roller.

#### Scenario: Combat resolution uses DiceRoller

- **WHEN** combat rolls to-hit via `roll2d6(diceRoller)`
- **THEN** the same seed SHALL give the same hit or miss

#### Scenario: Fall mechanics uses D6Roller

- **WHEN** fall damage rolls `rollD6(diceRoller)`
- **THEN** the value SHALL be 1-6, and the same seed SHALL give the same fall damage

#### Scenario: Physical attack system uses DiceRoller

- **WHEN** punch to-hit rolls `roll2d6(diceRoller)`
- **THEN** the same seed SHALL give the same punch outcome

### Requirement: Type Safety and Exports

`diceTypes.ts` SHALL provide these named exports: types `D6Roller` and `DiceRoller`, and functions `defaultD6Roller`, `rollD6` and `roll2d6`. It SHALL import `IDiceRoll` from `@/types/gameplay`, and `roll2d6` SHALL return an `IDiceRoll`.

#### Scenario: All types are exported

- **THEN** `D6Roller` and `DiceRoller` SHALL be importable and usable in signatures

#### Scenario: All functions are exported

- **THEN** `defaultD6Roller`, `rollD6` and `roll2d6` SHALL be importable and callable

#### Scenario: IDiceRoll interface is imported

- **THEN** `diceTypes.ts` SHALL import `IDiceRoll` from `@/types/gameplay`, and `roll2d6` SHALL return one

### Requirement: Crypto-Backed Server DiceRoller

The dice module SHALL export `createCryptoDiceRoller()` for server-authoritative play. Its rollers SHALL use `crypto.randomBytes` or an equivalent cryptographic source and satisfy the `DiceRoller` contract. They SHALL use rejection sampling or an equivalent so there is no modulo bias: over 100,000 rolls each face SHALL be within 1% of 1/6.

#### Scenario: Crypto roller factory exists

- **THEN** `createCryptoDiceRoller()` SHALL exist and its rollers SHALL use `crypto.randomBytes` or an equivalent

#### Scenario: Crypto roller satisfies DiceRoller contract

- **THEN** each result SHALL have `dice`, `total`, `isSnakeEyes` and `isBoxcars`, with every die in `[1, 6]`

#### Scenario: Crypto roller avoids modulo bias

- **GIVEN** a uniform byte stream
- **THEN** rejection sampling SHALL be used, and over 100,000 rolls each face SHALL be within 1% of 1/6

### Requirement: Recording DiceRoller Wrapper

A `recordingDiceRoller` wrapper SHALL behave exactly like its inner roller. It SHALL also append each roll's raw dice to `collected`, in call order, so the caller can attach the rolls to its event; that SHALL be its only side effect.

#### Scenario: Wrapper captures rolls

- **WHEN** the wrapper is called three times
- **THEN** `collected` SHALL hold three entries of raw dice, in call order

#### Scenario: Wrapper is transparent to callers

- **WHEN** a function receives the wrapper in place of the inner roller
- **THEN** it SHALL behave identically, and only `collected` SHALL grow

### Requirement: Client Must Not Generate Rolls in Networked Matches

In a session with a non-null `hostPlayerId`, client code SHALL NOT call any `DiceRoller` and SHALL display rolls from event payloads. When an event lacks the expected `rolls`, the client SHALL log a console error with the event's `type` and `sequence` and display `"?"`.

#### Scenario: Client renders rolls from event

- **GIVEN** a networked `AttackResolved` with `payload.rolls = [8, 7, 3]`
- **THEN** the client SHALL show attack roll `8`, hit location `7` and crit `3`, without calling `Math.random` or a local roller

#### Scenario: Missing rolls logs and fallbacks safely

- **GIVEN** a networked event missing its `rolls`
- **THEN** the client SHALL log an error with the event's `type` and `sequence` and show `"?"`

### Requirement: Seeded D6Roller Implementation

`SeededD6Roller` SHALL be a first-class production roller, alongside `defaultD6Roller`, the crypto roller and the replay roller. It adapts the engine's `SeededRandom` PRNG to `D6Roller` and SHALL accept either a numeric seed or a `SeededRandom` instance. `asD6Roller()` SHALL return a function adapter that carries the stream state across calls. Every roll SHALL come from the seeded stream and never from `Math.random`.

**Priority**: High

#### Scenario: Same seed reproduces the same roll sequence

- **GIVEN** two `SeededD6Roller`s with the same seed
- **THEN** their N-roll sequences SHALL be identical, and every value SHALL be an integer 1-6

#### Scenario: Adapter satisfies the D6Roller contract

- **WHEN** `asD6Roller()` is passed where a `D6Roller` is expected
- **THEN** the callsite SHALL accept it unchanged, and the adapter SHALL carry the stream state across calls

#### Scenario: Seeded roller never touches Math.random

- **THEN** every value SHALL come from the seeded stream, and `Math.random` SHALL never be called

### Requirement: Determinism Tests Assert Invariants, Not Golden Traces

Determinism tests SHALL assert that two runs with the same seed and inputs in the same build give the same result. They SHALL NOT hardcode the rolls or outcomes a given seed produces, because rules, resolver order or AI changes MAY legally change them. Injecting a scripted stub roller as test input is not a golden trace and SHALL remain allowed.

**Priority**: High

#### Scenario: Same-seed self-consistency is the asserted invariant

- **GIVEN** two same-seed runs in one build
- **THEN** the test SHALL assert they are equal, and SHALL NOT assert any pre-recorded value

#### Scenario: Engine version changes do not break determinism tests

- **GIVEN** an engine change that alters the order or count of dice used
- **THEN** same-seed assertions SHALL pass without regenerating fixtures, and no test SHALL fail only because a seed now maps to a different outcome

#### Scenario: Scripted stub rollers remain valid test inputs

- **GIVEN** a test that injects a scripted stub `D6Roller`
- **THEN** it SHALL count as an injected-input test, and this requirement SHALL NOT forbid it
