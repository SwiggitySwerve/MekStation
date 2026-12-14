# piloting-skill-rolls Specification

## Purpose

Defines Piloting Skill Roll (PSR) triggers, modifiers, queueing, resolution, fall consequences and PSR event payloads for every engine path (runner, interactive session, `GameEngine`, P2P host).

## Requirements

### Requirement: PSR Resolution Mechanic

Failed AirMek landing PSRs SHALL use the current fall-resolution event model with fall height taken from the runtime landing-control payload.

#### Scenario: Failed AirMek landing PSR uses represented fall height

- **GIVEN** an AirMek landing-control payload carries a landing fall height
- **WHEN** the landing PSR fails
- **THEN** the emitted `UnitFell` SHALL carry fall damage for that height under the current fall model and `reasonCode: PSRTrigger.AirMekLanding`

### Requirement: PSR Trigger — 20+ Phase Damage

The system SHALL trigger a PSR, with no modifiers beyond standard, when a unit takes 20 or more total damage in a single phase.

#### Scenario: Accumulating 20+ damage in weapon attack phase

- **WHEN** a unit accumulates 20 or more damage during the weapon attack phase
- **THEN** a "20+ damage" PSR SHALL be queued with no additional modifiers

### Requirement: PSR Trigger — Leg Damage

The system SHALL trigger a PSR when leg damage exposes internal structure.

#### Scenario: Leg armor breached

- **WHEN** a leg's armor reaches 0 and its structure takes damage
- **THEN** a leg-damage PSR SHALL be triggered

### Requirement: PSR Trigger — Hip Actuator Damage

The system SHALL trigger a PSR immediately when a hip actuator is critically hit; afterwards each hex moved SHALL require a PSR.

#### Scenario: Hip actuator critical hit

- **WHEN** a hip actuator is critically hit
- **THEN** a PSR SHALL be triggered immediately and future movement SHALL require a PSR per hex moved

### Requirement: PSR Trigger — Gyro Damage

The system SHALL trigger a PSR immediately when a gyro is critically hit; every later PSR SHALL include +3 per gyro hit.

#### Scenario: Gyro critical hit triggers PSR

- **WHEN** a gyro is critically hit
- **THEN** a PSR SHALL be triggered immediately and all future PSRs SHALL include +3 per gyro hit

### Requirement: PSR Trigger — Leg Actuator Damage

The system SHALL trigger a PSR immediately when an upper leg, lower leg or foot actuator is critically hit.

#### Scenario: Lower leg actuator critical hit

- **WHEN** a lower leg actuator is critically hit
- **THEN** a PSR SHALL be triggered immediately

### Requirement: PSR Trigger — Physical Attack Hit

The system SHALL require a PSR from the target of a successful kick, charge, DFA or push; a successful charge SHALL also require a PSR from the attacker.

#### Scenario: Unit kicked

- **WHEN** a kick hits
- **THEN** the target SHALL make a PSR

#### Scenario: Unit charged

- **WHEN** a charge hits
- **THEN** both target and attacker SHALL make PSRs

#### Scenario: Unit hit by DFA

- **WHEN** a DFA hits
- **THEN** the target SHALL make a PSR

#### Scenario: Unit pushed

- **WHEN** a push succeeds
- **THEN** the target SHALL make a PSR

### Requirement: PSR Trigger — Physical Attack Miss

The attacker SHALL make a PSR when its kick, charge or DFA misses; a missed DFA PSR SHALL carry +4 and a resulting fall SHALL deal normal falling damage.

#### Scenario: Kick miss

- **WHEN** a kick misses
- **THEN** the attacker SHALL make a PSR

#### Scenario: DFA miss

- **WHEN** a DFA misses
- **THEN** the attacker SHALL make a PSR at +4 and SHALL take normal falling damage if it falls

#### Scenario: Charge miss

- **WHEN** a charge misses
- **THEN** the attacker SHALL make a PSR

### Requirement: PSR Trigger — Terrain

The system SHALL trigger a PSR for entering rubble, running through rough terrain, moving on ice (to avoid breaking through), and entering or exiting water of depth 1+.

#### Scenario: Entering rubble terrain

- **WHEN** a unit enters rubble
- **THEN** a PSR SHALL be triggered

#### Scenario: Running through rough terrain

