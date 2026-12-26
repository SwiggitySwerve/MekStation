import type { IHex, IUnitGameState } from '@/types/gameplay';
import type { IToHitModifierDetail } from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import {
  TerrainType,
  type ITerrainFeature,
  TERRAIN_PROPERTIES,
} from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  foliageHeight,
  foliageLevel,
  isFoliageType,
} from '@/utils/gameplay/foliage';
import {
  isAirborneGameUnit,
  type AirborneGameUnitInput,
} from '@/utils/gameplay/groundToGround';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { getTerrainHeight } from '@/utils/gameplay/lineOfSight.terrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { HEAT_THRESHOLDS } from './constants';

const STANDARD_SMOKE_HEIGHT = 2;
const HEAVY_INDUSTRY = 'a heavy industrial zone';
const HEAVY_INDUSTRY_MODIFIER = 1;
const SUPERHEAVY_VTOL_MAX_STANDARD_TONS = 30;

type TargetTerrainUnitContext = AirborneGameUnitInput &
  Partial<
    Pick<
      IUnitGameState,
      'tonnage' | 'unitHeight' | 'prone' | 'lamAirMekAltitude'
    >
  >;

interface IInterveningTerrainModifierInput {
  readonly terrain: string;
  readonly modifier: number;
}

export function calculateHeatModifier(
  heat: number,
  penaltyReduction = 0,
): IToHitModifierDetail {
  const threshold = HEAT_THRESHOLDS.find(
    (entry) => heat >= entry.minHeat && heat <= entry.maxHeat,
  );
  const value = Math.max(0, (threshold?.modifier ?? 0) - penaltyReduction);

  return {
    name: 'Heat',
    value,
    source: 'heat',
    description: heat === 0 ? 'No heat penalty' : `Heat ${heat}: +${value}`,
  };
}

export function calculatePartialCoverModifier(
  partialCover: boolean,
): IToHitModifierDetail | null {
  if (!partialCover) {
    return null;
  }

  return {
    name: 'Partial Cover',
    value: 1,
    source: 'terrain',
    description: 'Target in partial cover: +1',
  };
}

export function calculateHullDownModifier(
  hullDown: boolean,
  partialCover: boolean,
  behavior?: import('@/types/gameplay/HouseRules').RangedRules['hullDownCover'],
): IToHitModifierDetail | null {
  // MegaMek 48fcb2f64, ComputeTerrainMods.java:287-291.
  if (!hullDown || (!partialCover && behavior !== 'legacy-open')) {
    return null;
  }

  return {
    name: 'Hull-Down',
    value: 2,
    source: 'terrain',
    description: 'Target in hull-down position: +2',
  };
}

function targetSmokeModifier(feature: ITerrainFeature): number {
  if (feature.type !== TerrainType.Smoke) return 0;
  return feature.level >= 2 ? 2 : 1;
}

const FOLIAGE_NAMES = ['', 'light', 'heavy', 'ultra heavy'] as const;

function describeWoodsAndSmoke(
  woods: number,
  smoke: number,
  jungle: boolean,
): string {
  const foliage = jungle ? 'jungle' : 'woods';
  if (woods > 0 && smoke > 0) return `${foliage} and smoke`;
  if (woods > 0) return `${FOLIAGE_NAMES[woods]} ${foliage}`;
  return smoke === 1 ? 'light smoke' : 'heavy smoke';
}

/**
 * Whether the unit's top is above everything standing in its hex. MegaMek's
 * `isAboveStructures` (48fcb2f64 Compute.java:3228-3230) compares a height above
 * the hex with an absolute level; on level 0 that is this rule. Smoke is no
 * structure (Terrains.java:656-671).
 */
function isTargetAboveStructures(
  targetTerrain: readonly ITerrainFeature[],
  target: TargetTerrainUnitContext | undefined,
): boolean {
  if (!target) return false;
  if (isAirborneGameUnit(target)) return true;
  const heights = targetTerrain
    .filter(({ type }) => type !== TerrainType.Smoke)
    .map((feature) =>
      getTerrainHeight(feature, TERRAIN_PROPERTIES[feature.type]),
    );
  return targetTopHeight(target) > Math.max(...heights);
}

function targetRelativeElevation(target: TargetTerrainUnitContext): number {
  const combat = target.combatState;
  if (combat?.kind === 'vehicle') {
    const { motionType, altitude } = combat.state;
    if (
      (motionType === GroundMotionType.VTOL ||
        motionType === GroundMotionType.WIGE) &&
      altitude !== undefined &&
      Number.isFinite(altitude) &&
      altitude > 0
    ) {
      return Math.floor(altitude);
    }
    return 0;
  }

  // Infantry records an altitude only when it can fly.
  if (
    combat?.kind === 'proto' ||
    combat?.kind === 'squad' ||
    combat?.kind === 'platoon'
  ) {
    const altitude = combat.state.altitude;
    if (altitude !== undefined && Number.isFinite(altitude) && altitude > 0) {
      return Math.floor(altitude);
    }
    return 0;
  }

  if (
    target.lamAirMekAltitude !== undefined &&
    Number.isFinite(target.lamAirMekAltitude) &&
    target.lamAirMekAltitude > 0
  ) {
    return Math.floor(target.lamAirMekAltitude);
  }

  return 0;
}

