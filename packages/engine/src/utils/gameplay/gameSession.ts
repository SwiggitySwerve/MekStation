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
  lockMovementUnlessMovingOn,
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
  validateGroundObjectDrop,
  validateGroundObjectPickup,
  type IGroundObjectPickupOptions,
} from './groundObjectActions';

export { pivotVehicleTurret } from './gameSessionVehiclePivot';

export { torsoTwist, validateTorsoTwist } from './gameSessionTorsoTwist';

export { resolveHeatPhase } from './gameSessionHeat';

export {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
  type IPhysicalAttackContext,
  type IPhysicalAttackOrderContext,
} from './gameSessionPhysical';

export {
  replayToSequence,
  replayToTurn,
  generateGameLog,
} from './gameSessionReplay';

export type { DiceRoller } from './diceTypes';
