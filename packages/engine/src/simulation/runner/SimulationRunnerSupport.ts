import {
  GameEventType,
  type GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
  type IHexCoordinate,
  type IHexGrid,
  type IHexTerrain,
  type IMovementCapability,
  type IUnitGameState,
  LockState,
  MovementType,
} from '@/types/gameplay';
import {
  createMinimalGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import type { IAIUnitState, IWeapon } from '../ai/types';
import type { ISimulationConfig } from '../core/types';

import {
  openingOf,
  projectAIUnit,
  type RosterOpening,
} from '../ai/AIUnitProjection';
import { withFireModes } from '../ai/AIWeaponFireModes';
import { facingForPositionedUnit } from '../deployment';
import { createGridFromMapPreset } from '../presetTerrain';

export { applyDestroyedArtemisFcsToWeapons } from '@/utils/gameplay/fireControlLoss';
export { createMinimalGrid };
import {
  MEDIUM_LASER_DAMAGE,
  MEDIUM_LASER_HEAT,
  MEDIUM_LASER_LONG_RANGE,
  MEDIUM_LASER_MEDIUM_RANGE,
  MEDIUM_LASER_SHORT_RANGE,
  DEFAULT_GUNNERY,
  DEFAULT_PILOTING,
  DEFAULT_COMPONENT_DAMAGE,
  BASE_HEAT_SINKS,
} from './SimulationRunnerConstants';

export { rangeBracketForLimits as getRangeBracket } from '@/utils/gameplay/range';

export function createRunnerBoard(
  config: Pick<ISimulationConfig, 'mapRadius' | 'mapPreset' | 'seed'>,
): {
  readonly grid: IHexGrid;
  readonly seededHexTerrain: readonly IHexTerrain[] | undefined;
} {
  if (!config.mapPreset) {
    return {
      grid: createMinimalGrid(config.mapRadius),
      seededHexTerrain: undefined,
    };
  }
  const grid = createGridFromMapPreset(
    config.mapRadius,
    config.mapPreset,
    config.seed,
  );
  const hexTerrain = seedHexTerrainFromGrid(grid);
  return {
    grid,
    seededHexTerrain: hexTerrain.length > 0 ? hexTerrain : undefined,
  };
}

export function createMinimalWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: MEDIUM_LASER_SHORT_RANGE,
    mediumRange: MEDIUM_LASER_MEDIUM_RANGE,
    longRange: MEDIUM_LASER_LONG_RANGE,
    damage: MEDIUM_LASER_DAMAGE,
    heat: MEDIUM_LASER_HEAT,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

export function createMinimalUnitState(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
): IUnitGameState {
  return {
    id,
    unitType: 'BattleMech',
    side,
    position,
    facing: facingForPositionedUnit(side),
    secondaryFacing: facingForPositionedUnit(side),
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: BASE_HEAT_SINKS,
    heatSinkType: 'single',
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    prone: false,
    shutdown: false,
    pendingPSRs: [],
    damageThisPhase: 0,
    weaponsFiredThisTurn: [],
  };
}

/** The weapons a runner unit fights with: its own, or one stand-in laser. */
export function runnerWeapons(
  unitId: string,
  hydratedWeapons?: readonly IWeapon[],
): readonly IWeapon[] {
  return hydratedWeapons && hydratedWeapons.length > 0
    ? hydratedWeapons
    : [createMinimalWeapon(`${unitId}-weapon-1`)];
}

/** What the units had when the battle opened, from its first event. */
export function recordedOpening(events: readonly IGameEvent[]): RosterOpening {
  const [first] = events;
  return openingOf(
    first?.type === GameEventType.GameCreated
      ? (first.payload as IGameCreatedPayload).units
      : [],
  );
}

/**
 * Convert an `IUnitGameState` into the AI snapshot. When `hydratedWeapons`
 * is provided (Phase 1 of `add-combat-fidelity-suite` — catalog hydration),
 * the AI sees the real per-mount weapon list resolved from `IFullUnit`. When
 * omitted, the legacy synthetic single-medium-laser is used so preset / non-
 * swarm callers (and existing tests) stay green without a sweep.
 *
 * The `hydratedWeapons` decision lever is intentionally explicit at every
 * callsite — phases (`weaponAttack`, `movement`) thread a per-unit weapons
 * map and pass `weaponsByUnit.get(unit.id)` per call. Tests that don't care
 * about hydration omit the argument and get the synthetic fallback.
 */
export function toAIUnitState(
  unit: IUnitGameState,
  hydratedWeapons?: readonly IWeapon[],
  opening?: RosterOpening,
): IAIUnitState {
  const weapons = runnerWeapons(unit.id, hydratedWeapons);
  return {
    ...projectAIUnit(
      unit,
      // The modes a player's battle offers the computer.
      weapons.map((weapon) => withFireModes(weapon, unit)),
      unit.gunnery ?? DEFAULT_GUNNERY,
      {},
      opening,
    ),
    piloting: unit.piloting ?? DEFAULT_PILOTING,
    ...(unit.isWithdrawing && {
      isRetreating: true,
      retreatTargetEdge: unit.retreatTargetEdge,
    }),
  };
}

export function toCatalogAIUnitState(
  unit: IUnitGameState,
  hydratedWeapons: readonly IWeapon[],
): IAIUnitState {
  if (hydratedWeapons.length === 0) {
    throw new Error(
      `Catalog-hydrated AI unit "${unit.id}" has no weapons; refusing synthetic Medium Laser fallback`,
    );
  }
  return toAIUnitState(unit, hydratedWeapons);
}

export function createMovementCapability(): IMovementCapability {
  return {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}
