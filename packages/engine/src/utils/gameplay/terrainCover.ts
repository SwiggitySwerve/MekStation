/**
 * terrainCover - derive true partial cover from target hex / LOS terrain.
 *
 * MegaMek separates target-hex woods/smoke to-hit modifiers from true partial
 * cover. This module only answers the latter, so woods/smoke do not trigger
 * partial-cover hit-location behavior.
 */

import type {
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  ITerrainFeature,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import {
  CoverLevel,
  TerrainType,
  TERRAIN_PROPERTIES,
  TokenUnitType,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateLOS, type ILOSResult } from '@/utils/gameplay/lineOfSight';
import { normalizeLosHex } from '@/utils/gameplay/lineOfSight.geometry';
import {
  getTerrainHeight,
  maximumBuildingHeight,
  isFuelTankFeature,
} from '@/utils/gameplay/lineOfSight.terrain';
import { isExplicitQuadVeeVehicleMode } from '@/utils/gameplay/movement/runtimeConversionMode';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';
import {
  isLamUnitType,
  isMekFamilyUnitTypeKey,
  isSuperHeavyMekUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

export interface IHexCoverInfo {
  /** Intervening hex supplying horizontal cover on the selected LOS. */
  readonly providerHex?: IHexCoordinate;
  readonly terrain?: TerrainType;
  readonly coverLevel: CoverLevel;
  readonly partialCover: boolean;
  readonly modifier: number;
  readonly reason?: string;
}

export interface ITargetCoverOptions {
  readonly horizontalCoverEligible?: boolean;
  readonly targetHexWaterCoverEligible?: boolean;
  readonly targetHexBuildingCoverEligible?: boolean;
}

export type TargetCoverUnitStateInput = Partial<
  Pick<
    IUnitGameState,
    | 'unitType'
    | 'combatState'
    | 'prone'
    | 'conversionMode'
    | 'unitHeight'
    | 'isAirborne'
    | 'lamAirMekAltitude'
    | 'unitQuirks'
    | 'hullDown'
  >
>;

// MegaMek 48fcb2f64: PartialCover.java:62-64,83-93, LosEffects.java:717,1771-1780,
// and WeaponAttackAction.java:783-804 gate horizontal, depth-1 water, and
// level-1 short target-hex building partial cover on standing Mek targets only.
// Audit 2026-06-09 C-7: Swamp removed — MegaMek grants no swamp partial cover
// (LosEffects has no swamp cover source; cover comes from intervening
// elevation/buildings and depth-1 water), and the to-hit-resolution spec's
// Partial Cover Modifier list never included swamp.

function terrainTypeForHex(hex: IHex | undefined): TerrainType | undefined {
  return getPrimaryTerrainFeatureFromTerrainTag(hex?.terrain)?.type;
}

function terrainFeaturesForHex(hex: IHex | undefined) {
  return terrainFeaturesFromString(hex?.terrain ?? '');
}

export { maximumBuildingHeight } from './lineOfSight.terrain';

/**
 * Return the target-hex short building feature (Level-1 non-fuel-tank Building)
 * that supplies target-hex partial cover to a standing ground-floor Mech.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * `WeaponAttackAction.java:783-804` (`targetInShortCoverBuilding`:
 * `Terrains.BUILDING` with `targetEntity.relHeight() == BLDG_ELEV`, i.e. 1 for
 * a ground-floor standing Mech).
 */
export function findShortTargetBuildingFeature(
  hex: IHex | undefined,
): ITerrainFeature | undefined {
  if (!hex) return undefined;
  const buildingProps = TERRAIN_PROPERTIES[TerrainType.Building];
  const buildingFeatures = terrainFeaturesForHex(hex).filter(
    (feature) =>
      feature.type === TerrainType.Building && !isFuelTankFeature(feature),
  );
  if (maximumBuildingHeight(buildingFeatures) !== 1) return undefined;

  return buildingFeatures.find(
    (feature) => getTerrainHeight(feature, buildingProps) === 1,
  );
}

function waterDepthForHex(hex: IHex | undefined): number {
  return Math.max(
    0,
    ...terrainFeaturesForHex(hex)
      .filter((feature) => feature.type === TerrainType.Water)
      .map((feature) => feature.level),
  );
}

function formatTerrainName(terrain: TerrainType): string {
  return terrain.replace(/_/g, ' ');
}

function formatHexLabel(hex: IHexCoordinate): string {
  return `(${hex.q}, ${hex.r})`;
}

function formatElevation(elevation: number): string {
  return elevation >= 0 ? `+${elevation}` : `${elevation}`;
}

/**
 * Return whether a hex's terrain grants its occupant partial cover.
 *
 * `IHex.terrain` is a free `string` (forward-compat). An unrecognised or
 * absent terrain value - including the all-clear grid the simulation runner
 * currently builds - yields `false`, so this never throws and never
 * over-reports cover.
 */
export function hexProvidesPartialCover(
  hex: IHex | undefined,
  options: ITargetCoverOptions = {},
): boolean {
  return getHexCoverInfo(hex, options).partialCover;
}

/**
 * Return target-cover metadata for a hex. This is shared by the combat preview
 * projection and the committed attack declaration path.
 */
export function getHexCoverInfo(
  hex: IHex | undefined,
  options: ITargetCoverOptions = {},
): IHexCoverInfo {
  const waterDepth = waterDepthForHex(hex);
  if (waterDepth > 0) {
    const partialWaterCover =
      waterDepth === 1 && options.targetHexWaterCoverEligible !== false;
    if (partialWaterCover) {
      return {
        terrain: TerrainType.Water,
        coverLevel: CoverLevel.Partial,
        partialCover: true,
        modifier: 1,
        reason: 'Target in water partial cover (+1)',
      };
    }
  }

  const targetHexBuildingEligible =
    options.targetHexBuildingCoverEligible ??
    !(
      options.horizontalCoverEligible === false &&
      options.targetHexWaterCoverEligible === false
    );
  const shortBuilding = targetHexBuildingEligible
    ? findShortTargetBuildingFeature(hex)
    : undefined;
  if (shortBuilding) {
    return {
      terrain: TerrainType.Building,
      coverLevel: TERRAIN_PROPERTIES[TerrainType.Building].coverLevel,
      partialCover: true,
      modifier: 1,
      reason: `Target in ${formatTerrainName(TerrainType.Building)} partial cover (+1)`,
    };
  }

  const terrain = terrainTypeForHex(hex);
  if (!terrain) {
    return {
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    };
  }

  return {
    terrain,
    coverLevel: CoverLevel.None,
    partialCover: false,
    modifier: 0,
    reason: undefined,
  };
}

// LosEffects.java:1424-1431,1771-1810 at 48fcb2f64a1b. Reuse the
// selected line, including its split-bearing choice and live occupants.
function horizontalCoverInfoFromLOS(
  grid: IHexGrid,
  attacker: IHexCoordinate,
  target: IHexCoordinate,
  options: ITargetCoverOptions,
  directLosResult?: ILOSResult,
): IHexCoverInfo | null {
  if (options.horizontalCoverEligible === false) return null;
  const sight = directLosResult ?? calculateLOS(attacker, target, grid);
  if (!sight.hasLOS || !sight.targetPartialCover) return null;
  const coord = sight.interveningHexes.at(-1);
  if (!coord) return null;
  const hex = grid.hexes.get(coordToKey(coord));
  if (!hex) return null;
  const provider = sight.damageableCoverProviders.find(
    (p) => p.side === 'target',
  );
  const ship = provider?.kind === 'grounded-dropship';
  const building = provider !== undefined && !ship;
  const obstacle = ship
    ? 'grounded DropShip'
    : building
      ? 'building'
      : `elevation ${formatElevation(hex.elevation)}`;
  return {
    providerHex: normalizeLosHex(coord),
    terrain: building ? TerrainType.Building : undefined,
    coverLevel: CoverLevel.Partial,
    partialCover: true,
    modifier: 1,
    reason: `Target behind ${obstacle} partial cover at ${formatHexLabel(coord)} (+1)`,
  };
}

export function getTargetCoverInfo(
  grid: IHexGrid,
  attacker: IHexCoordinate,
  target: IHexCoordinate,
  options: ITargetCoverOptions = {},
  directLosResult?: ILOSResult,
): IHexCoverInfo {
  const targetHexCover = getHexCoverInfo(
    grid.hexes.get(coordToKey(target)),
    options,
  );
  if (targetHexCover.partialCover) return targetHexCover;
  return (
    horizontalCoverInfoFromLOS(
      grid,
      attacker,
      target,
      options,
      directLosResult,
    ) ?? targetHexCover
  );
}

export function isMekCoverUnitType(unitType: string | undefined): boolean {
  if (unitType === undefined) return true;
  const key = normalizedKey(unitType);
  if (key.length === 0) return true;
  return isMekFamilyUnitTypeKey(key) || isSuperHeavyMekUnitType(key);
}

type CoverTokenInput = Pick<IUnitToken, 'unitType'> &
  Partial<Pick<IUnitToken, 'isProne'>>;

function tokenUsesMekCover(token: CoverTokenInput | undefined): boolean {
  return token?.unitType === TokenUnitType.Mech && token.isProne !== true;
}

export function tokenUsesMekHorizontalCover(
  token: CoverTokenInput | undefined,
): boolean {
  return tokenUsesMekCover(token);
}

export function tokenUsesMekWaterCover(
  token: CoverTokenInput | undefined,
): boolean {
  return tokenUsesMekCover(token);
}

function isLamNonMekConversionMode(unit: TargetCoverUnitStateInput): boolean {
  const mode = unit.conversionMode as string | number | undefined;
  if (mode === 'airmek' || mode === 'airmech' || mode === 'fighter') {
    return true;
  }
  if (
    typeof mode === 'number' &&
    mode > 0 &&
    isLamUnitType(normalizedKey(unit.unitType))
  ) {
    return true;
  }
  return (
    unit.lamAirMekAltitude !== undefined &&
    Number.isFinite(unit.lamAirMekAltitude) &&
    unit.lamAirMekAltitude > 0
  );
}

export function unitUsesMekCover(
  unit: TargetCoverUnitStateInput | undefined,
): boolean {
  if (!unit) return true;
  if (unit.combatState !== undefined) return false;
  // An oversized 'Mech gets no partial cover (LosEffects.java:1143). Hull
  // down is judged from the same cover and still counts.
  if (unit.unitQuirks?.includes('oversized') && unit.hullDown !== true) {
    return false;
  }
  if (!isMekCoverUnitType(unit.unitType)) return false;
  // MegaMek 48fcb2f64: Mek.java:2162-2164 (prone height() == 0),
  // PartialCover.java:59-61,72,90, LosEffects.java:1777 (targetHeight > 0),
  // QuadVee.java:435-440, LandAirMek.java:1136-1141.
  if (unit.prone === true) return false;
  if (unit.isAirborne === true) return false;
  if (
    unit.unitHeight !== undefined &&
    Number.isFinite(unit.unitHeight) &&
    Math.floor(unit.unitHeight) <= 0
  ) {
    return false;
  }
  if (
    isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
    })
  ) {
    return false;
  }
  if (isLamNonMekConversionMode(unit)) return false;
  return true;
}

