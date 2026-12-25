/**
 * Single pure gameplay owner for resolving damageable partial-cover providers
 * and computing `TerrainChanged` payloads when covered leg hits are absorbed.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `megamek/src/megamek/common/LosEffects.java:245,1526-1534,1578,1771-1809`
 * - `megamek/src/megamek/common/actions/WeaponAttackAction.java:783-804`
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:699-710`
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:241-281`
 * - `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1607-1656,1668-1692`
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:29027-29075`
 */

import type {
  IHex,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  ITerrainFeature,
} from '@/types/gameplay';
import type {
  ILOSCalculationOptions,
  ILOSDamageableCoverProvider,
  ILOSResult,
} from '@/utils/gameplay/lineOfSight';
import type { ITargetCoverOptions } from '@/utils/gameplay/terrainCover';

import { TERRAIN_PROPERTIES, TerrainType } from '@/types/gameplay';
import {
  coordToKey,
  hexDistance,
  hexEquals,
  hexLine,
} from '@/utils/gameplay/hexMath';
import {
  calculateLOS,
  occupiedLosEndpoint,
} from '@/utils/gameplay/lineOfSight';
import {
  hexLineWithPerpendicularNudge,
  interveningHexesForLine,
  isDividedLosBearing,
} from '@/utils/gameplay/lineOfSight.geometry';
import {
  coveringDropShip,
  GROUNDED_DROPSHIP_COVER_HEIGHT,
  damageableBuildingClass,
  getTerrainHeight,
  isFuelTankFeature,
} from '@/utils/gameplay/lineOfSight.terrain';
import {
  findShortTargetBuildingFeature,
  getHexCoverInfo,
  maximumBuildingHeight,
} from '@/utils/gameplay/terrainCover';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

interface IDamageableCoverTerrainChangeInput {
  readonly grid: IHexGrid | undefined;
  readonly provider: ILOSDamageableCoverProvider | undefined;
  readonly attackerId: string;
  readonly damage: number;
}

export interface IResolveTargetDamageableCoverProviderInput {
  readonly grid: IHexGrid | undefined;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly coverOptions: ITargetCoverOptions;
  readonly isIndirect?: boolean;
  readonly directLosResult?: ILOSResult;
  readonly losOptions?: ILOSCalculationOptions;
}

const BUILDING_PROPS = TERRAIN_PROPERTIES[TerrainType.Building];

function coverProviderMatchesFeature(
  provider: ILOSDamageableCoverProvider,
  feature: ITerrainFeature,
  hexElevation: number,
): boolean {
  if (provider.kind === 'grounded-dropship') return false;
  if (provider.side !== 'target') return false;
  if (feature.type !== TerrainType.Building) return false;

  const featureHeight = getTerrainHeight(feature, BUILDING_PROPS);
  if (
    featureHeight <= 0 ||
    featureHeight !== provider.height ||
    hexElevation + featureHeight !== provider.totalElevation
  ) {
    return false;
  }

  if ((provider.kind === 'fuel-tank') !== isFuelTankFeature(feature))
    return false;
  return provider.kind === 'fuel-tank'
    ? provider.fuelTankId === feature.fuelTankId
    : provider.buildingId === feature.buildingId;
}

function isCoordOnDirectLosLine(
  attackerPosition: IHexCoordinate,
  targetPosition: IHexCoordinate,
  coord: IHexCoordinate,
): boolean {
  if (isDividedLosBearing(attackerPosition, targetPosition)) {
    const left = interveningHexesForLine(
      hexLineWithPerpendicularNudge(attackerPosition, targetPosition, 1),
      attackerPosition,
      targetPosition,
    );
    const right = interveningHexesForLine(
      hexLineWithPerpendicularNudge(attackerPosition, targetPosition, -1),
      attackerPosition,
      targetPosition,
    );
    return (
      left.some((hex) => hexEquals(hex, coord)) ||
      right.some((hex) => hexEquals(hex, coord))
    );
  }

  return interveningHexesForLine(
    hexLine(attackerPosition, targetPosition),
    attackerPosition,
    targetPosition,
  ).some((hex) => hexEquals(hex, coord));
}

function shortTargetBuildingProvider(
  targetPosition: IHexCoordinate,
  targetHex: IHex,
): ILOSDamageableCoverProvider | undefined {
  const feature = findShortTargetBuildingFeature(targetHex);
  if (!feature) return undefined;

  const height = getTerrainHeight(feature, BUILDING_PROPS);
  if (height !== 1) return undefined;

  return {
    coord: targetPosition,
    kind: 'building',
    side: 'target',
    terrain: TerrainType.Building,
    height,
    totalElevation: targetHex.elevation + height,
    buildingId: feature.buildingId,
    constructionFactor: feature.constructionFactor,
    buildingClass: damageableBuildingClass(feature, height),
  };
}

