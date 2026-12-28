/**
 * Hexes, boards, unit states and game state shared by the line-of-sight,
 * spotter and visibility suites.
 */
import type {
  IGameState,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import {
  createAerospaceCombatState,
  type AerospaceAirborneState,
} from '@/utils/gameplay/aerospace/state';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

export function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

/** A clear, level-0 hex disk of `radius`, with `overrides` replacing cells. */
export function makeRadiusGrid(
  radius: number,
  overrides: readonly IHex[] = [],
): IHexGrid {
  const grid = createHexGrid({ radius });
  for (const hex of overrides) {
    grid.hexes.set(coordToKey(hex.coord), hex);
  }
  return grid;
}

export function makeUnit(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.Southeast,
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
    ...overrides,
  };
}

export function makeAeroCombatState(overrides: {
  readonly altitude: number;
  readonly airborneState: AerospaceAirborneState;
  readonly offMap?: boolean;
  readonly destroyed?: boolean;
  readonly crewStunned?: boolean;
}) {
  const state = createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
    altitude: overrides.altitude,
    airborneState: overrides.airborneState,
  });
  state.offMap = overrides.offMap ?? false;
  state.destroyed = overrides.destroyed ?? false;
  state.crewStunned = overrides.crewStunned ?? false;
  return { kind: 'aero' as const, state };
}

/** A turn-1 weapon-attack state holding the given unit objects by id. */
export function makeWeaponPhaseState(
  gameId: string,
  units: readonly IUnitGameState[],
): IGameState {
  const map: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    map[unit.id] = unit;
  }
  return {
    gameId,
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: map,
    turnEvents: [],
  };
}
