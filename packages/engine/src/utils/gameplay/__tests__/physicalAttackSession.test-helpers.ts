import {
  GameEventType,
  GameSide,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  MovementType,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';

const config: IGameConfig = {
  mapRadius: 10,
  turnLimit: 10,
  victoryConditions: ['destruction'],
  optionalRules: [],
};

const units: IGameUnit[] = [
  {
    id: 'attacker',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 4,
  },
  {
    id: 'target',
    name: 'Target',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 4,
  },
];

/**
 * Sets a unit's armor and structure with one zero-damage `DamageApplied`
 * event per location, so the values are part of the event log.
 */
export function seedArmor(
  session: IGameSession,
  unitId: string,
  armor: Record<string, number>,
  structure: Record<string, number>,
): IGameSession {
  let current = session;
  const locs: Record<string, true> = {};
  for (const k of Object.keys(armor)) locs[k] = true;
  for (const k of Object.keys(structure)) locs[k] = true;
  for (const loc of Object.keys(locs)) {
    const event: IGameEvent = {
      id: `seed-${unitId}-${loc}`,
      gameId: current.id,
      sequence: current.events.length,
      timestamp: new Date().toISOString(),
      type: GameEventType.DamageApplied,
      turn: current.currentState.turn,
      phase: current.currentState.phase,
      actorId: unitId,
      payload: {
        unitId,
        location: loc,
        damage: 0,
        armorRemaining: armor[loc] ?? 0,
        structureRemaining: structure[loc] ?? 0,
        locationDestroyed: false,
      },
    };
    current = appendEvent(current, event);
  }
  return current;
}

export function setupPhysicalPhase(): IGameSession {
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // movement
  session = declareMovement(
    session,
    'attacker',
    { q: 0, r: 0 },
    { q: 0, r: 0 },
    Facing.North,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'attacker');
  session = declareMovement(
    session,
    'target',
    { q: 0, r: -1 },
    { q: 0, r: -1 },
    Facing.South,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'target');
  session = advancePhase(session); // weapon
  session = advancePhase(session); // physical
  return session;
}

export const heavyStructure = {
  head: 3,
  center_torso: 16,
  left_torso: 12,
  right_torso: 12,
  left_arm: 8,
  right_arm: 8,
  left_leg: 12,
  right_leg: 12,
};
