/**
 * The one-level Climb and Descend order: which unit may give it, when the
 * engine accepts it and what it records. The screen's buttons, the player's
 * battle and the hosted battle all ask here. It checks orders only; recorded
 * events replay as written.
 */
import type {
  IGameSession,
  IHexGrid,
  IMovementCapability,
  IRuntimeMovementStateChangedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { normalizedCommandConversionMode } from '@/lib/battle-session/planning/runtimeConversionRules';
import { GamePhase, TerrainType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { lostLocations } from '@/utils/gameplay/legDamage';
import { recordedAltitude } from '@/utils/gameplay/physicalAttacks/unitState';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { lowestAltitude } from '@/utils/gameplay/vehicleAltitude';

import {
  lamAirMekLandingControlPatch,
  type ILandingDamage,
} from './airMekLandingControl';
import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import { movementDeclarationLockInvalidState } from './declarationEligibility';
import { gridForForcedMovement } from './occupancy';
import { squadAltitude } from './squadFlight';

export type AltitudeDirection = 'up' | 'down';

type AltitudePatch = Omit<IRuntimeMovementStateChangedPayload, 'unitId'>;

/** What the order reads of the unit and its hex. */
export interface IAltitudeSubject extends ILandingDamage {
  readonly vehicleMotionType?: GroundMotionType;
  readonly vehicleAltitude?: number;
  readonly protoGlider?: boolean;
  readonly protoAltitude?: number;
  readonly conversionMode?: IUnitGameState['conversionMode'];
  readonly lamAirMekAltitude?: number;
  /** Set for a squad or platoon that may land: 0 landed, 1 flying. */
  readonly infantryAltitude?: number;
  /** MP its altitude orders and a change of mode have cost this turn. */
  readonly altitudeMpSpent?: number;
  /** Too many units stand on the ground of the hex it is above. */
  readonly landingHexFull?: boolean;
  readonly capability?: IMovementCapability | null;
  readonly terrain?: string;
  readonly elevation?: number;
}

type AltitudeControl = 'airmek' | 'glider' | 'vtol' | 'wige' | 'infantry';

/** The altitude controls the unit has, if any. */
export function altitudeControl(
  subject: IAltitudeSubject,
): AltitudeControl | undefined {
  const { capability } = subject;
  const profile = capability?.unitHeightProfile;
  if (
    profile?.kind === 'lam' &&
    normalizedCommandConversionMode(subject.conversionMode, profile) ===
      'airmek' &&
    capability?.movementMode === 'wige'
  ) {
    return 'airmek';
  }
  if (subject.protoGlider === true && capability?.movementMode === 'wige') {
    return 'glider';
  }
  if (subject.vehicleMotionType === GroundMotionType.VTOL) return 'vtol';
  if (subject.vehicleMotionType === GroundMotionType.WIGE) return 'wige';
  return subject.infantryAltitude === undefined ? undefined : 'infantry';
}

function whole(value: number | undefined): number {
  return value === undefined || !Number.isFinite(value) ? 0 : Math.floor(value);
}

function currentAltitude(
  subject: IAltitudeSubject,
  control: AltitudeControl,
): number {
  const altitude = {
    airmek: subject.lamAirMekAltitude,
    glider: subject.protoAltitude,
    vtol: subject.vehicleAltitude,
    wige: subject.vehicleAltitude,
    infantry: subject.infantryAltitude,
  }[control];
  return Math.max(0, whole(altitude));
}

function featureLevel(subject: IAltitudeSubject, type: TerrainType): number {
  return Math.max(
    0,
    ...terrainFeaturesFromString(subject.terrain ?? '')
      .filter((feature) => feature.type === type)
      .map((feature) => feature.level),
  );
}

/** How high the unit may go in its hex (Entity.canGoUp). */
function ceiling(
  subject: IAltitudeSubject,
  control: AltitudeControl,
  altitude: number,
): number {
  if (control === 'glider') return 12;
  if (control === 'airmek') return 25;
  if (control === 'wige') {
    const building = featureLevel(subject, TerrainType.Building);
    const base = whole(subject.elevation);
    return building > 0 ? Math.max(0, Math.max(base, building) + 1 - base) : 1;
  }
  const bridge = featureLevel(subject, TerrainType.Bridge);
  const height = Math.max(0, whole(subject.capability?.unitHeight));
  const vtol =
    bridge > 0 && altitude < bridge ? Math.max(0, bridge - height - 1) : 50;
  // A squad is landed or flying, nothing higher.
  return control === 'infantry' ? Math.min(1, vtol) : vtol;
}

/** The order's patch, or why it is refused. */
export function altitudeOrder(
  subject: IAltitudeSubject,
  direction: AltitudeDirection,
): { readonly reason: string } | { readonly patch: AltitudePatch } {
  const control = altitudeControl(subject);
  if (!control) {
    return { reason: 'Unit has no represented VTOL/WiGE altitude controls.' };
  }
  // Each level costs 1 MP of its run or flank MP.
  if (whole(subject.altitudeMpSpent) >= (subject.capability?.runMP ?? 0)) {
    return { reason: 'No MP is left to change altitude.' };
  }
  const altitude = currentAltitude(subject, control);
  if (direction === 'up') {
    const max = ceiling(subject, control, altitude);
    if (altitude >= max) {
      return {
        reason:
          control === 'vtol' &&
          altitude < featureLevel(subject, TerrainType.Bridge)
            ? `Bridge clearance blocks climbing from altitude ${altitude}.`
            : `Altitude controls are already at maximum altitude ${max}.`,
      };
    }
  } else {
    const min = lowestAltitude(
      terrainFeaturesFromString(subject.terrain ?? ''),
      altitude,
      control === 'airmek',
    );
    if (altitude <= 0 && min <= 0) {
      return { reason: 'Altitude controls are already at altitude 0.' };
    }
    if (altitude <= min) {
      return {
        // No landing on woods or water (Entity.java:3037-3083).
        reason:
          control === 'infantry'
            ? 'The squad cannot land in this hex.'
            : `Altitude controls cannot descend below altitude ${min} over this terrain.`,
      };
    }
  }
  const next = altitude + (direction === 'up' ? 1 : -1);
  if (next === 0 && subject.landingHexFull) {
    return { reason: 'Other units leave no room to land in this hex.' };
  }
  return {
    patch: {
      source: 'altitude_control_action',
      ...(control === 'airmek'
        ? { lamAirMekAltitude: next }
        : control === 'glider'
          ? { protoAltitude: next }
          : { vehicleAltitude: next }),
      ...(control === 'airmek' && direction === 'down' && next === 0
        ? lamAirMekLandingControlPatch(subject, altitude)
        : {}),
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    },
  };
}

/** A squad's altitude, unless it cannot land or clings to another unit. */
export function infantryAltitudeControl(
  unit: IUnitGameState,
  capability: IMovementCapability | null | undefined,
): number | undefined {
  return swarmHostId(unit) === undefined
    ? squadAltitude(unit, capability)
    : undefined;
}

/**
 * Whether a unit one level up would land in a hex that others fill
 * (Compute.java:567-761). The order takes effect at once and the unit may give
 * no other, so it must be able to stay.
 */
export function landingHexFull(
  unit: IUnitGameState,
  units: Readonly<Record<string, IUnitGameState>>,
  grid: IHexGrid,
): boolean {
  const combat = unit.combatState;
  const altitude = recordedAltitude(unit) ?? 1;
  if (altitude !== 1 || combat?.kind === 'aero') return false;
  const landed = {
    ...unit,
    lamAirMekAltitude: unit.lamAirMekAltitude === undefined ? undefined : 0,
    combatState: combat && {
      ...combat,
      state: { ...combat.state, altitude: 0 },
    },
  } as IUnitGameState;
  return (
    gridForForcedMovement(grid, {
      ...units,
      [unit.id]: landed,
    }).stackingViolator(unit.id, unit.position, new Set()) !== undefined
  );
}

function altitudeSubject(
  unit: IUnitGameState,
  units: Readonly<Record<string, IUnitGameState>>,
  capability: IMovementCapability | null | undefined,
  grid: IHexGrid,
  optionalRules: readonly string[] | undefined,
): IAltitudeSubject {
  const combat = unit.combatState;
  const hex = grid.hexes.get(coordToKey(unit.position));
  return {
    vehicleMotionType:
      combat?.kind === 'vehicle' ? combat.state.motionType : undefined,
    vehicleAltitude:
      combat?.kind === 'vehicle' ? combat.state.altitude : undefined,
    protoGlider:
      combat?.kind === 'proto' &&
      combat.state.chassisType === ProtoChassis.GLIDER,
    protoAltitude: combat?.kind === 'proto' ? combat.state.altitude : undefined,
    conversionMode: unit.conversionMode,
    lamAirMekAltitude: unit.lamAirMekAltitude,
    infantryAltitude: infantryAltitudeControl(unit, capability),
    altitudeMpSpent:
      pendingAltitudeControlMovementCost(unit).mpCost +
      (unit.pendingConversionMpCost ?? 0),
    landingHexFull: landingHexFull(unit, units, grid),
    capability,
    terrain: hex?.terrain,
    elevation: hex?.elevation,
    componentDamage: unit.componentDamage,
    gyroType: unit.gyroType,
    destroyedLocations: lostLocations(unit),
    optionalRules,
  };
}

/** What the order records, or undefined when it is refused. */
export function altitudeOrderPatch(
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability | null | undefined,
  unitId: string,
  direction: AltitudeDirection,
): AltitudePatch | undefined {
  const unit = session.currentState.units[unitId];
  if (
    session.currentState.phase !== GamePhase.Movement ||
    !unit ||
    unit.destroyed ||
    movementDeclarationLockInvalidState(unit.lockState)
  ) {
    return undefined;
  }
  const order = altitudeOrder(
    altitudeSubject(
      unit,
      session.currentState.units,
      capability,
      grid,
      session.config.optionalRules,
    ),
    direction,
  );
  return 'patch' in order ? order.patch : undefined;
}

/**
 * The direction of an altitude patch one level from where the unit is, else
 * undefined: an order never states its own altitude or cost.
 */
export function orderedAltitudeDirection(
  unit: IUnitGameState | undefined,
  patch: AltitudePatch,
): AltitudeDirection | undefined {
  const combat = unit?.combatState;
  const [to, from] =
    patch.lamAirMekAltitude !== undefined
      ? [patch.lamAirMekAltitude, unit?.lamAirMekAltitude]
      : patch.protoAltitude !== undefined
        ? [
            patch.protoAltitude,
            combat?.kind === 'proto' ? combat.state.altitude : undefined,
          ]
        : [
            patch.vehicleAltitude,
            combat?.kind === 'vehicle'
              ? combat.state.altitude
              : combat?.kind === 'squad' || combat?.kind === 'platoon'
                ? (combat.state.altitude ?? 1)
                : undefined,
          ];
  if (typeof to !== 'number') return undefined;
  const step = to - whole(from);
  return step === 1 ? 'up' : step === -1 ? 'down' : undefined;
}

/**
 * A movement-state patch as the engine takes it from a screen: an altitude
 * order is checked and rebuilt, any other patch passes. Beast-mounted infantry
 * gets no order to mount or dismount; only older recordings hold one.
 */
export function checkedMovementStatePatch(
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability | null | undefined,
  unitId: string,
  patch: AltitudePatch,
): AltitudePatch | undefined {
  if (patch.source === 'infantry_mount_action') return undefined;
  if (patch.source !== 'altitude_control_action') return patch;
  const direction = orderedAltitudeDirection(
    session.currentState.units[unitId],
    patch,
  );
  return (
    direction &&
    altitudeOrderPatch(session, grid, capability, unitId, direction)
  );
}