- **WHEN** a unit runs through rough terrain
- **THEN** a PSR SHALL be triggered

#### Scenario: Moving on ice

- **WHEN** a unit moves on ice
- **THEN** a PSR SHALL be triggered to avoid breaking through

#### Scenario: Entering or exiting water

- **WHEN** a unit enters or exits depth 1+ water
- **THEN** a PSR SHALL be triggered

### Requirement: PSR Trigger — Skidding

The system SHALL trigger a skid PSR when a unit changes facing on pavement or ice at running speed.

#### Scenario: Skidding on pavement or ice

- **WHEN** a running unit changes facing on pavement or ice
- **THEN** a skid PSR SHALL be triggered

### Requirement: PSR Trigger — Movement with Damage

A unit running with a damaged hip SHALL make a PSR per hex moved; a unit running with gyro damage SHALL make a PSR carrying +3 per gyro hit.

#### Scenario: Running with damaged hip

- **WHEN** a unit with a damaged hip runs
- **THEN** a PSR SHALL be required per hex moved

#### Scenario: Running with damaged gyro

- **WHEN** a unit with gyro damage runs
- **THEN** a PSR SHALL be required with +3 per gyro hit

### Requirement: PSR Trigger — Collapse and Failure

The system SHALL trigger a PSR when a building collapses under a unit, and when MASC or a supercharger fails.

#### Scenario: Building collapse under unit

- **WHEN** a building collapses under a unit
- **THEN** a PSR SHALL be triggered

#### Scenario: MASC failure

- **WHEN** MASC fails
- **THEN** a PSR SHALL be triggered

#### Scenario: Supercharger failure

- **WHEN** a supercharger fails
- **THEN** a PSR SHALL be triggered

### Requirement: PSR Trigger — Shutdown and Startup

The system SHALL trigger a PSR with target number 3 when a unit shuts down, voluntarily or from heat; failure SHALL make the unit fall.

#### Scenario: Shutdown triggers PSR

- **WHEN** a unit shuts down
- **THEN** a PSR with target number 3 SHALL be triggered and failure SHALL cause a fall

### Requirement: PSR Trigger — Standing Up

The system SHALL trigger or project the stand-up PSR. An impossible stand-up target SHALL resolve as an automatic failure: roll recorded as 0 without invoking the dice roller, reason `Cannot stand with a destroyed gyro`, unit stays prone. A represented heavy-duty gyro SHALL add its hit-count modifier to a finite target: without Playtest3 two hits are finite and three are destroyed; with `playtest_3` one, two and three hits add +1, +2 and +3 and four hits are destroyed.

#### Scenario: Playtest3 heavy-duty gyro stand-up uses hit-count modifier

- **GIVEN** `playtest_3` is enabled and a prone Mek has a heavy-duty gyro
- **WHEN** a stand-up is projected or committed
- **THEN** one, two and three hits SHALL add +1, +2 and +3, and three hits SHALL still give a finite target

#### Scenario: Playtest3 heavy-duty gyro destroyed threshold remains automatic failure

- **GIVEN** `playtest_3` is enabled and a prone Mek's heavy-duty gyro has four hits
- **WHEN** a stand-up is committed
- **THEN** it SHALL be an automatic failure (roll 0, no dice, reason `Cannot stand with a destroyed gyro`) and the unit SHALL remain prone

#### Scenario: Heavy-duty gyro two-hit stand-up uses represented modifier

- **GIVEN** a prone Mek's heavy-duty gyro has two hits
- **WHEN** a stand-up is projected or committed
- **THEN** the target SHALL be finite and include the heavy-duty gyro modifier, and a successful roll SHALL stand the unit

#### Scenario: Heavy-duty gyro destroyed threshold remains automatic failure

- **GIVEN** a prone Mek's heavy-duty gyro has three hits
- **WHEN** a stand-up is committed
- **THEN** it SHALL be an automatic failure (roll 0, no dice, reason `Cannot stand with a destroyed gyro`) and the unit SHALL remain prone

### Requirement: PSR Modifier — Gyro Damage

AirMek landing PSRs SHALL use the landing-control modifier computed from MegaMek `LandAirMek.checkAirMekLanding()` semantics instead of the generic gyro PSR modifier. Pilot wound modifiers SHALL still apply through the normal resolver.

