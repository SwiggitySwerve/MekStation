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
  isAirborneGameUnit,
  type AirborneGameUnitInput,
} from '@/utils/gameplay/groundToGround';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { HEAT_THRESHOLDS } from './constants';

const STANDARD_WOODS_FOLIAGE_ELEVATION = 2;
const STANDARD_SMOKE_HEIGHT = 2;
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

function targetWoodsModifier(feature: ITerrainFeature): number {
  if (feature.type === TerrainType.LightWoods) return 1;
  if (feature.type === TerrainType.HeavyWoods) return 2;
  return 0;
}

function formatTargetTerrainDescription(
  woodsModifier: number,
  smokeModifier: number,
  value: number,
): string {
  if (woodsModifier > 0 && smokeModifier > 0) {
    return `Target in woods and smoke: +${value}`;
  }
  if (woodsModifier === 1) return 'Target in light woods: +1';
  if (woodsModifier === 2) return 'Target in heavy woods: +2';
  if (smokeModifier === 1) return 'Target in light smoke: +1';
  return 'Target in heavy smoke: +2';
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

  if (combat?.kind === 'proto') {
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
 * - `isAboveWoods`: `relHeight() + 1 > FOLIAGE_ELEV` (standard 2 per `Board.java:594`)
 *   or `entityTarget.isAirborne()` (`Aero.java:2504`).
 * - `isAboveSmoke`: `relHeight() + 1 > 2` (airborne aero uses effective elevation
 *   well above 2 per `Aero.java:2504`).
 */
function isTargetAboveWoods(
  target: TargetTerrainUnitContext | undefined,
): boolean {
  if (!target) return false;
  if (isAirborneGameUnit(target)) return true;
  return targetTopHeight(target) + 1 > STANDARD_WOODS_FOLIAGE_ELEVATION;
}

function isTargetAboveSmoke(
  target: TargetTerrainUnitContext | undefined,
): boolean {
  if (!target) return false;
  if (isAirborneGameUnit(target)) return true;
  return targetTopHeight(target) + 1 > STANDARD_SMOKE_HEIGHT;
}

export function filterTargetTerrainModifierForTarget(
  modifier: IToHitModifierDetail | null | undefined,
  target: TargetTerrainUnitContext | undefined,
): IToHitModifierDetail | null {
  if (!modifier) return null;
  if (isTargetAboveWoods(target) && isTargetAboveSmoke(target)) {
    return null;
  }
  return modifier;
}

/**
 * MegaMek separates target-hex woods/smoke terrain modifiers from true
 * partial cover. Source pins: `Compute.getTargetTerrainModifier` applies
 * target woods/smoke to-hit modifiers when the target is not above woods/smoke
 * (`48fcb2f64:Compute.java:3218-3295`), while `LosEffects.targetCover` drives
 * partial-cover to-hit and hit-location behavior.
 */
export function calculateTargetTerrainModifier(
  targetTerrain: readonly ITerrainFeature[],
  target?: TargetTerrainUnitContext,
): IToHitModifierDetail | null {
  const woodsModifier = isTargetAboveWoods(target)
    ? 0
    : Math.max(0, ...targetTerrain.map(targetWoodsModifier));
  const smokeModifier = isTargetAboveSmoke(target)
    ? 0
    : Math.max(0, ...targetTerrain.map(targetSmokeModifier));
  const value = woodsModifier + smokeModifier;
  if (value <= 0) return null;

  return {
    name: 'Target Terrain',
    value,
    source: 'terrain',
    description: formatTargetTerrainDescription(
      woodsModifier,
      smokeModifier,
      value,
    ),
  };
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
 * Enhanced imaging takes one off each hex of heavy woods or heavy smoke, in the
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
    targetTerrain.some((feature) => modifierOf(feature) >= 2) ? 1 : 0;
  const inTargetHex =
    (isTargetAboveWoods(target) ? 0 : heavy(targetWoodsModifier)) +
    (isTargetAboveSmoke(target) ? 0 : heavy(targetSmokeModifier));
  const onTheWay = interveningEffects.filter(
    ({ terrain, modifier }) =>
      modifier >= 2 &&
      (terrain === TerrainType.HeavyWoods || terrain === TerrainType.Smoke),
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
