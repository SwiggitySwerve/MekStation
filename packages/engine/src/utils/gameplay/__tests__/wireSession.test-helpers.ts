import {
  GameEventType,
  GameSide,
  type Facing,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  MovementType,
  WeaponCategory,
} from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';

/** A ten-turn, destruction-only game on a radius-10 map. */
export function wireConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 10,
    victoryConditions: ['destruction'],
    optionalRules: [],
  };
}

/** An attacker and a target with ten heat sinks and piloting 5 each. */
export function wireRoster(): IGameUnit[] {
  return [
    {
      id: 'attacker',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'hbk-4g',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5, // PSR base TN
      heatSinks: 10,
    },
    {
      id: 'target',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'mad-3r',
      pilotRef: 'pilot-2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
}

export function marauder(): IGameUnit {
  return {
    id: 'marauder',
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 5,
  };
}

export function mediumLaser(weaponId: string) {
  return {
    weaponId,
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    category: WeaponCategory.ENERGY,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  };
}

type Pose = readonly [position: IHexCoordinate, facing: Facing];

/**
 * Starts a game, locks each of the two units standing still at its pose (in
 * roster order) and returns the session in the Weapon Attack phase.
 */
export function stationaryWeaponPhase(
  config: IGameConfig,
  units: readonly IGameUnit[],
  poses: readonly [Pose, Pose],
): IGameSession {
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // movement
  poses.forEach(([position, facing], index) => {
    const unitId = units[index].id;
    session = declareMovement(
      session,
      unitId,
      position,
      position,
      facing,
      MovementType.Stationary,
      0,
      0,
    );
    session = lockMovement(session, unitId);
  });
  return advancePhase(session); // weapon attack
}

/**
 * Appends a `DamageApplied` event for the center torso and refolds the log, so
 * the reducer counts `damage` toward this phase's total.
 */
export function seedDamage(
  session: IGameSession,
  unitId: string,
  damage: number,
  eventId: string,
): IGameSession {
  const event: IGameEvent = {
    id: eventId,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: new Date().toISOString(),
    type: GameEventType.DamageApplied,
    turn: session.currentState.turn,
    phase: session.currentState.phase,
    actorId: unitId,
    payload: {
      unitId,
      location: 'center_torso',
      damage,
      armorRemaining: 10,
      structureRemaining: 10,
      locationDestroyed: false,
    },
  };
  const newEvents = [...session.events, event];
  return {
    ...session,
    events: newEvents,
    currentState: deriveState(session.id, newEvents),
  };
}
