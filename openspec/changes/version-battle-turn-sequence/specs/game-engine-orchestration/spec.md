## ADDED Requirements

### Requirement: Winner chooses the alternating order

In an alternating battle the engine SHALL roll initiative once per turn and wait for the winning side to choose which side acts first. It SHALL alternate eligible units one at a time in stable side order during movement, shooting and each physical window. Any surplus units SHALL finish after the other side runs out of activations.

#### Scenario: Defer after winning initiative

- **WHEN** the winning side elects to go second
- **THEN** the other side gets the first movement and first shooting declaration
- **AND** the next turn starts without a winner or first side

#### Scenario: Pending commitments

- **WHEN** an actor attempts to act out of order or the phase driver attempts to skip a pending unit
- **THEN** the engine refuses the action without consuming dice
- **AND** the active unit may declare or pass

### Requirement: Play the final alternating round

A battle recorded with alternating turns SHALL allow every eligible activation in the last numbered round. The engine SHALL resolve heat and pending end-of-round checks before declaring a time-limit result. Elimination and immediate objective victories can end the battle earlier.

#### Scenario: A single round is playable

- **WHEN** a live or automatically played alternating battle starts with a limit of one round and two eligible opponents
- **THEN** it rolls initiative, records the chosen order and plays the round
- **AND** if the limit decides the outcome, it ends once after the final checks without starting another round

### Requirement: Early and ordinary physical windows

The engine SHALL offer early physical attacks immediately after movement if an eligible actor has an adjacent enemy. A qualifying run permits a charge, a qualifying jump permits Death From Above, and Street Fighter permits an otherwise legal ordinary melee action. The engine SHALL resolve locked early actions once before shooting.

#### Scenario: Early attack or pass

- **WHEN** one eligible attacker declares early and another passes
- **THEN** the early attacker spends its melee for this turn even on a miss
- **AND** the passer may fight an adjacent enemy in the ordinary melee window after shooting if both remain eligible

#### Scenario: Eligibility for each physical window

- **WHEN** the early window opens after movement
- **THEN** only a unit with an adjacent enemy and either a forward run, a jump without mechanical boosters or Street Fighter receives an activation
- **AND** the ordinary window after shooting activates each eligible unit with an adjacent enemy that did not declare early

#### Scenario: Evading unit in each window

- **WHEN** an evading unit is active in shooting, early melee or ordinary melee
- **THEN** it may pass, and no declaration it makes rolls dice or applies an effect
- **AND** it receives an early melee activation only with Street Fighter and never qualifies for a charge or Death From Above

#### Scenario: Second strike no longer adjacent

- **WHEN** an earlier strike in the same window moves the target of a later charge or Death From Above out of reach
- **THEN** the later declaration resolves void with `TargetNotAdjacent` and rolls no dice
- **AND** neither unit moves, falls or takes damage from it

#### Scenario: Displacement after the lock

- **WHEN** a resolved attack pushes a unit next to a previously ineligible actor
- **THEN** the closed window cannot reopen
- **AND** later phases use the resulting positions and condition

### Requirement: A single shooting volley

The engine SHALL wait for every eligible shooter to lock or pass, reserve the resulting shots before applying their damage, then apply the volley as a single phase command. Ordinary melee, heat and end of turn follow shooting.

#### Scenario: Both sides declare lethal shots

- **WHEN** two opposing units have committed legal shots that would destroy each other
- **THEN** both shots resolve and both units may be destroyed
- **AND** no destroyed unit receives a later melee activation

#### Scenario: A skipped pilot recovers during shooting

- **WHEN** a unit that could not declare becomes eligible during weapon damage
- **THEN** the volley completes without requiring another order
- **AND** restoring the same events keeps shooting closed
- **AND** the next phase evaluates the unit's eligibility on the resulting board

#### Scenario: Attempt early resolution or retry

- **WHEN** a caller asks for resolution with a pending actor or retries a completed volley
- **THEN** the engine consumes no additional ammunition or dice and applies no extra damage
