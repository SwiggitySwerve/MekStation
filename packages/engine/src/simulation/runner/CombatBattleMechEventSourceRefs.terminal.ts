/** @spec openspec/specs/combat-catalog-rules-parity/spec.md */
import type { ICombatFeatureSourceReference } from './CombatFeatureSourceReference';

import { remappedMekStationDeviationSourceRef as mekstationDeviationSourceRef } from './CombatRemappedSourceReference';

export const BATTLEMECH_RETREAT_EJECTION_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation physical/status event factories create RetreatTriggered, UnitRetreated, and UnitEjected payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/statusPhysical.ts',
    'L267-L364',
  ),
  mekstationDeviationSourceRef(
    'MekStation GameEngine.runMovementPhase appends RetreatTriggered through emitRetreatTriggers before movement and UnitRetreated once a withdrawing unit reaches its retreat edge.',
    'packages/engine/src/engine/GameEngine.phases.ts',
    'L36-L125',
  ),
  mekstationDeviationSourceRef(
    'MekStation AI turn handling appends RetreatTriggered and UnitRetreated events for bot withdrawal behavior.',
    'packages/engine/src/engine/InteractiveSession.ai.ts',
    'L314-L375',
  ),
  mekstationDeviationSourceRef(
    'MekStation ejection reducer removes ejected units from active targeting and action participation while preserving damage state.',
    'packages/engine/src/utils/gameplay/gameState/unitExitState.ts',
    'L60-L75',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_NEURAL_INTERFACE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation physical/status event factories create NeuralInterfaceStateChanged payloads for represented active-DNI jack-in and jack-out state.',
    'packages/engine/src/utils/gameplay/gameEvents/statusPhysical.ts',
    'L367-L409',
  ),
  mekstationDeviationSourceRef(
    'MekStation unit-exit replay reducer replays NeuralInterfaceStateChanged by updating only the target unit neuralInterfaceActive flag.',
    'packages/engine/src/utils/gameplay/gameState/unitExitState.ts',
    'L77-L89',
  ),
  mekstationDeviationSourceRef(
    'MekStation event dispatch routes NeuralInterfaceStateChanged events into the neural-interface replay helper.',
    'packages/engine/src/utils/gameplay/gameState/eventDispatch.ts',
    'L272-L275',
  ),
  mekstationDeviationSourceRef(
    'MekStation unit-state extension coverage proves VDNI, Buffered VDNI, Prototype DNI, and unknown-unit NeuralInterfaceStateChanged replay behavior.',
    'packages/engine/src/utils/gameplay/__tests__/unitStateExtension.test.ts',
    'L892-L956',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_OBJECTIVE_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation objective event factories create ObjectiveCaptured, ObjectiveLost, and ObjectiveProgress payloads.',
    'packages/engine/src/utils/gameplay/objectives/objectiveEvents.ts',
    'L25-L185',
  ),
  mekstationDeviationSourceRef(
    'MekStation objective control pass emits ObjectiveCaptured, ObjectiveLost, and ObjectiveProgress events deterministically.',
    'packages/engine/src/utils/gameplay/objectives/objectiveEvents.ts',
    'L199-L275',
  ),
  mekstationDeviationSourceRef(
    'MekStation SimulationRunner runs the objective control event pass at the End phase before terminal checks.',
    'packages/engine/src/simulation/runner/SimulationRunner.ts',
    'L376-L407',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_MORALE_WITHDRAWAL_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation morale event factories create MoraleShifted, WithdrawalDeclared, and ForcedWithdrawalTriggered payloads.',
    'packages/engine/src/utils/gameplay/gameEvents/morale.ts',
    'L68-L192',
  ),
  mekstationDeviationSourceRef(
    'MekStation withdrawal integration tests assert player WithdrawalDeclared and UnitRetreated event behavior.',
    'packages/engine/src/engine/__tests__/InteractiveSession.withdrawal.test.ts',
    'L130-L164',
  ),
  mekstationDeviationSourceRef(
    'MekStation withdrawal processing tests assert ForcedWithdrawalTriggered event behavior.',
    'packages/engine/src/utils/gameplay/morale/__tests__/withdrawalProcessing.test.ts',
    'L254-L290',
  ),
] satisfies readonly ICombatFeatureSourceReference[];

export const BATTLEMECH_UNIT_CONTROL_EVENT_SOURCE_REFS = [
  mekstationDeviationSourceRef(
    'MekStation unit-control factory creates UnitControlChanged payloads for co-op missions.',
    'packages/engine/src/utils/gameplay/gameEvents/unitControl.ts',
    'L18-L34',
  ),
  mekstationDeviationSourceRef(
    'MekStation unit-control reducer records the commanding player on the unit.',
    'packages/engine/src/utils/gameplay/gameState/unitControlState.ts',
    'L10-L20',
  ),
] satisfies readonly ICombatFeatureSourceReference[];