export function gameUnitUsesMekHorizontalCover(
  unit: Pick<IGameUnit, 'unitType'> | undefined,
): boolean {
  return unitUsesMekCover(unit);
}

export function gameUnitUsesMekWaterCover(
  unit: Pick<IGameUnit, 'unitType'> | undefined,
): boolean {
  return unitUsesMekCover(unit);
}

export function targetCoverOptionsForUnitState(
  unit: TargetCoverUnitStateInput | undefined,
): ITargetCoverOptions {
  const eligible = unitUsesMekCover(unit);
  return {
    horizontalCoverEligible: eligible,
    targetHexWaterCoverEligible: eligible,
  };
}

export function resolveTargetCoverOptions(
  unit: TargetCoverUnitStateInput | undefined,
  token?: CoverTokenInput,
): ITargetCoverOptions & { readonly eligible: boolean } {
  const unitCover = unit ? targetCoverOptionsForUnitState(unit) : undefined;
  const horizontalCoverEligible =
    (unitCover?.horizontalCoverEligible ?? true) &&
    (!token || tokenUsesMekHorizontalCover(token));
  const targetHexWaterCoverEligible =
    (unitCover?.targetHexWaterCoverEligible ?? true) &&
    (!token || tokenUsesMekWaterCover(token));
  const eligible = horizontalCoverEligible || targetHexWaterCoverEligible;
  return {
    horizontalCoverEligible,
    targetHexWaterCoverEligible,
    targetHexBuildingCoverEligible: eligible,
    eligible,
  };
}

/**
 * Return whether a terrain tag grants partial cover OR better (i.e. any
 * cover level other than `None` - partial or full).
 *
 * The AI move scorer's cover term - per `add-ai-terrain-aware-movement`
 * design D5 - rewards a destination hex that offers "partial cover or
 * better", so it needs the partial-OR-full predicate rather than the
 * partial-only `hexProvidesPartialCover`. The argument is the raw
 * `IHex.terrain` string tag; an unrecognised or absent tag yields `false`.
 */
export function terrainTagOffersCover(terrain: string | undefined): boolean {
  const primaryFeature = getPrimaryTerrainFeatureFromTerrainTag(terrain);
  if (!primaryFeature) return false;

  return TERRAIN_PROPERTIES[primaryFeature.type].coverLevel !== CoverLevel.None;
}
