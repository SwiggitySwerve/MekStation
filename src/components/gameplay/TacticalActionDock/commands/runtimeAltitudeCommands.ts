import { runtimeStateUnavailableReason } from '@/lib/battle-session/planning/runtimeMovementStateAvailability';
import {
  GamePhase,
  type ITacticalCommand,
  type ITacticalCommandContext,
} from '@/types/gameplay';
import {
  altitudeControl,
  altitudeOrder,
  type AltitudeDirection,
  type IAltitudeSubject,
} from '@/utils/gameplay/movement/altitudeOrder';

export function buildRuntimeAltitudeCommands(
  ctx: ITacticalCommandContext | undefined,
): readonly ITacticalCommand[] {
  return ctx && altitudeControl(altitudeSubject(ctx))
    ? RuntimeAltitudeControlCommands
    : [];
}

function altitudeSubject(ctx: ITacticalCommandContext): IAltitudeSubject {
  return {
    vehicleMotionType: ctx.activeUnitVehicleMotionType,
    vehicleAltitude: ctx.activeUnitVehicleAltitude,
    protoGlider: ctx.activeUnitProtoGlider,
    protoAltitude: ctx.activeUnitProtoAltitude,
    conversionMode: ctx.activeUnitConversionMode,
    lamAirMekAltitude: ctx.activeUnitLamAirMekAltitude,
    infantryAltitude: ctx.activeUnitInfantryAltitude,
    altitudeMpSpent: ctx.activeUnitAltitudeMpSpent,
    landingHexFull: ctx.activeUnitLandingHexFull,
    capability: ctx.movementCapability,
    terrain: ctx.activeUnitTerrain,
    elevation: ctx.activeUnitElevation,
    componentDamage: ctx.activeUnitComponentDamage,
    gyroType: ctx.activeUnitGyroType,
    destroyedLocations: ctx.activeUnitDestroyedLocations,
    optionalRules: ctx.optionalRules,
  };
}

function altitudeControlUnavailableReason(
  ctx: ITacticalCommandContext,
): string | null {
  const unavailable = runtimeStateUnavailableReason(ctx);
  if (unavailable) return unavailable;
  if (!altitudeControl(altitudeSubject(ctx))) {
    return 'Unit has no represented VTOL/WiGE altitude controls.';
  }
  if (ctx.activeUnitHasPlannedMovement) {
    return 'Clear the current movement preview before changing altitude.';
  }
  return null;
}

function altitudeCommand(
  id: string,
  label: string,
  direction: AltitudeDirection,
): ITacticalCommand {
  return {
    id,
    category: 'movement',
    label,
    phaseConstraints: [GamePhase.Movement],
    requiresConfirmation: false,
    undoable: true,
    availability(ctx) {
      const unavailable = altitudeControlUnavailableReason(ctx);
      if (unavailable) return { available: false, reason: unavailable };
      const order = altitudeOrder(altitudeSubject(ctx), direction);
      return 'reason' in order
        ? { available: false, reason: order.reason }
        : { available: true };
    },
    commit(ctx) {
      const order = altitudeOrder(altitudeSubject(ctx), direction);
      return {
        actionId: 'runtime-movement-state',
        payload:
          'patch' in order
            ? order.patch
            : { source: 'altitude_control_action' },
      };
    },
  };
}

const RuntimeAltitudeControlCommands: readonly ITacticalCommand[] = [
  altitudeCommand('movement.altitudeUp', 'Climb', 'up'),
  altitudeCommand('movement.altitudeDown', 'Descend', 'down'),
];
