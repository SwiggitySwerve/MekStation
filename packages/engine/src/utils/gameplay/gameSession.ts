export {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
  endGame,
  appendEvent,
  getEventsForTurn,
  getEventsForPhase,
  getNextPhase,
  advancePhase,
  canAdvancePhase,
  getPhaseActivationOrder,
  getActivePhaseUnitId,
  roll2d6,
  rollInitiative,
  declareMovement,
  lockMovement,
  declareAttack,
  lockAttack,
  lockHeldFire,
  requestSpot,
  type ICreateGameSessionOptions,
} from './gameSessionCore';

export {
  assertGameEventBatchAdmissible,
  GameEventIdCollisionError,
  GameEventSequenceError,
  GameStateRevisionError,
  isOwnedGameSession,
} from './gameSessionEvents';

export {
  buildGameSessionFromLobbyState,
  buildLobbyGameData,
  type ILobbyGameData,
} from './lobbySessionBuilder';

export {
  resolveAttack,
  resolveAllAttacks,
} from './gameSessionAttackResolution';

export {
  attemptStandUp,
  checkAndQueueDamagePSRs,
  resolvePendingPSRs,
} from './gameSessionPSR';

export { goProne } from './gameSessionProne';

export { activateMovementEnhancement } from './gameSessionMovementEnhancements';

export {
  declareGroundObjectDrop,
  declareGroundObjectPickup,
  declareGroundObjectThrow,
  validateGroundObjectDrop,
  validateGroundObjectPickup,
  type GroundObjectActionFailureReason,
  type GroundObjectActionResult,
  type IGroundObjectPickupOptions,
} from './groundObjectActions';

export { pivotVehicleTurret } from './gameSessionVehiclePivot';

export {
  torsoTwist,
  validateTorsoTwist,
  type TorsoTwistLegality,
  type TorsoTwistLegalityReason,
} from './gameSessionTorsoTwist';

export { resolveHeatPhase } from './gameSessionHeat';

export {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
  type IPhysicalAttackContext,
} from './gameSessionPhysical';

export {
  replayToSequence,
  replayToTurn,
  generateGameLog,
} from './gameSessionReplay';

export type { DiceRoller } from './diceTypes';
