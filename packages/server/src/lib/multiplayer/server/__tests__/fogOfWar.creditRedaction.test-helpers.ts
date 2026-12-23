/**
 * Viewers, state, events and the per-viewer fog filter shared by the
 * fog-of-war credit redaction suites.
 */

import {
  filterEventForPlayer,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type GameEventPayload,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

export const PLAYER_A = 'pid_a';
export const PLAYER_B = 'pid_b';
/** Owns no side: an observer whose knowledge comes only from LOS. */
export const OBSERVER = 'pid_c';

export type SeeFn = (
  playerId: string,
  unitId: string,
  state: IGameState,
) => boolean;

export function makeUnit(id: string, side: GameSide): IUnitGameState {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

/** `shooter` is Player (pid_a); `target` and `cover` are Opponent (pid_b). */
export function makeState(): IGameState {
  return {
    gameId: 'game-credit',
    status: GameStatus.Active,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      shooter: makeUnit('shooter', GameSide.Player),
      target: makeUnit('target', GameSide.Opponent),
      cover: makeUnit('cover', GameSide.Opponent),
    },
    turnEvents: [],
    sideOwners: {
      [GameSide.Player]: PLAYER_A,
      [GameSide.Opponent]: PLAYER_B,
    },
  } as IGameState;
}

export function makeEvent(
  type: GameEventType,
  payload: GameEventPayload,
  actorId?: string,
): IGameEvent {
  return deepFreeze({
    id: `evt-${type}`,
    gameId: 'game-credit',
    sequence: 20,
    timestamp: '2026-12-13T00:00:00.000Z',
    type,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    ...(actorId !== undefined ? { actorId } : {}),
    payload,
  });
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const sees =
  (...visible: string[]): SeeFn =>
  (_playerId, unitId) =>
    visible.includes(unitId);

export function filter(event: IGameEvent, playerId: string, canSeeUnit: SeeFn) {
  return filterEventForPlayer(event, playerId, makeState(), {
    fogOfWar: true,
    cache: new FogOfWarVisibilityCache(),
    canSeeUnit,
  });
}

export const PUBLIC_SHOT = {
  targetId: 'target',
  roll: 8,
  hit: true,
  location: 'Nose',
  damage: 7,
  rolls: [3, 5],
};
export const ATTACK_RESOLVED = deepFreeze({
  ...makeEvent(
    GameEventType.AttackResolved,
    {
      ...PUBLIC_SHOT,
      toHitNumber: 6,
      attackerId: 'shooter',
      weaponId: 'private-mount',
      ammoBinId: 'private-bin',
      attackerArc: 'front',
      heat: 2,
    },
    'shooter',
  ),
  side: GameSide.Player,
});

export const AMS_INTERCEPTION = makeEvent(
  GameEventType.AMSInterception,
  {
    defenderId: 'target',
    targetId: 'target',
    attackerId: 'shooter',
    incomingWeaponId: 'lrm-20-1',
    amsWeaponId: 'ams-1',
    resolution: 'cluster-table',
    incomingProjectiles: 12,
    projectilesIntercepted: 4,
    projectilesRemaining: 8,
    ammoConsumed: 1,
    roll: [3, 5],
    clusterRoll: 8,
    clusterModifier: -4,
    modifiedClusterRoll: 6,
    ammoBinId: 'ams-bin',
    ammoRemaining: 11,
  },
  'target',
);