function targetEntityHeight(target: TargetTerrainUnitContext): number {
  if (target.unitHeight !== undefined && Number.isFinite(target.unitHeight)) {
    return Math.max(0, Math.floor(target.unitHeight));
  }

  const combat = target.combatState;
  if (combat?.kind === 'vehicle') {
    // MegaMek 48fcb2f64 VTOL.java:724-731 (>30t superheavy VTOL height 1, else 0).
    if (
      combat.state.motionType === GroundMotionType.VTOL &&
      target.tonnage !== undefined &&
      Number.isFinite(target.tonnage) &&
      target.tonnage > SUPERHEAVY_VTOL_MAX_STANDARD_TONS
    ) {
      return 1;
    }
    return 0;
  }

  if (
    combat?.kind === 'aero' ||
    combat?.kind === 'proto' ||
    combat?.kind === 'platoon' ||
    combat?.kind === 'squad'
  ) {
    return 0;
  }

  if (
    target.lamAirMekAltitude !== undefined &&
    Number.isFinite(target.lamAirMekAltitude) &&
    target.lamAirMekAltitude > 0
  ) {
    return 0;
  }

  // Standard BattleMech height: MegaMek 48fcb2f64 Mek.java:2162-2164.
  return target.prone === true ? 0 : 1;
}

/** Levels the unit is above its hex, and levels it is tall above that. */
export function targetHeights(target: TargetTerrainUnitContext): {
  readonly elevation: number;
  readonly height: number;
} {
  return {
    elevation: targetRelativeElevation(target),
    height: targetEntityHeight(target),
  };
}

/** How far the unit's top is above the ground of its hex (`relHeight`). */
export function targetTopHeight(target: TargetTerrainUnitContext): number {
  return targetRelativeElevation(target) + targetEntityHeight(target);
}

/**
 * MegaMek `Compute.getTargetTerrainModifier` (`48fcb2f64:Compute.java:3218-3224`):
 * - `isAboveWoods`: `relHeight() + 1 > FOLIAGE_ELEV` (`foliageHeight`)
 *   or `entityTarget.isAirborne()` (`Aero.java:2504`).
 * - `isAboveSmoke`: `relHeight() + 1 > 2` (airborne aero uses effective elevation
 *   well above 2 per `Aero.java:2504`).
 */
function isTargetAboveWoods(
  target: TargetTerrainUnitContext | undefined,
  terrain: readonly ITerrainFeature[],
): boolean {
  if (!target) return false;
  if (isAirborneGameUnit(target)) return true;
  return targetTopHeight(target) + 1 > foliageHeight(terrain);
}

function isTargetAboveSmoke(
  target: TargetTerrainUnitContext | undefined,
): boolean {
  if (!target) return false;
  if (isAirborneGameUnit(target)) return true;
  return targetTopHeight(target) + 1 > STANDARD_SMOKE_HEIGHT;
}

/**
 * What the target's hex adds to a shot: woods and smoke the target does not
 * stand above, 1 for a heavy industrial zone it does not stand above, and 1 for
 * infantry in planted fields. They add up (MegaMek 48fcb2f64
 * Compute.java:3218-3336). Partial cover is a rule of its own.
 */
export function calculateTargetTerrainModifier(
  targetTerrain: readonly ITerrainFeature[],
  target?: TargetTerrainUnitContext,
): IToHitModifierDetail | null {
  const woodsModifier = isTargetAboveWoods(target, targetTerrain)
    ? 0
    : Math.max(0, ...targetTerrain.map(foliageLevel));
  const smokeModifier = isTargetAboveSmoke(target)
    ? 0
    : Math.max(0, ...targetTerrain.map(targetSmokeModifier));
  const has = (type: TerrainType) =>
    targetTerrain.some((feature) => feature.type === type);
  const industrialModifier =
    has(TerrainType.HeavyIndustrial) &&
    !isTargetAboveStructures(targetTerrain, target)
      ? HEAVY_INDUSTRY_MODIFIER
      : 0;
  const fieldModifier =
    has(TerrainType.PlantedField) && isInfantryTarget(target) ? 1 : 0;
  const value =
    woodsModifier + smokeModifier + industrialModifier + fieldModifier;
  if (value <= 0) return null;

  const places = [
    ...(woodsModifier + smokeModifier > 0
      ? [
          describeWoodsAndSmoke(
            woodsModifier,
            smokeModifier,
            has(TerrainType.Jungle),
          ),
        ]
      : []),
    ...(industrialModifier > 0 ? [HEAVY_INDUSTRY] : []),
    ...(fieldModifier > 0 ? ['planted fields'] : []),
  ];
  return targetTerrainDetail(value, places);
}

function targetTerrainDetail(
  value: number,
  places: readonly string[],
): IToHitModifierDetail {
  return {
    name: 'Target Terrain',
    value,
    source: 'terrain',
    description: `Target in ${places.join(' and ')}: +${value}`,
  };
}