#### Scenario: AirMek landing PSR avoids generic gyro double-counting

- **GIVEN** an AirMek landing PSR with a landing-control modifier and represented gyro damage
- **WHEN** the PSR resolves
- **THEN** the target SHALL include the landing-control modifier and SHALL NOT include the generic gyro modifier

### Requirement: PSR Modifier — Pilot Wounds

Each pilot wound SHALL add +1 to every PSR target number.

#### Scenario: Wounded pilot PSR modifier

- **WHEN** a pilot with 2 wounds makes a PSR
- **THEN** the target SHALL include +2

### Requirement: PSR Modifier — Leg Actuator Damage

AirMek landing PSRs SHALL use the `LandAirMek.checkAirMekLanding()` landing-control modifier instead of generic leg-actuator PSR modifiers.

#### Scenario: AirMek landing PSR avoids generic actuator double-counting

- **GIVEN** an AirMek landing PSR with a landing-control modifier and represented leg-actuator damage
- **WHEN** the PSR resolves
- **THEN** the target SHALL include the landing-control modifier and SHALL NOT include generic actuator modifiers

### Requirement: PSR Modifier — Terrain

Terrain conditions SHALL add their terrain PSR modifier.

#### Scenario: Rough terrain PSR modifier

- **WHEN** a PSR is triggered by running through rough terrain
- **THEN** the terrain PSR modifier SHALL apply

### Requirement: PSR Queue — First Failure Clears Remaining

Queued PSRs SHALL resolve in order; the first failure SHALL cause a fall and clear the rest without rolling.

#### Scenario: Multiple PSRs with first failure

- **GIVEN** 3 queued PSRs (20+ damage, leg damage, gyro hit)
- **WHEN** the first fails
- **THEN** the unit SHALL fall and the other 2 SHALL be cleared without rolling

#### Scenario: All PSRs succeed

- **WHEN** both of 2 queued PSRs succeed
- **THEN** the unit SHALL remain standing

### Requirement: Injectable Randomness for PSRs

All PSR resolution SHALL use an injectable DiceRoller.

#### Scenario: Deterministic PSR resolution

- **WHEN** PSRs resolve with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical outcomes

### Requirement: Pilot Consciousness Check

The consciousness check SHALL fire when accumulated pilot damage reaches the threshold (inclusive `>=`, TechManual p.87).

#### Scenario: Pilot at threshold triggers consciousness roll

- **GIVEN** pilot damage equal to the threshold
- **THEN** the check SHALL fire (2d6 vs consciousness TN)

#### Scenario: Pilot below threshold does not trigger roll

- **GIVEN** pilot damage 1 below the threshold
- **THEN** the check SHALL NOT fire

#### Scenario: Pilot above threshold triggers roll

- **GIVEN** pilot damage 1 above the threshold
- **THEN** the check SHALL fire

### Requirement: PSR Queue on Unit State

Each unit SHALL keep a `psrQueue`. A trigger SHALL enqueue an `IPsrQueuedEntry` when it fires, and resolution SHALL drain entries per their `resolveAt` policy.

#### Scenario: Damage triggers enqueue

- **GIVEN** a unit taking 22 damage in the weapon phase
- **WHEN** the 20-point boundary is crossed
- **THEN** `psrQueue` SHALL contain `triggerId: TwentyPlusPhaseDamage`

#### Scenario: Multiple triggers queue independently

- **GIVEN** a gyro crit and heavy damage in the same phase
- **THEN** both entries SHALL be queued, the gyro entry resolving immediately and the damage entry at end of phase

### Requirement: PSR Resolution Fires 2d6 vs Pilot + Modifiers

Each queued PSR SHALL roll seeded 2d6 against `pilotingSkill + sum(modifiers)`; success is roll ≥ TN. A failure SHALL invoke `applyFall` and clear the unit's remaining PSRs for the phase.

#### Scenario: Successful roll

- **GIVEN** skill 4, one gyro hit (+3), a 20+ damage trigger (+0), roll 8
- **THEN** TN SHALL be 7 and `PsrResolved { success: true, tn: 7, roll: 8 }` SHALL be emitted

#### Scenario: Failed roll triggers fall

- **GIVEN** skill 5, TN 7, roll 6
- **THEN** the PSR SHALL fail, `applyFall` SHALL run and the unit's remaining PSRs this phase SHALL be cleared

