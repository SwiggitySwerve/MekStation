/**
 * Line of Sight Calculation Module
 * Implements BattleTech LOS rules with terrain blocking.
 */

import type {
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type {
  ILOSCalculationOptions,
  ILOSResult,
  ILOSUnitOccupantState,
  IUnitSightLevel,
} from './lineOfSight.types';

import { coordToKey, hexEquals, hexLine } from './hexMath';
import {
  defenderFavorableDividedResult,
  hexLineWithPerpendicularNudge,
  interveningHexesForLine,
  isDividedLosBearing,
  losSeverity,
} from './lineOfSight.geometry';
import {
  getBlockingTerrain,
  occupantStateForHex,
  parseTerrainFeatures,
  sharedEndpointBuildingContext,
} from './lineOfSight.terrain';
import { calculateLOSForInterveningHexes } from './lineOfSight.trace';
import {
  endpointWaterStatus,
  initialMinimumWaterDepth,
  landToUnderwaterBlocked,
  terrainWaterDepth,
} from './lineOfSight.water';
import { depthUnderSurface } from './movement/fallDrop';

export type {
  ILOSCalculationOptions,
  ILOSDamageableCoverProvider,
  ILOSInterveningTerrainEffect,
  ILOSResult,
  ILOSUnitOccupantState,
  LOSDamageableBuildingClass,
  LOSDamageableCoverSide,
} from './lineOfSight.types';
export { getBlockingTerrain, parseTerrainFeatures };

const TAC_OPS_LOS_DIAGRAM_OPTIONAL_RULES = new Set([
  'advanced_combat_tac_ops_los1',
  'advanced-combat-tac-ops-los1',
  'tac_ops_los1',
  'tac-ops-los1',
  'tacops_los1',
  'tacops-los1',
]);

export function lineOfSightOptionsFromOptionalRules(
  optionalRules: readonly string[] | undefined,
): ILOSCalculationOptions {
  if (optionalRules === undefined) {
    return {};
  }

  return {
    tacOpsLosDiagram: optionalRules.some((rule) =>
      TAC_OPS_LOS_DIAGRAM_OPTIONAL_RULES.has(rule.toLowerCase()),
    ),
  };
}

/**
 * Calculate line of sight between two hexes.
 *
 * Implements basic BattleTech LOS rules:
 * - Draws a line from source to target
 * - Checks intervening hexes for blocking terrain
 * - Considers elevation differences, including pure intervening elevation
 *   blockers without a blocking terrain feature
 */
export function calculateLOS(
  from: IHexCoordinate,
  to: IHexCoordinate,
  grid: IHexGrid,
  fromElevation?: number,
  toElevation?: number,
  options: ILOSCalculationOptions = {},
): ILOSResult {
  const attacker = occupiedLosEndpoint(options, options.attackerId, from);
  const target = occupiedLosEndpoint(options, options.targetId, to);
  if (!attacker && !target) {
    return traceLine(from, to, grid, fromElevation, toElevation, options);
  }

  // Each candidate first resolves its own defender-favorable divided line.
  // Across occupied hex pairs, the shooter chooses the best of those lines.
  // MegaMek 48fcb2f64a1b, LosEffects.java:497-520,560-576,624-628.
  let best: ILOSResult | undefined;
  for (const start of attacker?.footprint ?? [from]) {
    for (const end of target?.footprint ?? [to]) {
      const candidate = traceLine(
        start,
        end,
        grid,
        fromElevation,
        toElevation,
        options,
        attacker?.sightHeight,
        target?.sightHeight,
      );
      if (!best?.hasLOS || losSeverity(candidate) < losSeverity(best)) {
        best = {
          ...candidate,
          ...(!hexEquals(start, from) && { lineOrigin: start }),
          ...(!hexEquals(end, to) && { lineTarget: end }),
        };
        if (losSeverity(best) === 0) return best;
      }
    }
  }
  return best ?? traceLine(from, to, grid, fromElevation, toElevation, options);
}

export function occupiedLosEndpoint(
  options: ILOSCalculationOptions,
  unitId: string | undefined,
  position: IHexCoordinate,
): ILOSUnitOccupantState | undefined {
  if (!unitId || !options.occupants) return undefined;
  const occupant = occupantStateForHex(unitId, options.occupants);
  const footprint = occupant?.footprint;
  // An explicit aim point away from the unit stays a hex target.
  const anchor = footprint?.[0];
  return anchor && hexEquals(anchor, position) ? occupant : undefined;
}

/** A grounded DropShip's own height, or the level of the unit named. */
function endpointSight(
  options: ILOSCalculationOptions,
  unitId: string | undefined,
  shipHeight: number | undefined,
): IUnitSightLevel | undefined {
  if (shipHeight !== undefined)
    return { heldLevel: 0, height: shipHeight, hovers: false };
  return unitId === undefined ? undefined : options.unitSight?.(unitId);
}

/** `relHeight()` plus the hex level (LosEffects.java:740-748, 48fcb2f64). */
function topLevel(
  sight: IUnitSightLevel,
  grid: IHexGrid,
  coord: IHexCoordinate,
  hex: IHex | undefined,
): number {
  // Only a hex with water has a bottom below its level.
  const bottom =
    terrainWaterDepth(hex?.terrain ?? '') > 0
      ? depthUnderSurface(grid, coord)
      : 0;
  return (hex?.elevation ?? 0) + (sight.heldLevel ?? -bottom) + sight.height;
}

function traceLine(
  from: IHexCoordinate,
  to: IHexCoordinate,
  grid: IHexGrid,
  fromElevation: number | undefined,
  toElevation: number | undefined,
  options: ILOSCalculationOptions,
  fromHeight?: number,
  toHeight?: number,
): ILOSResult {
  const fromSight = endpointSight(options, options.attackerId, fromHeight);
  const toSight = endpointSight(options, options.targetId, toHeight);
  const lineHexes = hexLine(from, to);
  const interveningHexes = interveningHexesForLine(lineHexes, from, to);
  const fromHex = grid.hexes.get(coordToKey(from));
  const toHex = grid.hexes.get(coordToKey(to));
  const fromBaseElevation = fromHex?.elevation ?? 0;
  const toBaseElevation = toHex?.elevation ?? 0;
  // LosEffects.java:655-664,736-747 at 48fcb2f64 bases the absolute
  // height on this candidate hex, which can differ from the center.
  if (fromSight) fromElevation ??= topLevel(fromSight, grid, from, fromHex);
  if (toSight) toElevation ??= topLevel(toSight, grid, to, toHex);
  const fromWater = {
    ...endpointWaterStatus({
      terrainString: fromHex?.terrain,
      baseElevation: fromBaseElevation,
      losElevation: fromElevation,
    }),
    hovers: fromSight?.hovers,
  };
  const toWater = {
    ...endpointWaterStatus({
      terrainString: toHex?.terrain,
      baseElevation: toBaseElevation,
      losElevation: toElevation,
    }),
    hovers: toSight?.hovers,
  };
  const initialWaterDepth = initialMinimumWaterDepth(fromWater, toWater);

  if (!hexEquals(from, to) && landToUnderwaterBlocked(fromWater, toWater)) {
    const blockedBy = toWater.state === 'underwater' ? to : from;

    return {
      hasLOS: false,
      blockedBy,
      blockingTerrain: TerrainType.Water,
      interveningHexes,
      interveningTerrainEffects: [],
      minimumWaterDepth: initialWaterDepth,
      damageableCoverProviders: [],
    };
  }

  if (interveningHexes.length === 0) {
    return {
      hasLOS: true,
      interveningHexes: [],
      interveningTerrainEffects: [],
      minimumWaterDepth: initialWaterDepth,
      damageableCoverProviders: [],
    };
  }

  const shooterHeight =
    (fromElevation ?? fromBaseElevation + 1) +
    (options.attackerHeightBonus ?? 0);
  const targetHeight = toElevation ?? toBaseElevation + 1;
  const sameBuildingContext = sharedEndpointBuildingContext({
    fromHexTerrain: fromHex?.terrain,
    fromFloor:
      (fromElevation ?? fromBaseElevation + 1) - (fromSight?.height ?? 1),
    toHexTerrain: toHex?.terrain,
    toFloor: (toElevation ?? toBaseElevation + 1) - (toSight?.height ?? 1),
  });

  const sharedOptions = {
    grid,
    shooterHeight,
    targetHeight,
    sameBuildingContext,
    fromWater,
    toWater,
    initialMinimumWaterDepth: initialWaterDepth,
    tacOpsLosDiagram: options.tacOpsLosDiagram ?? true,
    entities: options,
  };

  if (isDividedLosBearing(from, to)) {
    const clockwiseLine = hexLineWithPerpendicularNudge(from, to, 1);
    const counterClockwiseLine = hexLineWithPerpendicularNudge(from, to, -1);
    return defenderFavorableDividedResult(
      calculateLOSForInterveningHexes({
        ...sharedOptions,
        interveningHexes: interveningHexesForLine(clockwiseLine, from, to),
      }),
      calculateLOSForInterveningHexes({
        ...sharedOptions,
        interveningHexes: interveningHexesForLine(
          counterClockwiseLine,
          from,
          to,
        ),
      }),
    );
  }

  return calculateLOSForInterveningHexes({
    ...sharedOptions,
    interveningHexes,
  });
}

function formatTerrainLabel(terrain: TerrainType): string {
  return terrain.replace(/_/g, ' ');
}

function formatTerrainList(terrains: readonly TerrainType[]): string {
  const labels = terrains.map(formatTerrainLabel);
  if (labels.length <= 1) return labels[0] ?? 'terrain';
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
}

function formatElevationLabel(elevation: number): string {
  return elevation >= 0 ? `+${elevation}` : `${elevation}`;
}

function stackedBlockingTerrainLabel(result: ILOSResult): string | undefined {
  const blockedBy = result.blockedBy;
  if (!blockedBy || !result.blockingTerrain) return undefined;

  const stackedTerrains = result.interveningTerrainEffects
    .filter(
      (effect) =>
        hexEquals(effect.coord, blockedBy) &&
        (effect.terrain === TerrainType.LightWoods ||
          effect.terrain === TerrainType.HeavyWoods ||
          effect.terrain === TerrainType.Smoke),
    )
    .map((effect) => effect.terrain);

  const uniqueTerrains = Array.from(new Set(stackedTerrains));
  return uniqueTerrains.length > 1
    ? formatTerrainList(uniqueTerrains)
    : undefined;
}

export function formatLOSBlockedDetails(result: ILOSResult): string {
  const blockedBy = result.blockedBy;
  if (!blockedBy) return 'Line of sight blocked';

  const hexLabel = `(${blockedBy.q}, ${blockedBy.r})`;
  if (result.blockingTerrain) {
    return `Blocked by ${
      stackedBlockingTerrainLabel(result) ??
      formatTerrainLabel(result.blockingTerrain)
    } at ${hexLabel}`;
  }
  if (result.blockingElevation !== undefined) {
    return `Blocked by elevation ${formatElevationLabel(result.blockingElevation)} at ${hexLabel}`;
  }
  return `Line of sight blocked at ${hexLabel}`;
}
