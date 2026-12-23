/**
 * Grids, weapons and the weapon-attack session shared by the F3 visibility
 * cases here and the P2P translator cases in play.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';

export const PLAYER_ID = 'pid_player';

export const OPPONENT_ID = 'pid_opponent';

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

export const MEDIUM_LASER_STATUS: IWeaponStatus = {
  id: MEDIUM_LASER.id,
  name: MEDIUM_LASER.name,
  location: 'RIGHT_TORSO',
  destroyed: false,
  firedThisTurn: false,
  heat: MEDIUM_LASER.heat,
  damage: MEDIUM_LASER.damage,
  ranges: { short: 3, medium: 6, long: 9 },
};

export const WALK6_RUN9: IMovementCapability = {
  walkMP: 6,
  runMP: 9,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

export function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

export function makeGrid(hexes: readonly IHex[], radius = 12): IHexGrid {
  const hexMap = new Map<string, IHex>();
  for (const hex of hexes) {
    hexMap.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius }, hexes: hexMap };
}

/**
 * Elevated mid-path woods sightline where:
 * - Standard TW non-diagram LOS (`optionalRules: []`, `tacOpsLosDiagram: false`) -> HAS LOS (density 1 <= 2).
 * - TacOps LOS1 diagram LOS (`['ADVANCED_COMBAT_TAC_OPS_LOS1']` or omitted default) -> BLOCKED (density 3 > 2).
 */
export function makeElevatedMidPathWoodsGrid(): IHexGrid {
  return makeGrid([
    makeHex(0, 0, TerrainType.Clear, 2),
    makeHex(1, 0, TerrainType.Clear, 0),
    makeHex(2, 0, TerrainType.HeavyWoods, 0),
    makeHex(3, 0, TerrainType.LightWoods, 0),
    makeHex(4, 0, TerrainType.Clear, 0),
  ]);
}

export function makeFlatLineGrid(
  qMax = 4,
  overrides: Readonly<Record<string, Partial<IHex>>> = {},
): IHexGrid {
  const hexes: IHex[] = [];
  for (let q = 0; q <= qMax; q++) {
    const base = makeHex(q, 0, TerrainType.Clear, 0);
    hexes.push({ ...base, ...(overrides[`${q},0`] ?? {}) });
  }
  return makeGrid(hexes);
}

export function buildWeaponAttackSession(options: {
  readonly fogOfWar: boolean;
  readonly optionalRules: readonly string[];
  readonly units: readonly (IGameUnit & {
    readonly position: IHexCoordinate;
    readonly facing?: Facing;
  })[];
  readonly stopAtMovementPhase?: boolean;
}): IGameSession {
  const baseUnits: IGameUnit[] = options.units.map(
    ({ position: _pos, facing: _facing, ...unit }) => unit,
  );
  let session = createGameSession(
    {
      mapRadius: 12,
      turnLimit: 10,
      victoryConditions: [],
      fogOfWar: options.fogOfWar,
      optionalRules: options.optionalRules,
    },
    baseUnits,
    { id: 'session-vis-f3' },
  );
  session = {
    ...session,
    sideOwners: {
      [GameSide.Player]: PLAYER_ID,
      [GameSide.Opponent]: OPPONENT_ID,
    },
  };
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 4);
  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.Movement);

  for (const unit of options.units) {
    const current = session.currentState.units[unit.id];
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId: unit.id,
        from: current.position,
        to: unit.position,
        facing: unit.facing ?? Facing.Southeast,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
    );
    if (!options.stopAtMovementPhase) {
      session = appendEvent(
        session,
        createMovementLockedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          unit.id,
        ),
      );
    }
  }

  if (!options.stopAtMovementPhase) {
    session = advancePhase(session);
    expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);
  }
  return session;
}