### Requirement: PSR Trigger Catalog

The system SHALL implement at least these triggers: `TwentyPlusPhaseDamage`, `LegStructureDamage`, `HipActuatorCrit`, `GyroCrit`, `LegActuatorCrit`, `EngineHit`, `JumpIntoWater`, `Skid`, `MASCFailure`, `SuperchargerFailure`, `AttemptStand`, `PhysicalAttackTarget`, `MissedDFA`, `MissedCharge`, `HeatShutdown`.

`HeadStructureDamage` SHALL NOT be a PSR: head hits are a pilot wound plus consciousness check via `applyPilotDamage` (cluster damage when head front and rear armor are breached) and the consciousness-roll path.

#### Scenario: Hip actuator crit fires PSR

- **WHEN** a hip actuator crit is applied
- **THEN** a `HipActuatorCrit` PSR SHALL be queued with `resolveAt: Immediate`

#### Scenario: MASC failure queues PSR

- **WHEN** a failed MASC activation roll is processed
- **THEN** a `MASCFailure` PSR SHALL be queued

#### Scenario: Physical attack hit queues PSR

- **WHEN** a kick, charge, DFA or push hits
- **THEN** a `PhysicalAttackTarget` PSR SHALL be queued for the target

### Requirement: Gyro Modifier Stacking

Each gyro hit SHALL add +3 to every later PSR until the gyro is destroyed.

#### Scenario: Two gyro hits stack to +6

- **GIVEN** 2 gyro hits
- **THEN** every PSR TN SHALL include +6

### Requirement: Pilot Wound Modifier

Each pilot-damage point SHALL add +1 to every later PSR.

#### Scenario: Wounded pilot suffers PSR penalty

- **GIVEN** 2 wounds
- **THEN** every PSR TN SHALL include +2

### Requirement: Pending PSR Queue Cleared At Turn Boundary (Regression Protection)

`pendingPSRs` SHALL be cleared for every unit on `TurnStarted` (`applyTurnStarted` in `src/utils/gameplay/gameState/phaseManagement.ts`, dispatched from `eventDispatch.ts`; TW p.52), along with per-turn flags such as `weaponsFiredThisTurn`. Phase changes within a turn SHALL NOT clear it; PSRs accumulate and resolve in the End phase.

#### Scenario: applyTurnStarted clears pending PSRs at turn-N+1 start

- **WHEN** `applyTurnStarted` runs for turn N+1 while units hold pending PSRs
- **THEN** every unit SHALL have `pendingPSRs: []` and `weaponsFiredThisTurn` reset

#### Scenario: applyPhaseChanged within a turn does NOT clear pending PSRs

- **WHEN** a PSR queued in Weapon Attack passes into Physical Attack via `applyPhaseChanged`
- **THEN** the PSR SHALL remain pending for the End phase

### Requirement: PSR Trigger Events Emitted Before Resolution

A PSR condition SHALL emit `PSRTriggered { unitId, reason, baseTargetNumber, modifiers[] }` in the phase it occurs and before the matching `PSRResolved`. `reason` MUST be one of `'damage_threshold' | 'actuator_hit' | 'gyro_hit' | 'leg_destroyed' | 'fall_recovery'`.

#### Scenario: 20+ damage in one turn triggers PSR

- **GIVEN** an Atlas takes 22 damage from one attack
- **THEN** `PSRTriggered { reason: 'damage_threshold', baseTargetNumber: <pilot-skill> }` MUST emit, followed by `PSRResolved { unitId, rolled, hit }`

#### Scenario: Multiple PSR triggers in same turn produce multiple events

- **GIVEN** 30 damage, an actuator loss and a destroyed gyro in one turn
- **THEN** three `PSRTriggered` events MUST emit and one `PSRResolved` MUST follow, its `modifiers[]` aggregating all triggers (worst single PSR per Total Warfare)

### Requirement: PSR Resolution Uses Injected Roller

`resolveAllPSRs()` and every per-PSR helper SHALL use the injected `D6Roller` (determinism contract in `simulation-system`), never unseeded `roll2d6()`.

#### Scenario: Two seeded runs produce identical PSR outcomes

- **GIVEN** two `SeededD6Roller` instances with seed `42` and identical state with a pending damage PSR
- **THEN** both runs MUST emit byte-identical `PSRResolved` events

