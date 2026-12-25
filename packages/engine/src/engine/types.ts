/**
 * Engine Module Shared Types
 * Core type definitions for the game engine module.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import type { IAmmoConstructionData } from '@/types/gameplay/AmmoTypes';
import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type { IBattleMissionSetting } from '@/types/scenario/BattleMission';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';

/**
 * Injected reader for persisted custom construction. Server callers pass
 * `readServerCustomCombatDefinition`; browser/tests may omit it to use the
 * custom-unit HTTP API.
 */
export type CustomUnitDefinitionReader = (
  id: string,
) => unknown | Promise<unknown>;

// =============================================================================
// Engine Configuration
// =============================================================================

/**
 * Configuration for the GameEngine.
 */
export interface IGameEngineConfig {
  /** Use alternating turns for live play and recorded auto-resolve. */
  readonly sequencedTurns?: boolean;
  /** Map hex grid radius (default: 7) */
  readonly mapRadius?: number;
  /** Maximum turns before draw (default: 30) */
  readonly turnLimit?: number;
  /** Victory conditions carried into the game session (default: elimination) */
  readonly victoryConditions?: readonly string[];
  /** Random seed for deterministic playback (default: Date.now()) */
  readonly seed?: number;
  /**
   * Optional canonical battle map. When provided, movement, LOS, heat, and
   * AI pathing resolve against this grid instead of a clear placeholder map.
   */
  readonly grid?: IHexGrid;
  /** Optional rule flags enabled for this match. */
  readonly optionalRules?: readonly string[];
  /** Only trusted launch adapters may bind an already-resolved campaign choice. */
  readonly houseRules?: IGameConfig['houseRules'];
  /** Explicit starting state from the scenario, persisted in the opening. */
  readonly minefields?: IGameCreatedPayload['minefields'];
  /** Fields to lay from the seed, when `minefields` names none. */
  readonly minefieldSetting?: IMinefieldSetting | null;
  /** What to fight over; absent means the enemy force alone. */
  readonly mission?: IBattleMissionSetting | null;
  /** When present, stamp the match conditions into GameCreated for replay. */
  readonly environmentalConditions?: IGameConfig['environmentalConditions'];
}

// =============================================================================
// Adapted Unit
// =============================================================================

/**
 * Extended unit game state with engine-specific data.
 * Carries weapon and movement capability info alongside the base state.
 */
/**
 * An anti-personnel pod of a vehicle: a weapon to a critical hit, which may
 * jam, destroy and explode it, but no gun, as no order here fires one.
 */
export type IVehiclePod = Pick<
  IWeapon,
  'id' | 'name' | 'heat' | 'destroyed' | 'vehicleMountLocation'
> & { readonly name: 'B-Pod' | 'M-Pod' };

export interface IAdaptedUnit extends IUnitGameState {
  /** Seats of a multi-crew cockpit (`mekCrewType`); absent means one. */
  readonly crewSlots?: number;
  readonly vehicleInit?: IGameUnit['vehicleInit'];
  readonly vehiclePods?: readonly IVehiclePod[];
  readonly infantryInit?: IGameUnit['infantryInit'];
  readonly protoMechInit?: IGameUnit['protoMechInit'];
  /** Why this unit would die in vacuum or trace air; absent when it lives. */
  readonly vacuumDoom?: string;
  readonly battleArmorInit?: IGameUnit['battleArmorInit'];
  readonly bv?: number;
  /** Actual mounted bins, including an authoritative empty construction. */
  readonly ammoConstruction?: readonly IAmmoConstructionData[];
  /** Validated detached construction; present only for launched custom units. */
  readonly customUnitDefinition?: CustomCombatSnapshot;
  /** Weapons equipped on this unit */
  readonly aerospaceInit?: IGameUnit['aerospaceInit'];
  readonly weapons: readonly IWeapon[];
  /** Walking movement points */
  readonly walkMP: number;
  readonly landMP?: IMovementCapability['landMP'];
  readonly landedMP?: IMovementCapability['landedMP'];
  /** Running movement points (ceil(walkMP * 1.5), less 1 for hardened legs) */
  readonly runMP: number;
  readonly hardenedLegArmor?: IMovementCapability['hardenedLegArmor'];
  /** Jump movement points (0 if no jump jets) */
  readonly jumpMP: number;
  readonly movementMode?: IMovementCapability['movementMode'];
  readonly movementHeatProfile?: IMovementCapability['movementHeatProfile'];
  readonly movementTerrainProfile?: IMovementCapability['movementTerrainProfile'];
  readonly turnsAreFree?: IMovementCapability['turnsAreFree'];
  readonly pavementRoadBonusProfile?: IMovementCapability['pavementRoadBonusProfile'];
  readonly unitHeight?: IMovementCapability['unitHeight'];
  readonly unitHeightProfile?: IMovementCapability['unitHeightProfile'];
  readonly waterCapability?: IMovementCapability['waterCapability'];
  readonly standUpCapability?: IMovementCapability['standUpCapability'];
  readonly infantryTraits?: IMovementCapability['infantryTraits'];
}

// =============================================================================
// Interactive Session
// =============================================================================

/**
 * Available actions for a unit in the current phase.
 */
export interface IAvailableActions {
  /** Valid movement destinations */
  readonly validMoves: readonly IHexCoordinate[];
  /** Valid attack targets with selectable weapons */
  readonly validTargets: readonly {
    readonly unitId: string;
    readonly weapons: readonly string[];
  }[];
}

// =============================================================================
// Weapon Data (for adapter)
// =============================================================================

/**
 * Static weapon data for the compendium adapter.
 * Matches IWeapon from the AI system but used for initial construction.
 */
export interface IWeaponData {
  /** Weapon identifier (e.g. "medium-laser") */
  readonly id: string;
  /** Display name */
  readonly name: string;
  /** Short range in hexes */
  readonly shortRange: number;
  /** Medium range in hexes */
  readonly mediumRange: number;
  /** Long range in hexes */
  readonly longRange: number;
  /** Extreme range in hexes, when catalog data provides it */
  readonly extremeRange?: number;
  /** Damage per hit */
  readonly damage: number;
  /** Heat generated when fired */
  readonly heat: number;
  /** Minimum range (0 = no minimum) */
  readonly minRange: number;
  /** Ammo per ton (-1 = energy weapon) */
  readonly ammoPerTon: number;
  /** Whether this weapon is destroyed */
  readonly destroyed: boolean;
}

// =============================================================================
// Adapter Options
// =============================================================================

/**
 * Options for adapting a unit from compendium data.
 */
export interface IAdaptUnitOptions {
  readonly family?: UnitFamily;
  /** Which side this unit fights for */
  readonly side?: import('@/types/gameplay/GameSessionInterfaces').GameSide;
  /** Starting hex position */
  readonly position?: IHexCoordinate;
  /** Starting facing direction */
  readonly facing?: import('@/types/gameplay/HexGridInterfaces').Facing;
  /** Pilot gunnery skill (default: 4) */
  readonly gunnery?: number;
  /** Pilot piloting skill (default: 5) */
  readonly piloting?: number;
  /** Pre-existing damage by location key */
  readonly initialDamage?: Record<string, number>;
}
