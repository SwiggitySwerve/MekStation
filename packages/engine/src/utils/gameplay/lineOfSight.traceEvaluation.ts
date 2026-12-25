import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

import {
  type ITerrainFeature,
  TERRAIN_PROPERTIES,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

import type {
  ILOSInterveningTerrainEffect,
  ILOSResult,
  LOSDensityFamily,
} from './lineOfSight.types';

import { structureBlocksLOS } from './lineOfSight.geometry';
import {
  damageableCoverProviderForFeature,
  damageableCoverProviderForGroundedDropShip,
  getTerrainHeight,
  GROUNDED_DROPSHIP_COVER_HEIGHT,
  interveningLosDensity,
  LOS_DENSITY_LIMITS,
  type ICoveringDropShip,
  coveringDropShip,
  maximumBuildingHeight,
  losDensityFamily,
  sameBuildingHexCount,
  terrainFeatureAffectsLOS,
} from './lineOfSight.terrain';
import {
  blockedResult,
  type ILOSInterveningTraceState,
  type ITraceContext,
} from './lineOfSight.traceState';
import { terrainWaterDepth } from './lineOfSight.water';
import { terrainFeaturesFromString } from './terrainEncoding';

type PendingTerrainEffect = ILOSInterveningTerrainEffect & {
  readonly losDensity: number;
  readonly losDensityFamily: LOSDensityFamily;
};

function structureBlocks(context: ITraceContext, structureTop: number) {
  return structureBlocksLOS({
    structureTop,
    losHeight: context.losHeight,
    tacOpsLosDiagram: context.tacOpsLosDiagram,
    currentDistance: context.currentDistance,
    shooterHeight: context.shooterHeight,
    targetDistance: context.targetDistance,
    targetHeight: context.targetHeight,
  });
}

/** Horizontal cover from the hex next to either endpoint (`LosEffects.java:1770-1793`). */
function recordHorizontalCover(
  context: ITraceContext,
  state: ILOSInterveningTraceState,
  structureTop: number,
): void {
  const { entities, shooterHeight, targetHeight } = context;
  if (
    context.targetDistance === 1 &&
    structureTop === targetHeight &&
    shooterHeight <= targetHeight &&
    entities.targetCanTakePartialCover !== false
  ) {
    state.targetPartialCover = true;
  }
  if (
    context.currentDistance === 1 &&
    structureTop === shooterHeight &&
    shooterHeight >= targetHeight &&
    entities.attackerCanTakePartialCover !== false
  ) {
    state.attackerPartialCover = true;
  }
}

function dropShipCoverProvider(
  context: ITraceContext,
  ship: ICoveringDropShip,
  totalElevation: number,
) {
  return damageableCoverProviderForGroundedDropShip({
    coord: context.hex,
    occupantId: ship.unitId,
    occupant: ship.occupant,
    totalElevation,
    currentDistance: context.currentDistance,
    targetDistance: context.targetDistance,
    shooterHeight: context.shooterHeight,
    targetHeight: context.targetHeight,
  });
}

function pendingTerrainEffect(
  feature: ITerrainFeature,
  context: ITraceContext,
): PendingTerrainEffect | undefined {
  const losDensity = interveningLosDensity(feature);
  if (losDensity <= 0) {
    return undefined;
  }

  if (
    !terrainFeatureAffectsLOS({
      feature,
      hexElevation: context.hexData.elevation,
      losHeight: context.losHeight,
      shooterHeight: context.shooterHeight,
      targetHeight: context.targetHeight,
      currentDistance: context.currentDistance,
      targetDistance: context.targetDistance,
      tacOpsLosDiagram: context.tacOpsLosDiagram,
    })
  ) {
    return undefined;
  }

  return {
    coord: context.hex,
    terrain: feature.type,
    modifier: losDensity,
    losDensity,
    losDensityFamily: losDensityFamily(feature),
  };
}

function directTerrainBlocker(
  feature: ITerrainFeature,
  context: ITraceContext,
  state: ILOSInterveningTraceState,
  dropShipFillsHex: boolean,
): TerrainType | undefined {
  const props = TERRAIN_PROPERTIES[feature.type];
  if (!props?.blocksLOS) {
    return undefined;
  }

  if (feature.type === TerrainType.Building) {
    // The ship already stands for every lower structure in this hex.
    if (dropShipFillsHex) return undefined;
    const terrainHeight = getTerrainHeight(feature, props);
    const blockingHeight = context.hexData.elevation + terrainHeight;
    if (structureBlocks(context, blockingHeight)) return feature.type;
    const damageableCoverProvider = damageableCoverProviderForFeature({
      coord: context.hex,
      feature,
      height: terrainHeight,
      totalElevation: blockingHeight,
      currentDistance: context.currentDistance,
      targetDistance: context.targetDistance,
      shooterHeight: context.shooterHeight,
      targetHeight: context.targetHeight,
    });
    if (damageableCoverProvider !== undefined) {
      state.damageableCoverProviders.push(damageableCoverProvider);
    }
    return undefined;
  }

  const blockingHeight =
    context.hexData.elevation + getTerrainHeight(feature, props);
  return blockingHeight > context.losHeight ? feature.type : undefined;
}

function inspectFeature(options: {
  readonly feature: ITerrainFeature;
  readonly context: ITraceContext;
  readonly state: ILOSInterveningTraceState;
  readonly pendingEffects: PendingTerrainEffect[];
  readonly dropShipFillsHex: boolean;
}): TerrainType | undefined {
  const { context, dropShipFillsHex, feature, pendingEffects, state } = options;
  if (!TERRAIN_PROPERTIES[feature.type]) {
    return undefined;
  }

  const sameBuildingHexesForFeature = sameBuildingHexCount(
    feature,
    context.sameBuildingContext,
  );
  state.sameBuildingHexes += sameBuildingHexesForFeature;
  if (state.sameBuildingHexes > 2) {
    return feature.type;
  }
  if (sameBuildingHexesForFeature > 0) {
    return undefined;
  }

  if (interveningLosDensity(feature) > 0) {
    const terrainEffect = pendingTerrainEffect(feature, context);
    if (terrainEffect !== undefined) {
      pendingEffects.push(terrainEffect);
    }
    return undefined;
  }

  return directTerrainBlocker(feature, context, state, dropShipFillsHex);
}

function applyPendingTerrainEffect(
  terrainEffect: PendingTerrainEffect,
  state: ILOSInterveningTraceState,
): ILOSInterveningTerrainEffect {
  let modifier = terrainEffect.modifier;
  switch (terrainEffect.losDensityFamily) {
    case 'heavy-industrial':
      state.cumulativeHeavyIndustrial += 1;
      break;
    case 'planted-field':
      state.cumulativePlantedFields += 1;
      modifier = state.cumulativePlantedFields % 2 === 0 ? 1 : 0;
      break;
    case 'woods-smoke':
      state.cumulativeWoodsSmokeLosDensity += terrainEffect.losDensity;
      break;
  }

  return {
    coord: terrainEffect.coord,
    terrain: terrainEffect.terrain,
    modifier,
  };
}

function terrainDensityBlocks(state: ILOSInterveningTraceState): boolean {
  return (
    state.cumulativeWoodsSmokeLosDensity > LOS_DENSITY_LIMITS['woods-smoke'] ||
    state.cumulativeHeavyIndustrial > LOS_DENSITY_LIMITS['heavy-industrial'] ||
    state.cumulativePlantedFields > LOS_DENSITY_LIMITS['planted-field']
  );
}

function densityTerrainBlocker(
  pendingEffects: readonly PendingTerrainEffect[],
  state: ILOSInterveningTraceState,
): TerrainType | undefined {
  for (const terrainEffect of pendingEffects) {
    state.interveningTerrainEffects.push(
      applyPendingTerrainEffect(terrainEffect, state),
    );

    if (terrainDensityBlocks(state)) {
      return terrainEffect.terrain;
    }
  }

  return undefined;
}

function elevationBlocker(context: ITraceContext): number | undefined {
  const underwaterCombat =
    context.fromWater.state === 'underwater' ||
    context.toWater.state === 'underwater';
  const waterCarriesUnderwaterSightline =
    underwaterCombat && terrainWaterDepth(context.hexData.terrain) >= 1;

  // LosEffects.java:1577-1595 (48fcb2f64) treats a bare hill as a
  // structure with zero added height for both TW and TacOps LOS1.
  return !waterCarriesUnderwaterSightline &&
    structureBlocks(context, context.hexData.elevation)
    ? context.hexData.elevation
    : undefined;
}

export function evaluateInterveningHex(options: {
  readonly context: ITraceContext;
  readonly state: ILOSInterveningTraceState;
  readonly interveningHexes: readonly IHexCoordinate[];
  readonly minimumWaterDepth: number;
}): ILOSResult | undefined {
  const { context, interveningHexes, minimumWaterDepth, state } = options;
  const blocked = (
    blocker: Omit<
      Parameters<typeof blockedResult>[0],
      'interveningHexes' | 'minimumWaterDepth' | 'state'
    >,
  ) =>
    blockedResult({ ...blocker, interveningHexes, minimumWaterDepth, state });

  const features = terrainFeaturesFromString(context.hexData.terrain);
  const buildingHeight = maximumBuildingHeight(
    features,
    context.sameBuildingContext,
  );
  const dropShip = coveringDropShip(context, buildingHeight);
  const structureTop =
    context.hexData.elevation +
    (dropShip !== undefined ? GROUNDED_DROPSHIP_COVER_HEIGHT : buildingHeight);
  if (dropShip !== undefined && structureBlocks(context, structureTop)) {
    return blocked({ blockedBy: context.hex });
  }

  const pendingEffects: PendingTerrainEffect[] = [];
  for (const feature of features) {
    const blockingTerrain = inspectFeature({
      feature,
      context,
      state,
      pendingEffects,
      dropShipFillsHex: dropShip !== undefined,
    });
    if (blockingTerrain !== undefined) {
      return blocked({ blockedBy: context.hex, blockingTerrain });
    }
  }

  const densityBlocker = densityTerrainBlocker(pendingEffects, state);
  if (densityBlocker !== undefined) {
    return blocked({ blockedBy: context.hex, blockingTerrain: densityBlocker });
  }

  const blockingElevation = elevationBlocker(context);
  if (blockingElevation !== undefined) {
    return blocked({ blockedBy: context.hex, blockingElevation });
  }

  if (dropShip !== undefined) {
    const provider = dropShipCoverProvider(context, dropShip, structureTop);
    if (provider !== undefined) state.damageableCoverProviders.push(provider);
  }
  recordHorizontalCover(context, state, structureTop);
  return undefined;
}