### Requirement: Fall Sequence Emits Full Event Chain

A failed PSR fall SHALL emit `UnitFell { unitId, fromHex, toFacing }` followed by cascading events: `PilotHit` when the pilot takes fall damage and `PSRTriggered { reason: 'fall_recovery' }` at the start of the unit's next turn.

#### Scenario: Pilot takes damage from fall

- **GIVEN** a fall in which the pilot takes 1 wound
- **THEN** `UnitFell`, then `PilotHit { unitId, wounds: 1, source: 'fall' }` MUST emit, and `PSRTriggered { reason: 'fall_recovery' }` MUST emit at the unit's next turn start

### Requirement: Pending PSR State Carries Through Phase Transitions

`IUnitGameState.pendingPSRs[]` MUST persist across all phases of a turn; the post-combat PSR phase resolves the batch, and the queue MUST clear at the next turn start.

#### Scenario: PSRs queued in both attack phases resolve in one batch

- **GIVEN** 12 damage in the weapon phase and 10 in the physical phase (22 cumulative)
- **THEN** one `PSRTriggered { reason: 'damage_threshold' }` MUST emit and its damage modifier MUST reflect 22

#### Scenario: Pending PSRs clear at turn boundary

- **GIVEN** a pending PSR that resolved without a fall
- **WHEN** the next turn starts
- **THEN** `pendingPSRs[]` MUST be empty

### Requirement: PSRTriggered Carries Base Piloting Skill

Every `psr_triggered` event SHALL include optional `basePilotingSkill` (unmodified skill), letting consumers render `basePilotingSkill + additionalModifier + cumulative-mods = targetNumber` without joining the pilot record.

#### Scenario: PSR-triggered event carries base piloting skill from the unit

- **GIVEN** `pilot.piloting: 4` and a `'gyro-hit'` PSR with `additionalModifier: 2`
- **THEN** the payload SHALL have `basePilotingSkill: 4` and `additionalModifier: 2`

#### Scenario: Legacy event streams without basePilotingSkill replay

- **GIVEN** an older NDJSON log without `basePilotingSkill`
- **THEN** processing SHALL succeed and consumers MAY render `'-'` or look up the unit record

### Requirement: UnitFell Carries Location and Reason

Every `unit_fell` event SHALL include optional `location` (from the PSR resolution context: e.g. `'left_leg'` for leg damage, `'center_torso'` for damage or gyro PSRs, or the hex string for terrain) and an optional free-string `reason`.

#### Scenario: Damage-induced fall carries the structure location

- **GIVEN** a failed 20+ damage PSR
- **THEN** `unit_fell` SHALL carry a `location` such as `'center_torso'` and a `reason` such as `'took-20-damage'`

#### Scenario: Gyro-hit-induced fall carries the gyro location

- **GIVEN** a failed gyro-hit PSR
- **THEN** `unit_fell` SHALL carry the gyro location (typically `'center_torso'`) and a gyro `reason` such as `'gyro-hit'`

### Requirement: Movement-Step PSR Trigger-Source Stamping

A runner PSR fired while resolving a movement step (skid, leaping leg damage, rough-terrain jump landing, `'standUp'` AttemptStand, `'shakeOffSwarm'` dislodge, etc.) SHALL set `IPSRTriggeredPayload.triggerSource` to `'movement-step:<index>'`, the 0-based index in `movement_declared.payload.steps`. Interactive terrain PSRs SHALL use the same form indexed into `decomposeMovementSteps` of the declared origin, destination, facings, movement type, MP used, path, grid and movement capability; interactive `movement_declared` payloads carry no steps and SHALL NOT be changed. PSRs outside movement (damage, heat, recovery) SHALL keep free-string sources such as `'damage-20-threshold'`, `'heat-26'`, `'gyro-destroyed'`, `'cockpit-recovery'`.

#### Scenario: Skid PSR fired during a forward step references that step

- **GIVEN** a running unit skids entering ice at step 2
- **THEN** `triggerSource` SHALL be `'movement-step:2'` and `steps[2]` SHALL be a `'forward'` step into ice

#### Scenario: AttemptStand PSR from a stand-up step references the stand-up step's index

