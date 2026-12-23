/** @spec openspec/specs/combat-catalog-rules-parity/spec.md */
import type { ICombatFeatureSourceReference } from './CombatFeatureSourceReference';

import { remappedMekStationDeviationSourceRef as mekstationDeviationSourceRef } from './CombatRemappedSourceReference';

export const BATTLEMECH_LIFECYCLE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation lifecycle event factories create GameCreated, GameStarted, and GameEnded payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/lifecycle.ts',
    'L72-L180',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends GameCreated, GameStarted, and GameEnded events to interactive logs.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L110-L196',
  ),
  mekstationDeviationSourceRef(
    'MekStation SimulationRunner emits runner GameCreated and terminal GameEnded events for automated BattleMech combat.',
    'packages/engine/src/simulation/runner/SimulationRunner.ts',
    'L234-L464',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_TURN_PHASE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation phase and initiative factories create PhaseChanged, InitiativeRolled, and InitiativeOrderSet payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/turnPhase.ts',
    'L10-L22',
  ),
  mekstationDeviationSourceRef(
    'MekStation initiative factories create InitiativeRolled and InitiativeOrderSet payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/initiative.ts',
    'L47-L146',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends PhaseChanged, InitiativeRolled, and InitiativeOrderSet events.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L258-L380',
  ),
  mekstationDeviationSourceRef(
    'MekStation event dispatch routes lifecycle and attack-reveal events to replay handlers while treating TurnEnded as a no-op log entry.',
    'packages/engine/src/utils/gameplay/gameState/eventDispatch.ts',
    'L188-L309',
  ),
  mekstationDeviationSourceRef(
    'MekStation SimulationRunner emits TurnStarted through the runner turn-boundary factory and TurnEnded at the End phase after objective control resolution.',
    'packages/engine/src/simulation/runner/SimulationRunner.ts',
    'L276-L400',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_ATTACK_REVEAL_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation combat event factories create AttacksRevealed with revealed unit ids and the current-turn attack count.',
    'packages/engine/src/utils/gameplay/gameEvents/attackReveal.ts',
    'L1-L28',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends AttackLocked and routes reveal checks through the attack reveal helper.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L667-L679',
  ),
  mekstationDeviationSourceRef(
    'MekStation attack reveal helper emits AttacksRevealed after every active weapon-phase unit has locked attacks.',
    'packages/engine/src/utils/gameplay/gameSessionAttackReveal.ts',
    'L22-L87',
  ),
  mekstationDeviationSourceRef(
    'MekStation reducer applies AttacksRevealed by moving locked weapon-phase units to the replayable Revealed lock state.',
    'packages/engine/src/utils/gameplay/gameState/actionLocking.ts',
    'L158-L206',
  ),
  mekstationDeviationSourceRef(
    'MekStation event dispatch routes AttacksRevealed events into the action-locking replay helper.',
    'packages/engine/src/utils/gameplay/gameState/eventDispatch.ts',
    'L220-L221',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_COMMAND_RESULT_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation command result sync creates player-safe CommandResultPublished events from redacted command results.',
    'packages/play/src/lib/command-screen/networkedCommandResultSync.ts',
    'L26-L60',
  ),
  mekstationDeviationSourceRef(
    'MekStation server match host appends, persists, and broadcasts host GM command results through the live match event stream.',
    'packages/play/src/lib/multiplayer/server/ServerMatchHostCommandResults.ts',
    'L25-L52',
  ),
  mekstationDeviationSourceRef(
    'MekStation network command-result tests prove persistence, broadcast, replay, redaction, and sequence safety.',
    'packages/play/src/lib/multiplayer/server/__tests__/ServerMatchHostCommandResults.test.ts',
    'L119-L199',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_MOVEMENT_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation movement declaration factories create MovementDeclared payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/movementDeclared.ts',
    'L1-L339',
  ),
  mekstationDeviationSourceRef(
    'MekStation movement event factories create MovementLocked, MovementEnhancementActivated, and FacingChanged payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/movement.ts',
    'L1-L141',
  ),
  mekstationDeviationSourceRef(
    'MekStation movement invalidation factory creates MovementInvalid payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/movementInvalid.ts',
    'L1-L119',
  ),
  mekstationDeviationSourceRef(
    'MekStation session core appends MovementDeclared and MovementLocked events.',
    'packages/engine/src/utils/gameplay/gameSessionCore.ts',
    'L395-L424',
  ),
  mekstationDeviationSourceRef(
    'MekStation movement-enhancement session helper appends MovementEnhancementActivated events.',
    'packages/engine/src/utils/gameplay/gameSessionMovementEnhancements.ts',
    'L1-L45',
  ),
  mekstationDeviationSourceRef(
    'MekStation torso-twist session helper appends FacingChanged events for replayable secondary facing.',
    'packages/engine/src/utils/gameplay/gameSessionTorsoTwist.ts',
    'L1-L55',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_MINEFIELD_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation status event factories create MinefieldChanged payloads for represented coordinate minefield state changes.',
    'packages/engine/src/utils/gameplay/gameEvents/status.ts',
    'L1-L116',
  ),
  mekstationDeviationSourceRef(
    'MekStation movement minefield resolver emits represented minefield movement events, including MinefieldChanged state updates and EmpMinefieldEffectApplied payloads for represented EMP minefield entry.',
    'packages/engine/src/simulation/runner/phases/movementMines.ts',
    'L189-L314',
  ),
  mekstationDeviationSourceRef(
    'MekStation minefield reducer replays add, set, remove, clear, reset, detonate, detect, and reveal operations onto IGameState.minefields.',
    'packages/engine/src/utils/gameplay/gameState/terrainReducer.ts',
    'L40-L216',
  ),
  mekstationDeviationSourceRef(
    'MekStation event dispatch routes MinefieldChanged and EmpMinefieldEffectApplied events into replay reducers.',
    'packages/engine/src/utils/gameplay/gameState/eventDispatch.ts',
    'L291-L297',
  ),
  mekstationDeviationSourceRef(
    'MekStation status replay reducer replays EmpMinefieldEffectApplied into EMP interference or shutdown unit state.',
    'packages/engine/src/utils/gameplay/gameState/statusReplay.ts',
    'L43-L63',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_GROUND_OBJECT_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation ground-object event factories create GroundObjectPickedUp and GroundObjectDropped payloads for represented carry-object lifecycle state.',
    'packages/engine/src/utils/gameplay/gameEvents/groundObjects.ts',
    'L54-L156',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive ground-object actions validate pickup/drop legality and append replayable ground-object events.',
    'packages/engine/src/utils/gameplay/groundObjectActions.ts',
    'L193-L274',
  ),
  mekstationDeviationSourceRef(
    'MekStation ground-object reducer replays pickup/drop events into carried object state, arm occupancy, and loading flags.',
    'packages/engine/src/utils/gameplay/gameState/groundObjects.ts',
    'L54-L123',
  ),
  mekstationDeviationSourceRef(
    'MekStation runner ground-object phase helpers emit GroundObjectPickedUp and GroundObjectDropped events before applying reducer state.',
    'packages/engine/src/simulation/runner/phases/groundObjectActions.ts',
    'L39-L124',
  ),
  mekstationDeviationSourceRef(
    'MekStation interactive and runner ground-object tests cover pickup/drop event emission, replay, and invalid no-side-effect paths.',
    'packages/engine/src/simulation/runner/__tests__/groundObjectActions.behavior.test.ts',
    'L83-L194',
  ),
] satisfies readonly ICombatFeatureSourceReference[];