/**
 * What a hex adds to a shot at the hex itself or its building: 1 for a heavy
 * industrial zone. Its woods, smoke and fields help units only (MegaMek
 * 48fcb2f64 Compute.java:3218-3230, 3309-3325).
 */
export function calculateHexTargetTerrainModifier(
  hex: Pick<IHex, 'terrain'> | undefined,
): IToHitModifierDetail | null {
  return terrainFeaturesFromString(hex?.terrain ?? '').some(
    ({ type }) => type === TerrainType.HeavyIndustrial,
  )
    ? targetTerrainDetail(HEAVY_INDUSTRY_MODIFIER, [HEAVY_INDUSTRY])
    : null;
}

/** Platoons and battle armor (`Infantry` in MegaMek, BattleArmor.java:69). */
function isInfantryTarget(
  target: TargetTerrainUnitContext | undefined,
): boolean {
  return (
    infantryKind({
      unitType: target?.unitType,
      combatStateKind: target?.combatState?.kind,
    }) !== undefined
  );
}

/**
 * What the hex a low strafing run comes from adds: its woods and smoke only
 * (MegaMek 48fcb2f64 Compute.java:3339-3405, `getStrafingTerrainModifier`).
 */
export function calculateStrafingTerrainModifier(
  hex: Pick<IHex, 'terrain'> | undefined,
): number {
  const terrain = terrainFeaturesFromString(hex?.terrain ?? '');
  return (
    Math.max(0, ...terrain.map(foliageLevel)) +
    Math.max(0, ...terrain.map(targetSmokeModifier))
  );
}

export function calculateTargetTerrainModifierFromHex(
  hex: Pick<IHex, 'terrain'> | undefined,
  target?: TargetTerrainUnitContext,
): IToHitModifierDetail | null {
  return calculateTargetTerrainModifier(
    terrainFeaturesFromString(hex?.terrain ?? ''),
    target,
  );
}

export function getTerrainToHitModifier(
  targetTerrain: readonly ITerrainFeature[],
  interveningTerrain: readonly (readonly ITerrainFeature[])[],
): number {
  let modifier = 0;

  for (const hexFeatures of interveningTerrain) {
    for (const feature of hexFeatures) {
      modifier += TERRAIN_PROPERTIES[feature.type].toHitInterveningModifier;
    }
  }

  const [firstFeature, ...otherFeatures] = targetTerrain;
  if (firstFeature) {
    let targetModifier =
      TERRAIN_PROPERTIES[firstFeature.type].toHitTargetInModifier;
    for (const feature of otherFeatures) {
      const featureModifier =
        TERRAIN_PROPERTIES[feature.type].toHitTargetInModifier;
      if (featureModifier > targetModifier) {
        targetModifier = featureModifier;
      }
    }
    modifier += targetModifier;
  }

  return modifier;
}

function formatTerrainName(terrain: string): string {
  return terrain.replace(/_/g, ' ');
}

/**
 * Enhanced imaging leaves 1 of each hex of woods, jungle or smoke, in the
 * target's hex and on the way (Compute.java:3262-3290,
 * LosEffects.java:1116-1140). `abilities` must be the shooter's.
 */
export function calculateEnhancedImagingTerrainModifier({
  abilities,
  neuralInterfaceActive,
  targetTerrain,
  target,
  interveningEffects,
}: {
  readonly abilities: readonly string[];
  readonly neuralInterfaceActive?: boolean;
  readonly targetTerrain: readonly ITerrainFeature[];
  readonly target?: TargetTerrainUnitContext;
  readonly interveningEffects: readonly IInterveningTerrainModifierInput[];
}): IToHitModifierDetail | null {
  if (!hasRepresentedActiveEI(abilities, neuralInterfaceActive)) return null;

  const heavy = (modifierOf: (feature: ITerrainFeature) => number) =>
    Math.max(0, ...targetTerrain.map((feature) => modifierOf(feature) - 1));
  const inTargetHex =
    (isTargetAboveWoods(target, targetTerrain) ? 0 : heavy(foliageLevel)) +
    (isTargetAboveSmoke(target) ? 0 : heavy(targetSmokeModifier));
  const onTheWay = interveningEffects.filter(
    ({ terrain, modifier }) =>
      modifier >= 2 &&
      (isFoliageType(terrain) || terrain === TerrainType.Smoke),
  ).length;
  const reduction = inTargetHex + onTheWay;
  if (reduction === 0) return null;

  return {
    name: 'Enhanced Imaging',
    value: -reduction,
    source: 'spa',
    description: `Enhanced Imaging: -${reduction} for woods and smoke`,
  };
}

export function calculateInterveningTerrainModifier(
  effects: readonly IInterveningTerrainModifierInput[],
): IToHitModifierDetail | null {
  const value = effects.reduce((total, effect) => total + effect.modifier, 0);
  if (value <= 0) return null;

  const [only] = effects;
  const description =
    effects.length === 1 && only
      ? `Firing through ${formatTerrainName(only.terrain)}: +${value}`
      : `Firing through ${effects.length} intervening terrain hexes: +${value}`;

  return {
    name: 'Intervening Terrain',
    value,
    source: 'terrain',
    description,
  };
}
