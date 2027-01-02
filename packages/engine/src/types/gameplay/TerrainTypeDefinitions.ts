/**
 * Terrain type definitions and structural terrain interfaces.
 */

import type { MovementTravelMode } from './HexGridInterfaces';

export enum TerrainType {
  Clear = 'clear',
  Pavement = 'pavement',
  Road = 'road',
  LightWoods = 'light_woods',
  HeavyWoods = 'heavy_woods',
  /** Level 1 light, 2 heavy, 3 ultra heavy. */
  Jungle = 'jungle',
  HeavyIndustrial = 'heavy_industrial',
  PlantedField = 'planted_field',
  Rough = 'rough',
  Rubble = 'rubble',
  Water = 'water',
  Sand = 'sand',
  Mud = 'mud',
  Snow = 'snow',
  Ice = 'ice',
  Swamp = 'swamp',
  Building = 'building',
  Bridge = 'bridge',
  Mines = 'mines',
  Fire = 'fire',
  Smoke = 'smoke',
  /**
   * An infantry trench: MegaMek's fortified hex (48fcb2f64, units/Terrains.java
   * FORTIFIED). It may share its hex with any other terrain. What it does for
   * infantry is in `toHit/targetCoverDefense.ts` and `infantry/platoonDamage.ts`.
   */
  Trench = 'trench',
  /**
   * The mark of a hex that the map generator raised as a rampart, in place of
   * clear ground. The height is in the hex's elevation, as for any ground, and
   * the mark itself changes no rule: a hex that has it and nothing else is
   * clear. It lets a screen show the bank. An imported board never has it.
   */
  Rampart = 'rampart',
}

/** Terrain that only an opening of producer 5 may record. */
const FIELD_WORKS: ReadonlySet<TerrainType> = new Set([
  TerrainType.Trench,
  TerrainType.Rampart,
]);

/** Whether any of the ground needs replay producer 5. */
export function hasFieldWorks(
  ground:
    | readonly {
        readonly features: readonly { readonly type: TerrainType }[];
      }[]
    | undefined,
): boolean {
  return (
    ground?.some(({ features }) =>
      features.some(({ type }) => FIELD_WORKS.has(type)),
    ) ?? false
  );
}

/**
 * Cover level classification.
 */
export enum CoverLevel {
  None = 'none',
  Partial = 'partial',
  Full = 'full',
}

/**
 * A terrain feature with type and level.
 */
export interface ITerrainFeature {
  /** The terrain type */
  readonly type: TerrainType;

  /** Level/depth/intensity (0 = none, 1+ = increasing) */
  readonly level: number;

  /**
   * For woods, jungle and ice: what is left of the terrain factor after weapons
   * fire. Absent on untouched ones.
   */
  readonly terrainFactor?: number;

  /** For buildings: Construction Factor */
  readonly constructionFactor?: number;

  /** For buildings: stable footprint identity shared by connected hexes */
  readonly buildingId?: string;

  /** For fuel tanks: MegaMek FUEL_TANK_ELEV-derived LOS height */
  readonly fuelTankElevation?: number;

  /** For fuel tanks: stable object identity for future damageable cover routing */
  readonly fuelTankId?: string;

  /** For fuel tanks: the strength of the explosion (MegaMek FUEL_TANK_MAGN) */
  readonly fuelTankMagnitude?: number;

  /** Whether this terrain is currently on fire */
  readonly isOnFire?: boolean;

  /** For fire: lit this turn, so it neither heats nor spreads yet */
  readonly justLit?: true;

  /**
   * For smoke of a fire or a shell: the clouds over this hex, each with its own
   * level. The id starts with the turn it was made in.
   */
  readonly smokeClouds?: readonly {
    readonly id: string;
    readonly level: number;
    /** At the end of this turn it is gone; smoke of a fire has no such turn. */
    readonly untilTurn?: number;
  }[];

  /** Whether water/ice is frozen */
  readonly isFrozen?: boolean;

  /**
   * For MegaMek-style cliff-top edge metadata: Facing numeric directions
   * from this hex toward adjacent lower hexes where the cliff edge exists.
   */
  readonly cliffTopExits?: readonly number[];
}

/**
 * Mechanical properties for a terrain type.
 */
export interface ITerrainProperties {
  /** Base movement cost modifier (added to 1) */
  readonly movementCostModifier: {
    walk: number;
    run: number;
    jump: number;
    tracked: number;
    wheeled: number;
    hover: number;
    vtol: number;
  } & Partial<Record<MovementTravelMode, number>>;

  /** Heat effect per turn (negative = cooling) */
  readonly heatEffect: number;

  /** Cover level provided */
  readonly coverLevel: CoverLevel;

  /** Whether this terrain blocks LOS */
  readonly blocksLOS: boolean;

  /** Height for LOS calculations (0 = ground level) */
  readonly losBlockHeight: number;

  /** Special rules that apply */
  readonly specialRules: readonly string[];
}

/**
 * Complete hex terrain definition.
 */
export interface IHexTerrain {
  /** Hex coordinate */
  readonly coordinate: { q: number; r: number };

  /** Base elevation level */
  readonly elevation: number;

  /** All terrain features in this hex */
  readonly features: readonly ITerrainFeature[];
}

/**
 * A fully generated battle map: the hex grid plus the originating preset id.
 *
 * Recorded by the procedural terrain generator so a generated map can be
 * reproduced and debugged from the preset it came from.
 */
export interface IGeneratedMap {
  /** The generated hex grid (base pass plus optional feature overlay). */
  readonly grid: readonly IHexTerrain[];

  /** The originating map-preset id, when generation ran from a preset. */
  readonly presetId?: string;
}
