import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_VTOL_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_WIGE_GROUND_MOVEMENT_BLOCKED_REASON,
  DESTROYED_GYRO_NON_TRACKED_MOVEMENT_BLOCKED_REASON,
  resolveRuntimeMovementCapability,
  runtimeMovementAltitudeControlContext,
  runtimeMovementProjectionBlockedReason,
  runtimeUnitHeightForMovement,
} from '@/utils/gameplay/movement/runtimeCapability';
import { createProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

export function unitState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id: 'unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

/** A walking 4/6 LAM with the given jump MP. */
export function lamCapability(jumpMP: number): IMovementCapability {
  return {
    walkMP: 4,
    runMP: 6,
    jumpMP,
    movementMode: 'walk',
    unitHeight: 1,
    unitHeightProfile: { kind: 'lam', standingHeight: 1 },
  };
}

/** An airborne aerospace state at altitude 1 with the given velocity. */
export function lamAeroState(
  velocity: number,
): NonNullable<IUnitGameState['combatState']> {
  return {
    kind: 'aero',
    state: createAerospaceCombatState({
      maxSI: 3,
      armorByArc: { nose: 1, leftWing: 1, rightWing: 1, aft: 1 },
      heatSinks: 10,
      fuelPoints: 20,
      safeThrust: 5,
      maxThrust: 8,
      altitude: 1,
      currentVelocity: velocity,
      nextVelocity: velocity,
      airborneState: 'airborne',
    }),
  };
}

export {
  AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_VTOL_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_WIGE_GROUND_MOVEMENT_BLOCKED_REASON,
  DESTROYED_GYRO_NON_TRACKED_MOVEMENT_BLOCKED_REASON,
  Facing,
  GameSide,
  GroundMotionType,
  LockState,
  MovementType,
  ProtoChassis,
  createAerospaceCombatState,
  createProtoMechCombatState,
  createVehicleCombatState,
  resolveRuntimeMovementCapability,
  runtimeMovementAltitudeControlContext,
  runtimeMovementProjectionBlockedReason,
  runtimeUnitHeightForMovement,
};

export type { IMovementCapability, IUnitGameState };