/**
 * Identify the provider of an already-absorbed leg hit. A DropShip is a
 * separate unit and can never become a TerrainChanged payload. A supplied
 * sight result alone cannot establish that it still occupies this hex.
 */
export function resolveTargetDamageableCoverProvider(
  options: IResolveTargetDamageableCoverProviderInput,
): ILOSDamageableCoverProvider | undefined {
  const { attackerPosition, coverOptions, grid, targetPosition } = options;
  if (!grid) return undefined;

  const attackerHex = grid.hexes.get(coordToKey(attackerPosition));
  const targetHex = grid.hexes.get(coordToKey(targetPosition));
  if (!attackerHex || !targetHex) return undefined;

  // Target-hex cover takes precedence (depth-1 water is non-damageable;
  // level-1 short building is damageable for both direct and indirect fire).
  const targetHexCover = getHexCoverInfo(targetHex, coverOptions);
  if (targetHexCover.partialCover) {
    if (targetHexCover.terrain === TerrainType.Building) {
      return shortTargetBuildingProvider(targetPosition, targetHex);
    }
    return undefined;
  }

  // Indirect fire cannot route damage into adjacent intervening structures
  // (WeaponHandler.java:1679-1683).
  if (options.isIndirect === true) return undefined;
  if (coverOptions.horizontalCoverEligible === false) return undefined;
  const directLos =
    options.directLosResult ??
    calculateLOS(
      attackerPosition,
      targetPosition,
      grid,
      undefined,
      undefined,
      options.losOptions,
    );
  if (!directLos.hasLOS) return undefined;

  // LosEffects.java:497-520,560-576. Check the chosen firing hex against
  // current occupancy before accepting a supplied line from another origin.
  const origin = directLos.lineOrigin ?? attackerPosition;
  const attacker = occupiedLosEndpoint(
    options.losOptions ?? {},
    options.losOptions?.attackerId,
    attackerPosition,
  );
  if (
    directLos.lineOrigin &&
    !attacker?.footprint?.some((hex) => hexEquals(hex, origin))
  )
    return undefined;
  if (hexDistance(origin, targetPosition) < 2) return undefined;
  const originHex = directLos.lineOrigin
    ? grid.hexes.get(coordToKey(origin))
    : attackerHex;
  const targetAbsHeight = targetHex.elevation + 1;
  if (
    !originHex ||
    originHex.elevation + (attacker?.sightHeight ?? 1) > targetAbsHeight
  )
    return undefined;

  for (const provider of directLos.damageableCoverProviders) {
    if (provider.side !== 'target') continue;
    if (hexDistance(provider.coord, targetPosition) !== 1) continue;
    if (provider.totalElevation !== targetAbsHeight) continue;
    if (
      !directLos.interveningHexes.some((hex) => hexEquals(hex, provider.coord))
    ) {
      continue;
    }
    if (!isCoordOnDirectLosLine(origin, targetPosition, provider.coord)) {
      continue;
    }

    const coverHex = grid.hexes.get(coordToKey(provider.coord));
    if (!coverHex) continue;
    const features = terrainFeaturesFromString(coverHex.terrain);
    const height = maximumBuildingHeight(features);
    if (provider.kind === 'grounded-dropship') {
      const entities = options.losOptions;
      if (
        !entities ||
        !provider.unitId ||
        provider.height !== GROUNDED_DROPSHIP_COVER_HEIGHT ||
        coverHex.elevation + provider.height !== provider.totalElevation
      )
        continue;
      const ship = coveringDropShip(
        { hex: provider.coord, hexData: coverHex, entities },
        height,
      );
      if (ship?.unitId === provider.unitId) return provider;
      continue;
    }
    if (height !== provider.height) continue;

    const matchingFeature = features.find((feature) =>
      coverProviderMatchesFeature(provider, feature, coverHex.elevation),
    );
    if (!matchingFeature) continue;

    return matchingFeature.constructionFactor === provider.constructionFactor
      ? provider
      : {
          ...provider,
          constructionFactor: matchingFeature.constructionFactor,
          buildingClass: damageableBuildingClass(
            matchingFeature,
            provider.height,
          ),
        };
  }

  return undefined;
}

