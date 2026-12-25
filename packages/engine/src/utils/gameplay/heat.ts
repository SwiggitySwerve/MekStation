/**
 * Heat Utility Module
 * Calculates terrain-based heat effects for BattleMech combat.
 */

import type {
  IEnvironmentalConditions,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { getEngineCriticalHeat, STEALTH_ARMOR_HEAT } from '@/constants/heat';
import {
  TerrainType,
  TERRAIN_PROPERTIES,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import type { CriticalSlotManifest } from './criticalHitResolution';

import { aircraftEngineHeat } from './aerospace/state';
import { tracksHeat } from './damage/plasmaCannon';
import { isStealthArmorSwitchedOn } from './electronicWarfare';
import { empInterferenceHeat } from './empInterference';
import {
  ppcCapacitorHeat,
  vibrobladeHeat,
} from './gameState/switchedEquipmentState';
import { isLegLocation } from './hitLocation';
import { radicalHeatSinkDamageHeat } from './radicalHeatSinks';
import { terrainFeaturesFromString } from './terrainEncoding';
import { isHeldAboveWater, parseWaterDepth } from './waterDepth';

/** Capacity before terrain or environmental modifiers. */
export function workingHeatSinkCapacity(
  count: number,
  type: 'single' | 'double' | undefined,
  destroyed = 0,
): number {
  return Math.max(0, count - destroyed) * (type === 'double' ? 2 : 1);
}

/**
 * Heat stealth armor makes this turn while switched on. Only 'Mechs and
 * aerospace fighters heat up for it, not conventional fighters
 * (HeatResolver.java:278-284,365-367,1033-1035, MegaMek 48fcb2f64a1b).
 */
export function stealthArmorHeat(unit: IUnitGameState): number {
  const heatsUp = unit.combatState
    ? unit.combatState.kind === 'aero' && tracksHeat(unit)
    : isBattleMechLikeUnitType(unit.unitType);
  return heatsUp && isStealthArmorSwitchedOn(unit) ? STEALTH_ARMOR_HEAT : 0;
}

/**
 * Heat this turn for engine hits: a fighter's own rule, or the 'Mech's. A
 * conventional fighter keeps no heat (ConvFighter.java:89).
 */
export function engineHitHeat(unit: IUnitGameState): number {
  if (unit.combatState?.kind === 'aero') {
    return tracksHeat(unit) ? aircraftEngineHeat(unit.combatState.state) : 0;
  }
  return getEngineCriticalHeat(
    unit.componentDamage?.engineHits ?? 0,
    unit.shutdown ?? false,
  );
}

/**
 * Heat the coming heat phase adds whatever the unit does: engine damage,
 * stealth armor, EMP interference, PPC capacitors and switched on vibroblades. Forecasts add it to
 * the heat of moving and firing.
 */
export function standingHeat(unit: IUnitGameState): number {
  return (
    engineHitHeat(unit) +
    stealthArmorHeat(unit) +
    empInterferenceHeat(unit) +
    ppcCapacitorHeat(unit) +
    vibrobladeHeat(unit) +
    radicalHeatSinkDamageHeat(unit, false)
  );
}

/** MegaMek 48fcb2f64 Mek.java:1995-2008. */
const PARTIAL_WING_HEAT_CAPACITY = {
  standard: 3,
  high: 3,
  thin: 2,
  trace: 1,
  vacuum: 0,
} as const;

/**
 * Heat a partial wing sinks on top of the heat sinks, while any of its slots in
 * either side torso is good; jump jets are not needed (Mek.java:2375-2385).
 * Units recorded without `partialWingJumpBonus` predate the rule and get none.
 */
export function partialWingHeatCapacity(
  unit: Pick<IUnitGameState, 'partialWingJumpBonus' | 'destroyedLocations'>,
  manifest: CriticalSlotManifest | undefined,
  environmentalConditions?: IEnvironmentalConditions,
): number {
  if (unit.partialWingJumpBonus === undefined) return 0;
  const working = ['left_torso', 'right_torso'].some(
    (location) =>
      !unit.destroyedLocations.includes(location) &&
      manifest?.[location]?.some(
        (slot) =>
          /partial ?wing/i.test(slot.componentName) &&
          !slot.destroyed &&
          !slot.breached &&
          !slot.missing,
      ),
  );
  return working
    ? PARTIAL_WING_HEAT_CAPACITY[
        environmentalConditions?.atmosphere ?? 'standard'
      ]
    : 0;
}

/**
 * Mek.java:2431-2447 at 48fcb2f64 counts mounts, not critical cells.
 * A normal leg has two equipment cells. Both cells of a Clan double sink
 * belong to one mount and losing either cell disables that mount.
 * An actuator-only synthetic manifest provides no sink placement evidence.
 */
export function legHeatSinkCapacity(
  unit: Pick<
    IUnitGameState,
    'criticalSlotManifest' | 'destroyedLocations' | 'isQuad' | 'heatSinkType'
  >,
  manifest: CriticalSlotManifest | undefined = unit.criticalSlotManifest,
): number | undefined {
  if (!manifest) return undefined;
  let known = false;
  let capacity = 0;
  for (const [location, entries] of Object.entries(manifest)) {
    if (
      !isLegLocation(location) &&
      !(unit.isQuad && (location === 'left_arm' || location === 'right_arm'))
    )
      continue;
    if (entries.some((entry) => entry.componentType !== 'actuator'))
      known = true;
    if (unit.destroyedLocations.includes(location)) continue;
    const sinks = entries.filter(
      (entry) => entry.componentType === 'heat_sink',
    );
    const working = sinks.filter(
      (entry) => !entry.destroyed && !entry.breached && !entry.missing,
    );
    if (unit.heatSinkType === 'double') {
      if (working.length && working.length === sinks.length) capacity += 2;
    } else capacity += working.length;
  }
  return known ? capacity : undefined;
}

/**
 * MegaMek 48fcb2f64 Mek.java:2408-2447. Keep the local +2 estimate only
 * when the caller cannot establish leg placement.
 */
export function getWaterCoolingBonus(
  waterDepth: number,
  capacity: number,
  prone = false,
  legCapacity?: number,
): number {
  if (!(waterDepth > 0)) return 0;
  if (waterDepth < 2 && !prone)
    return legCapacity === undefined
      ? 2
      : Math.min(6, Math.max(0, capacity), Math.max(0, legCapacity));
  return Math.min(6, Math.max(0, capacity));
}

/**
 * Get heat effect from terrain features.
 * Heating-only callers omit capacity and account for cooling in the heat phase.
 * @param terrainFeatures - Array of terrain features at the hex
 * @returns Net heat effect (negative = cooling, positive = heating)
 */
export function getTerrainHeatEffect(
  terrainFeatures: readonly ITerrainFeature[],
  capacity?: number,
  prone = false,
  legCapacity?: number,
): number {
  let heatEffect = 0;
  const held = isHeldAboveWater(terrainFeatures);

  for (const feature of terrainFeatures) {
    const props = TERRAIN_PROPERTIES[feature.type];

    // Special handling for water - use level as depth
    if (feature.type === TerrainType.Water) {
      if (capacity !== undefined && !held)
        heatEffect -= getWaterCoolingBonus(
          feature.level,
          capacity,
          prone,
          legCapacity,
        );
    } else if (!feature.justLit) {
      // A fire heats from the turn after it was lit (HeatResolver.java:253-262).
      heatEffect += props.heatEffect;
    }
  }

  return heatEffect;
}

export function getGridTerrainHeatEffect(
  grid: IHexGrid,
  position: IHexCoordinate,
  capacity?: number,
  prone = false,
  legCapacity?: number,
): number {
  const hex = grid.hexes.get(`${position.q},${position.r}`);
  if (!hex) return 0;

  const terrainType = parseTerrainType(hex.terrain);
  // Woods that burn are two features in one hex.
  const features = terrainType
    ? [
        {
          type: terrainType,
          level:
            terrainType === TerrainType.Water
              ? parseWaterDepth(hex.terrain)
              : 1,
        },
      ]
    : terrainFeaturesFromString(hex.terrain);
  return getTerrainHeatEffect(features, capacity, prone, legCapacity);
}

/**
 * Calculate total heat dissipation including terrain effects.
 * @param baseHeatSinks - Working dissipation before water cooling
 * @param terrainFeatures - Terrain at unit's hex
 * @returns Total heat dissipation per turn
 */
export function calculateHeatDissipation(
  baseHeatSinks: number,
  terrainFeatures: readonly ITerrainFeature[],
  prone = false,
  legCapacity?: number,
): number {
  const waterFeature = terrainFeatures.find(
    (f) => f.type === TerrainType.Water,
  );
  const waterBonus = waterFeature
    ? getWaterCoolingBonus(
        waterFeature.level,
        baseHeatSinks,
        prone,
        legCapacity,
      )
    : 0;

  return baseHeatSinks + waterBonus;
}

function parseTerrainType(terrain: string): TerrainType | null {
  const [tag] = terrain.split(':');
  return Object.values(TerrainType).includes(tag as TerrainType)
    ? (tag as TerrainType)
    : null;
}
