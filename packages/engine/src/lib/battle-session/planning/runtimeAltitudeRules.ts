import {
  type IRuntimeMovementStateChangedPayload,
  type ITacticalCommandContext,
  TerrainType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { lowestAltitude } from '@/utils/gameplay/vehicleAltitude';

import { lamAirMekLandingControlPatch } from './runtimeAirMekLandingControl';
import { normalizedCommandConversionMode } from './runtimeConversionRules';
import { runtimeStateUnavailableReason } from './runtimeMovementStateAvailability';

/** A VTOL, a WiGE, an AirMek or a glider ProtoMech climbs and descends. */
export function hasVehicleAltitudeControl(
  ctx: ITacticalCommandContext | undefined,
): boolean {
  return (
    ctx?.activeUnitVehicleMotionType === GroundMotionType.VTOL ||
    ctx?.activeUnitVehicleMotionType === GroundMotionType.WIGE ||
    isLamAirMekWigeAltitudeControl(ctx) ||
    isProtoGliderWigeAltitudeControl(ctx)
  );
}

function isLamAirMekWigeAltitudeControl(
  ctx: ITacticalCommandContext | undefined,
): boolean {
  const profile = ctx?.movementCapability?.unitHeightProfile;
  return (
    profile?.kind === 'lam' &&
    normalizedCommandConversionMode(ctx?.activeUnitConversionMode, profile) ===
      'airmek' &&
    ctx?.movementCapability?.movementMode === 'wige'
  );
}

function isProtoGliderWigeAltitudeControl(
  ctx: ITacticalCommandContext | undefined,
): boolean {
  return (
    ctx?.activeUnitProtoGlider === true &&
    ctx.movementCapability?.movementMode === 'wige'
  );
}

function currentVehicleAltitude(ctx: ITacticalCommandContext): number {
  const altitude = isLamAirMekWigeAltitudeControl(ctx)
    ? ctx.activeUnitLamAirMekAltitude
    : isProtoGliderWigeAltitudeControl(ctx)
      ? ctx.activeUnitProtoAltitude
      : ctx.activeUnitVehicleAltitude;
  return altitude === undefined || !Number.isFinite(altitude)
    ? 0
    : Math.max(0, Math.floor(altitude));
}

function activeUnitBaseElevation(ctx: ITacticalCommandContext): number {
  const elevation = ctx.activeUnitElevation;
  return elevation === undefined || !Number.isFinite(elevation)
    ? 0
    : Math.floor(elevation);
}

function activeUnitHeight(ctx: ITacticalCommandContext): number {
  const height = ctx.movementCapability?.unitHeight;
  return height === undefined || !Number.isFinite(height)
    ? 0
    : Math.max(0, Math.floor(height));
}

function maxFeatureLevel(
  ctx: ITacticalCommandContext,
  terrainType: TerrainType,
): number {
  return Math.max(
    0,
    ...terrainFeaturesFromString(ctx.activeUnitTerrain ?? '')
      .filter((feature) => feature.type === terrainType)
      .map((feature) => feature.level),
  );
}

function maxVehicleAltitude(ctx: ITacticalCommandContext): number {
  const baseElevation = activeUnitBaseElevation(ctx);
  const bridgeLevel = maxFeatureLevel(ctx, TerrainType.Bridge);
  const altitude = currentVehicleAltitude(ctx);

  if (isProtoGliderWigeAltitudeControl(ctx)) {
    return 12;
  }

  if (isLamAirMekWigeAltitudeControl(ctx)) {
    return 25;
  }

  if (ctx.activeUnitVehicleMotionType === GroundMotionType.VTOL) {
    if (bridgeLevel > 0 && altitude < bridgeLevel) {
      return Math.max(0, bridgeLevel - activeUnitHeight(ctx) - 1);
    }
    return 50;
  }

  if (ctx.activeUnitVehicleMotionType === GroundMotionType.WIGE) {
    const buildingLevel = maxFeatureLevel(ctx, TerrainType.Building);
    if (buildingLevel > 0) {
      return Math.max(
        0,
        Math.max(baseElevation, buildingLevel) + 1 - baseElevation,
      );
    }
    return 1;
  }

  return 0;
}

function climbClearanceBlockedReason(
  ctx: ITacticalCommandContext,
): string | null {
  const altitude = currentVehicleAltitude(ctx);
  if (
    ctx.activeUnitVehicleMotionType !== GroundMotionType.VTOL ||
    altitude < maxVehicleAltitude(ctx)
  ) {
    return null;
  }

  const bridgeLevel = maxFeatureLevel(ctx, TerrainType.Bridge);
  if (bridgeLevel > 0 && altitude < bridgeLevel) {
    return `Bridge clearance blocks climbing from altitude ${altitude}.`;
  }

  return null;
}

function minVehicleAltitude(ctx: ITacticalCommandContext): number {
  return lowestAltitude(
    terrainFeaturesFromString(ctx.activeUnitTerrain ?? ''),
    currentVehicleAltitude(ctx),
    isLamAirMekWigeAltitudeControl(ctx),
  );
}

function altitudeControlUnavailableReason(
  ctx: ITacticalCommandContext,
): string | null {
  const unavailable = runtimeStateUnavailableReason(ctx);
  if (unavailable) return unavailable;
  if (!hasVehicleAltitudeControl(ctx)) {
    return 'Unit has no represented VTOL/WiGE altitude controls.';
  }
  if (ctx.activeUnitHasPlannedMovement) {
    return 'Clear the current movement preview before changing altitude.';
  }
  return null;
}

function altitudeControlAltitudePatch(
  ctx: ITacticalCommandContext,
  altitude: number,
):
  | { readonly lamAirMekAltitude: number }
  | { readonly protoAltitude: number }
  | { readonly vehicleAltitude: number } {
  if (isLamAirMekWigeAltitudeControl(ctx)) {
    return { lamAirMekAltitude: altitude };
  }
  if (isProtoGliderWigeAltitudeControl(ctx)) {
    return { protoAltitude: altitude };
  }
  return { vehicleAltitude: altitude };
}

/** Why the unit may not climb one level now, or null. */
export function climbUnavailableReason(
  ctx: ITacticalCommandContext,
): string | null {
  const unavailable = altitudeControlUnavailableReason(ctx);
  if (unavailable) return unavailable;
  const maxAltitude = maxVehicleAltitude(ctx);
  if (currentVehicleAltitude(ctx) < maxAltitude) return null;
  return (
    climbClearanceBlockedReason(ctx) ??
    `Altitude controls are already at maximum altitude ${maxAltitude}.`
  );
}

/** Why the unit may not descend one level now, or null. */
export function descendUnavailableReason(
  ctx: ITacticalCommandContext,
): string | null {
  const unavailable = altitudeControlUnavailableReason(ctx);
  if (unavailable) return unavailable;
  const altitude = currentVehicleAltitude(ctx);
  const minAltitude = minVehicleAltitude(ctx);
  if (altitude <= 0 && minAltitude <= 0)
    return 'Altitude controls are already at altitude 0.';
  return altitude <= minAltitude
    ? `Altitude controls cannot descend below altitude ${minAltitude} over this terrain.`
    : null;
}

/** What climbing or descending one level records; each costs 1 MP. */
export function altitudeChange(
  ctx: ITacticalCommandContext,
  step: 1 | -1,
): Omit<IRuntimeMovementStateChangedPayload, 'unitId'> {
  const current = currentVehicleAltitude(ctx);
  const next = current + step;
  return {
    source: 'altitude_control_action',
    ...altitudeControlAltitudePatch(ctx, next),
    ...lamAirMekLandingControlPatch(ctx, current, next),
    altitudeControlStepCount: 1,
    altitudeControlMpCost: 1,
  };
}