/**
 * Purely compute the `ITerrainChangedPayload` when a covered leg hit damages a
 * represented building or fuel-tank cover provider. Never mutates `grid` and
 * never erases an unknown-strength building whose live `constructionFactor` is
 * missing.
 */
export function computeDamageableCoverTerrainChange(
  options: IDamageableCoverTerrainChangeInput,
): ITerrainChangedPayload | undefined {
  const { attackerId, damage, grid, provider } = options;
  if (!provider || !grid || !Number.isFinite(damage) || damage <= 0) {
    return undefined;
  }
  if (provider.kind === 'grounded-dropship' || provider.side !== 'target') {
    return undefined;
  }

  return reducedConstructionFactor({
    grid,
    coord: provider.coord,
    damage,
    attackerId,
    reason: 'damageable_cover_hit',
    matches: (feature, elevation) =>
      coverProviderMatchesFeature(provider, feature, elevation),
  });
}

/**
 * The change a shot aimed at the building in `coord` makes: the same
 * construction factor rule as a hit its cover absorbs. Fuel tanks are left.
 */
export function computeBuildingDamageTerrainChange(options: {
  readonly grid: IHexGrid;
  readonly coord: IHexCoordinate;
  readonly damage: number;
  readonly attackerId: string;
}): ITerrainChangedPayload | undefined {
  if (!Number.isFinite(options.damage) || options.damage <= 0) return undefined;
  return reducedConstructionFactor({
    ...options,
    reason: 'weapons_fire',
    matches: (feature) =>
      feature.type === TerrainType.Building && !isFuelTankFeature(feature),
  });
}

/** A bridge that can be blown up: the board gives it a construction factor. */
export function isStandingBridge(
  feature: ITerrainFeature,
): feature is ITerrainFeature & { readonly constructionFactor: number } {
  return (
    feature.type === TerrainType.Bridge && (feature.constructionFactor ?? 0) > 0
  );
}

/** A fuel tank that can be blown up. */
export function isStandingFuelTank(feature: ITerrainFeature): boolean {
  return (
    feature.type === TerrainType.Building &&
    isFuelTankFeature(feature) &&
    (feature.constructionFactor ?? 0) > 0
  );
}

/** What a blast does to the building of the hex, or else its bridge or tank. */
export function computeStructureDamageTerrainChange(
  options: Parameters<typeof computeBuildingDamageTerrainChange>[0],
): ITerrainChangedPayload | undefined {
  return (
    computeBuildingDamageTerrainChange(options) ??
    (options.damage > 0
      ? reducedConstructionFactor({
          ...options,
          reason: 'weapons_fire',
          matches: (feature) =>
            isStandingBridge(feature) || isStandingFuelTank(feature),
        })
      : undefined)
  );
}

/**
 * What a building, bridge or fuel tank leaves (Board.java:1660-1678). MegaMek's rubble
 * also tells the class of the building, which only finding a club reads.
 */
export const BUILDING_RUBBLE: ITerrainFeature = {
  type: TerrainType.Rubble,
  level: 1,
};

/** Lower the first matching feature with a known CF; it is rubble at 0. */
function reducedConstructionFactor(options: {
  readonly grid: IHexGrid;
  readonly coord: IHexCoordinate;
  readonly damage: number;
  readonly attackerId: string;
  readonly reason: ITerrainChangedPayload['reason'];
  readonly matches: (feature: ITerrainFeature, elevation: number) => boolean;
}): ITerrainChangedPayload | undefined {
  const { attackerId, coord, damage, grid, matches, reason } = options;
  const hex = grid.hexes.get(coordToKey(coord));
  if (!hex) return undefined;

  let changed = false;
  const nextFeatures = terrainFeaturesFromString(hex.terrain).flatMap(
    (feature) => {
      if (changed || !matches(feature, hex.elevation)) {
        return [feature];
      }

      const currentConstructionFactor = feature.constructionFactor;
      if (
        currentConstructionFactor === undefined ||
        !Number.isFinite(currentConstructionFactor) ||
        currentConstructionFactor <= 0
      ) {
        return [feature];
      }

      changed = true;
      const nextConstructionFactor = Math.max(
        0,
        currentConstructionFactor - damage,
      );
      if (nextConstructionFactor === 0) return [BUILDING_RUBBLE];
      return [{ ...feature, constructionFactor: nextConstructionFactor }];
    },
  );

  if (!changed) return undefined;

  return {
    hex: coord,
    terrain: terrainStringFromFeatures(nextFeatures),
    elevation: hex.elevation,
    previousTerrain: hex.terrain,
    previousElevation: hex.elevation,
    reason,
    sourceUnitId: attackerId,
  };
}