- **GIVEN** a prone unit whose first step is `'standUp'`
- **THEN** its AttemptStand PSR SHALL have `triggerSource: 'movement-step:0'`

#### Scenario: Damage-induced PSR retains its original trigger-source string

- **GIVEN** a damage-threshold PSR
- **THEN** `triggerSource` SHALL NOT start with `'movement-step:'` and SHALL keep its value (e.g. `'damage-20-threshold'`)

#### Scenario: Interactive terrain PSR references the canonical decomposition step

- **GIVEN** an interactive walk whose second decomposed step enters rubble
- **THEN** the PSR SHALL have `triggerSource: 'movement-step:1'` and `movement_declared` SHALL be unchanged

### Requirement: PSR Reason Code Discriminated Field

`IPSRTriggeredPayload`, `IPSRResolvedPayload` and `IUnitFellPayload` SHALL carry optional `reasonCode?: PSRTrigger` from the 35-value enum in `src/types/gameplay/PSRTriggerCodes.ts` (re-exported by `src/utils/gameplay/pilotingSkillRolls/types.ts`; taxonomy from MegaMek `Server.processPilotingRolls` and `MovePathHandler.checkSkid`). The free-string `reason` SHALL stay unchanged for display (`EventLogDisplay`, `format-event-log.py`); filters and aggregators (`EventLogQuery`, `MetricsCollector`, scenario tests) read `reasonCode`. Every factory in `combatFactories.ts`, `damageFactories.ts`, `environmentFactories.ts`, `systemFactories.ts` and every adapter in `phaseChecks.ts` SHALL populate `reasonCode` on the `IPendingPSR`, and the event SHALL carry it alongside `reason`.

Codes by category:

- **damage**: `20+_damage` (20+ phase damage), `leg_damage` (leg structure exposed), `hip_actuator_destroyed`, `gyro_hit`, `engine_hit` (cumulative engine crit), `upper_leg_actuator_hit`, `lower_leg_actuator_hit`, `foot_actuator_hit`.
- **movement**: `kicked`, `charged`, `dfa_target`, `pushed`, `domino_effect` (forced along an occupied-hex displacement chain), `kick_miss`, `charge_miss`, `dfa_miss`, `entering_rubble`, `running_rough_terrain`, `moving_on_ice`, `entering_water`, `exiting_water`, `skidding`, `swamp_bog_down`, `airmek_landing`, `running_damaged_hip`, `running_damaged_gyro`, `controlled_sideslip` and `flanking_and_turning` (see [eligible vehicle movement](../combat-resolution/spec.md#requirement-source-backed-maneuvering-ace-skidding-psr-and-lateral-movement)), `out_of_control`, `building_collapse`, `masc_failure`, `supercharger_failure`.
- **heat**: `heat_shutdown`.
- **recovery**: `swamp_unstuck` (stuck unit breaking free at movement start), `standing_up`.

#### Scenario: Factory populates reasonCode alongside reason

- **WHEN** `createKickedPSR(unit, attackerId)` returns
- **THEN** the payload SHALL have `reason: 'Kicked'` and `reasonCode: PSRTrigger.Kicked` (`'kicked'`)

#### Scenario: Damage-induced PSR populates damage code

- **WHEN** `createPhaseDamage20PlusPSR(unit)` returns
- **THEN** the payload SHALL have `reasonCode: PSRTrigger.PhaseDamage20Plus`

#### Scenario: Movement-induced terrain PSR populates terrain code

- **WHEN** `createIcePSR(unit)` returns
- **THEN** the payload SHALL have `reasonCode: PSRTrigger.MovingOnIce`

#### Scenario: Legacy event stream without reasonCode replays cleanly

- **GIVEN** an older NDJSON stream without `reasonCode`
- **THEN** processing SHALL succeed and consumers MAY render `reason` directly

### Requirement: PSR Reason Category Bucket Helper

`src/utils/gameplay/pilotingSkillRolls/types.ts` SHALL export `type PSRReasonCategory = 'movement' | 'damage' | 'heat' | 'recovery'` and `getPSRReasonCategory(code: PSRTrigger): PSRReasonCategory`, mapping every code deterministically to its category above.

#### Scenario: Recovery-PSR (StandingUp) lands in recovery bucket

- **WHEN** `createStandUpAttempt(unit)` returns
- **THEN** `reasonCode` SHALL be `PSRTrigger.StandingUp` and its category `'recovery'`

#### Scenario: Heat-shutdown PSR lands in heat bucket

- **GIVEN** heat ≥14 triggers `createReactorShutdownPSR(unit)`
- **THEN** `reasonCode` SHALL be `PSRTrigger.Shutdown` and its category `'heat'`

#### Scenario: getPSRReasonCategory is deterministic over all 35 codes

- **WHEN** every `PSRTrigger` value is categorised
- **THEN** each SHALL map to exactly one category matching the list above

### Requirement: AirMek Landing PSR Trigger

AirMek landing PSRs from runtime landing-control commands SHALL resolve immediately in the movement phase, not in the End-phase resolver.

#### Scenario: AirMek landing PSR resolves in movement phase

- **GIVEN** an AirMek landing PSR from a landing-control command
- **THEN** `PSRResolved` SHALL be appended in the same movement-phase command sequence, and replaying it SHALL clear the pending PSR

### Requirement: Single Movement Terrain PSR Producer

Movement terrain PSRs SHALL come only from `planMovementTerrainEffects` (`src/utils/gameplay/movement/terrainPsrTriggers.ts`), which returns in step order each PSR and each jump-entry bog-down that sticks a unit without a roll. The runner and every interactive path SHALL apply these effects exactly once per committed movement and SHALL NOT re-derive terrain triggers.

#### Scenario: Runner and interactive paths agree

- **WHEN** the runner and an interactive session commit the same movement
- **THEN** both SHALL queue PSRs with the same reason codes, modifiers, terrain levels and trigger sources

#### Scenario: Effects apply once per committed movement

- **WHEN** a movement through one rubble hex commits
- **THEN** exactly one `entering_rubble` PSR SHALL be queued and replay SHALL NOT queue another

### Requirement: Terrain PSR Fall Eligibility

Water entry, rubble, skid and ice PSRs SHALL be produced only for units that can fall per MegaMek 48fcb2f64 `Mek.canFall` (`Mek.java` L2154-L2156): BattleMech-like and not prone. Water entry SHALL also be skipped for hover, naval, hydrofoil, submarine, UMU, VTOL, WiGE and swim modes (`Entity.checkWaterMove`, L9615-L9641). Vehicle terrain outcomes are out of scope.

#### Scenario: A tracked vehicle entering water queues nothing

- **WHEN** a tracked vehicle enters depth-1 water
- **THEN** no `entering_water` PSR SHALL be queued

#### Scenario: A BattleMech entering water still rolls

- **WHEN** a standing BattleMech walks into depth-1 water
- **THEN** one `entering_water` PSR with modifier -1 SHALL be queued

### Requirement: Interactive Movement Terrain PSRs

Every interactive movement commit (session, its AI turn, `GameEngine` movement including `runToCompletion`, P2P host translation) SHALL apply the shared terrain effects after `MovementDeclared` and before `MovementLocked`; queued PSRs resolve in the End-phase drain. A failed ground-movement bog-down SHALL emit `UnitStuck` with `canUnstickByJumping: true`, as the runner does.

#### Scenario: A session walk into water queues a PSR resolved at End

- **WHEN** a session commits a BattleMech walk into depth-1 water
- **THEN** `PSRTriggered` with `reasonCode: entering_water` SHALL sit between `MovementDeclared` and `MovementLocked`, and the End phase SHALL emit its `PSRResolved`

#### Scenario: A failed interactive bog-down grants jump eligibility

- **WHEN** an interactive ground-movement bog-down PSR fails
- **THEN** `UnitStuck` SHALL carry `canUnstickByJumping: true`

#### Scenario: Movement on clear terrain appends nothing new

- **WHEN** an interactive movement crosses only clear terrain
- **THEN** no new events SHALL be appended

### Requirement: Movement-Start Stuck Recovery In Every Path

On entering Movement, the interactive session, `GameEngine.runToCompletion` and the runner SHALL roll the shared recovery PSR for every stuck unit that can act, before any unit moves (MegaMek 48fcb2f64 `TWGameManager.doTryUnstuck`, L31368-L31419). A pass frees the unit and clears jump eligibility; a failure leaves it stuck with no fall and no pilot damage. With no stuck unit, no event is emitted and no die drawn.

#### Scenario: Recovery precedes movement in a session

- **GIVEN** a stuck BattleMech in depth-1 swamp at turn start
- **WHEN** the session moves from Initiative to Movement
- **THEN** a `swamp_unstuck` `PSRTriggered`/`PSRResolved` pair SHALL precede every `MovementDeclared` of that turn

#### Scenario: No stuck unit draws no dice

- **WHEN** no unit is stuck as Movement begins
- **THEN** no recovery event SHALL be emitted and the dice stream SHALL be unchanged

### Requirement: Auto-Resolve Drains Pending PSRs

`GameEngine.runToCompletion` SHALL resolve every pending PSR with seeded dice at each End phase, as the session does, before the next turn clears the queue.

#### Scenario: A queued PSR resolves in auto-resolve

- **WHEN** a unit has a pending PSR at an auto-resolved End phase
- **THEN** its `PSRResolved` SHALL be emitted before the next `TurnStarted`

### Requirement: Idempotent Phase Damage PSR Queueing

The interactive phase-close pass SHALL NOT duplicate a damage PSR already pending for the unit in the same turn and phase. Inline and phase-close producers SHALL both use `PSRTrigger.PhaseDamage20Plus`. Existing trigger-event envelopes SHALL identify the phase of pending entries without new persisted fields. Separate qualifying weapon and physical phases SHALL each keep a PSR. The inline producer and the runner's threshold deduplication SHALL remain unchanged.

#### Scenario: Weapon damage crosses the threshold

- **GIVEN** weapon damage raises a unit's phase total from 15 to 20
- **THEN** exactly one damage-threshold PSR SHALL be queued and rolled once

#### Scenario: Auto-resolve preserves inline threshold emission

- **GIVEN** `runToCompletion` resolves a hit crossing 20 phase damage without a phase-close scan
- **THEN** the inline producer SHALL emit exactly one trigger and auto-resolve orchestration SHALL be unchanged

#### Scenario: Repeated phase checks are idempotent

- **GIVEN** a damage PSR already pending for this phase
- **WHEN** the phase-close producer runs again
- **THEN** no additional trigger SHALL be emitted

#### Scenario: Independent phases and controls

- **GIVEN** 20+ damage in each attack phase
- **THEN** each phase SHALL queue its own PSR, and units under 20 damage and unrelated PSRs SHALL be unchanged

### Requirement: Falls Clear Hull-Down Posture

The reducer and runner SHALL set prone true and hull-down false on any fall, including a runner DFA miss; facing, damage, pilot consequences and pending-PSR handling keep their behavior. Per-turn movement resets SHALL preserve persistent posture and stuck state.

#### Scenario: A hull-down unit falls

- **GIVEN** a hull-down unit
- **WHEN** a `UnitFell` event, runner PSR fall or runner DFA miss applies
- **THEN** it SHALL be prone and not hull-down, and other units SHALL be unchanged

### Requirement: Swamp Unstuck Replay Shape

The combat physical replay schema pack SHALL accept `swamp_unstuck` as `reasonCode` on `PSRTriggered`, `PSRResolved`, `UnitFell` and `UnitStuck`, and an optional boolean `canUnstickByJumping` on `UnitStuck`, as in-place widenings of baseline v1 with no upcast: earlier payloads parse unchanged. The four widened variants SHALL register schema id `combat.<type>.v1.swamp-unstuck-1`, so pre-widening checkpoints are incompatible for histories holding any of them, while histories with only other physical variants keep their fingerprint. Writers SHALL include `canUnstickByJumping` only when true.

#### Scenario: Legacy stuck payload replays unchanged

- **GIVEN** a stored `UnitStuck` without `canUnstickByJumping`
- **THEN** it SHALL parse byte-identically at baseline v1 and gain no such key

#### Scenario: Ill-typed eligibility fails closed

- **GIVEN** a stored `UnitStuck` whose `canUnstickByJumping` is not boolean
- **THEN** replay SHALL reject it as invalid

#### Scenario: Checkpoint fingerprinted before the widening

- **GIVEN** a checkpoint fingerprinted from pre-widening `combat.<type>.v1` ids whose history holds one of the four widened events
- **THEN** compatibility SHALL report a `schemaPipelineFingerprint` mismatch and recovery SHALL rebuild from an earlier compatible base or full replay
