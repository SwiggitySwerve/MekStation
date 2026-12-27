import type {
  IHexCoordinate,
  IMovementRangeHex,
  IUnitGameState,
} from '@/types/gameplay';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { MovementType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { hexDistance } from '@/utils/gameplay/hexMath';

import {
  isLamAirMekConversionMode,
  normalizeNonNegativeInteger,
  pendingAltitudeControlMovementCost,
} from './altitudeControlAccounting';

const AUTOMATIC_WIGE_LANDING_REASON =
  'MegaMek automatic WiGE landing: unit moved below the minimum airborne distance';

interface IAutomaticWigeLandingOwner {
  readonly kind: 'vehicle' | 'proto' | 'lam';
  readonly minimumDistance: number;
}

interface IAutomaticWigeLandingContext {
  readonly automaticLandingRequired: true;
  readonly automaticLandingReason: string;
  readonly automaticLandingMode: 'wige';
  readonly automaticLandingDistance: number;
  readonly automaticLandingMinimumDistance: number;
}

interface IAutomaticWigeLandingOptions {
  readonly movementMode?: string;
}

/** The owner, when its altitude puts it off the ground. */
function airborneOwner(
  kind: IAutomaticWigeLandingOwner['kind'],
  altitude: number | undefined,
  minimumDistance: number,
): IAutomaticWigeLandingOwner | undefined {
  return normalizeNonNegativeInteger(altitude) > 0
    ? { kind, minimumDistance }
    : undefined;
}

function automaticWigeLandingOwner(
  unit: IUnitGameState,
): IAutomaticWigeLandingOwner | undefined {
  if (
    unit.combatState?.kind === 'vehicle' &&
    unit.combatState.state.motionType === GroundMotionType.WIGE
  ) {
    return airborneOwner('vehicle', unit.combatState.state.altitude, 5);
  }

  if (
    unit.combatState?.kind === 'proto' &&
    unit.combatState.state.chassisType === ProtoChassis.GLIDER
  ) {
    return airborneOwner('proto', unit.combatState.state.altitude, 4);
  }

  if (isLamAirMekConversionMode(unit)) {
    return airborneOwner('lam', unit.lamAirMekAltitude, 5);
  }

  return undefined;
}

function pathHexesMoved(
  origin: IHexCoordinate,
  destination: IHexCoordinate,
  path: readonly IHexCoordinate[] | undefined,
): number {
  if (path && path.length > 1) return path.length - 1;
  return hexDistance(origin, destination);
}

export function automaticWigeLandingContext(
  unit: IUnitGameState,
  movementType: MovementType,
  path: readonly IHexCoordinate[] | undefined,
  destination: IHexCoordinate,
  options: IAutomaticWigeLandingOptions = {},
): IAutomaticWigeLandingContext | undefined {
  const owner = automaticWigeLandingOwner(unit);
  if (!owner) return undefined;
  if (movementType === MovementType.Jump) return undefined;
  if (options.movementMode === 'hover') return undefined;
  if (pendingAltitudeControlMovementCost(unit).stepCount > 0) return undefined;

  const distance =
    normalizeNonNegativeInteger(unit.hexesMovedThisTurn) +
    pathHexesMoved(unit.position, destination, path);
  if (distance >= owner.minimumDistance) return undefined;

  return {
    automaticLandingRequired: true,
    automaticLandingReason: AUTOMATIC_WIGE_LANDING_REASON,
    automaticLandingMode: 'wige',
    automaticLandingDistance: distance,
    automaticLandingMinimumDistance: owner.minimumDistance,
  };
}

export function withAutomaticWigeLandingProjection(
  movementHex: IMovementRangeHex,
  unit: IUnitGameState,
): IMovementRangeHex {
  if (!movementHex.reachable) return movementHex;
  const context = automaticWigeLandingContext(
    unit,
    movementHex.movementType,
    movementHex.path,
    movementHex.hex,
    { movementMode: movementHex.movementMode },
  );
  return context ? { ...movementHex, ...context } : movementHex;
}

export function automaticWigeLandingRuntimePatch(
  unit: IUnitGameState,
  movementType: MovementType,
  path: readonly IHexCoordinate[] | undefined,
  destination: IHexCoordinate,
  options: IAutomaticWigeLandingOptions = {},
): Omit<IRuntimeMovementStateChangedPayload, 'unitId'> | undefined {
  const owner = automaticWigeLandingOwner(unit);
  const context = automaticWigeLandingContext(
    unit,
    movementType,
    path,
    destination,
    options,
  );
  if (!owner || !context) return undefined;

  switch (owner.kind) {
    case 'vehicle':
      return { source: 'automatic_wige_landing', vehicleAltitude: 0 };
    case 'proto':
      return { source: 'automatic_wige_landing', protoAltitude: 0 };
    case 'lam':
      return { source: 'automatic_wige_landing', lamAirMekAltitude: 0 };
  }
}
