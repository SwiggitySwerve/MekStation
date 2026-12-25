import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IGameUnit,
  IHex,
  IHexGrid,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { openAttackProjectionSession } from './attackProjectionOpening.test-helpers';

export const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
  location: 'RIGHT_TORSO',
};

export function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

/**
 * `lowTarget` lifts the target's hex by a level, so that a unit half a 'Mech's
 * height still looks over the hill or building (LosEffects.java:740-748).
 */
export function makeGridWithCover(
  kind: 'none' | 'hill' | 'building' | 'water',
  lowTarget = false,
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -2; q <= 4; q += 1) {
    for (let r = -2; r <= 4; r += 1) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  if (lowTarget && (kind === 'hill' || kind === 'building')) {
    hexes.set('2,0', makeHex(2, 0, TerrainType.Clear, 1));
  }
  if (kind === 'hill') {
    hexes.set('1,0', makeHex(1, 0, TerrainType.Clear, 1));
  } else if (kind === 'building') {
    hexes.set(
      '1,0',
      makeHex(
        1,
        0,
        terrainStringFromFeatures([{ type: TerrainType.Building, level: 1 }]),
      ),
    );
  } else if (kind === 'water') {
    hexes.set(
      '2,0',
      makeHex(
        2,
        0,
        terrainStringFromFeatures([{ type: TerrainType.Water, level: 1 }]),
      ),
    );
  }
  return { config: { radius: 4 }, hexes };
}

export function placeAndLockUnit(
  session: IGameSession,
  unitId: string,
  to: { readonly q: number; readonly r: number },
  facing: Facing,
  hullDownEntryAttempt?: boolean,
): IGameSession {
  const from = session.currentState.units[unitId]!.position;
  let next = appendEvent(
    session,
    createMovementDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      unitId,
      from,
      to,
      facing,
      MovementType.Stationary,
      0,
      0,
      [to],
      {
        hexesMoved: 0,
        ...(hullDownEntryAttempt ? { hullDownEntryAttempt: true } : {}),
      },
    ),
  );
  next = appendEvent(
    next,
    createMovementLockedEvent(
      next.id,
      next.events.length,
      next.currentState.turn,
      unitId,
    ),
  );
  return next;
}

export function buildEventOwnedWeaponAttackSession(options?: {
  readonly attackerOverrides?: Partial<IGameUnit>;
  readonly targetOverrides?: Partial<IGameUnit>;
  readonly attackerWounds?: number;
  readonly targetHullDown?: boolean;
}): IGameSession {
  const units: readonly IGameUnit[] = [
    {
      id: 'a1',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'attacker-mech',
      pilotRef: 'p1',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...options?.attackerOverrides,
    } as IGameUnit,
    {
      id: 't1',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'target-unit',
      pilotRef: 'p2',
      gunnery: 4,
      piloting: 5,
      ...options?.targetOverrides,
    } as IGameUnit,
  ];
  let session = openAttackProjectionSession(
    {
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session); // Initiative -> Movement
  session = placeAndLockUnit(session, 'a1', { q: 0, r: 0 }, Facing.Southeast);
  session = placeAndLockUnit(
    session,
    't1',
    { q: 2, r: 0 },
    Facing.North,
    options?.targetHullDown,
  );
  if ((options?.attackerWounds ?? 0) > 0) {
    session = appendEvent(
      session,
      createPilotHitEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'a1',
        options!.attackerWounds!,
        options!.attackerWounds!,
        'head_hit',
        true,
        true,
      ),
    );
  }
  session = advancePhase(session); // Movement -> WeaponAttack
  return session;
}

export function latestAttackDeclared(
  session: IGameSession,
): IAttackDeclaredPayload {
  const event = [...session.events]
    .reverse()
    .find((entry) => entry.type === GameEventType.AttackDeclared);
  expect(event).toBeDefined();
  return event!.payload as IAttackDeclaredPayload;
}
