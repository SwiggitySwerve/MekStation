import { PHYSICAL_ATTACK_LIMBS } from '@/types/gameplay/GameSessionAttackEvents';
import {
  GamePhase,
  GameSide,
  type MovementEnhancementActivationKind,
  type IWeaponAttackData,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type Facing,
  type IHexCoordinate,
  Facing as FacingValue,
  MovementType,
} from '@/types/gameplay/HexGridInterfaces';
import {
  isSupportedPhysicalAttackType,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

export {
  buildActivateMovementEnhancementIntent,
  buildConcedeIntent,
  buildDeclareAttackIntent,
  buildDeclareMovementIntent,
  buildDeclarePhysicalIntent,
  buildEjectIntent,
  buildEndPhaseIntent,
  buildGoProneIntent,
  buildChangeAltitudeIntent,
  buildRequestSpotIntent,
  buildStandIntent,
  buildTorsoTwistIntent,
  buildWithdrawIntent,
} from './intentTranslationBuilders';

/**
 * Payload the guest UI sends with a `declareMovement` intent. Mirrors
 * the parameters of `applyMovement` on the host's `InteractiveSession`
 * but expressed as a flat data record so it serializes cleanly through
 * the Yjs channel.
 */
export interface IDeclareMovementIntentPayload {
  readonly unitId: string;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly heatGenerated: number;
  readonly path?: readonly IHexCoordinate[];
  /** The unit walks backwards. */
  readonly backward?: boolean;
  readonly backwardHexes?: readonly number[];
  /** A prone unit turns in its hex and does not get up. */
  readonly stayProne?: boolean;
}

export interface IStandIntentPayload {
  readonly unitId: string;
}

export interface IGoProneIntentPayload {
  readonly unitId: string;
}

export interface IChangeAltitudeIntentPayload {
  readonly unitId: string;
  readonly direction: 'up' | 'down';
}

export interface IActivateMovementEnhancementIntentPayload {
  readonly unitId: string;
  readonly enhancement: MovementEnhancementActivationKind;
}

export interface ITorsoTwistIntentPayload {
  readonly unitId: string;
  readonly secondaryFacing: Facing;
}

/**
 * Payload for a `declareAttack` intent. The host re-derives the actual
 * to-hit modifiers + range bracket from authoritative state at resolve
 * time; the intent only needs to name the attacker, target and weapon
 * picks plus the snapshot of weapon stats the UI was looking at.
 */
export interface IDeclareAttackIntentPayload {
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapons: readonly string[];
  readonly toHitNumber: number;
  readonly weaponAttacks?: readonly IWeaponAttackData[];
}

export interface IDeclarePhysicalIntentPayload {
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly limb?: PhysicalAttackLimb;
  readonly toHitNumber?: number;
}

export interface IRequestSpotIntentPayload {
  readonly unitId: string;
  readonly targetId: string;
}

/**
 * Payload for an `endPhase` intent - the guest is asking the host to
 * advance through the current phase. Host validates that the local
 * phase matches the intent's `phase` to refuse stale clicks.
 */
export interface IEndPhaseIntentPayload {
  readonly phase: GamePhase;
}

export interface IEjectIntentPayload {
  readonly unitId: string;
}

type WithdrawalEdge = 'north' | 'south' | 'east' | 'west';

export interface IWithdrawIntentPayload {
  readonly unitId: string;
  readonly edge: WithdrawalEdge;
}

export interface IConcedeIntentPayload {
  readonly side: GameSide;
}

export function asMovementPayload(
  payload: unknown,
): IDeclareMovementIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string') return null;
  if (!isHexCoord(payload.from) || !isHexCoord(payload.to)) return null;
  if (!isFacing(payload.facing)) return null;
  if (!isMovementType(payload.movementType)) return null;
  if (!isFiniteNumber(payload.mpUsed)) return null;
  if (!isFiniteNumber(payload.heatGenerated)) return null;
  if (
    payload.path !== undefined &&
    !(Array.isArray(payload.path) && payload.path.every(isHexCoord))
  ) {
    return null;
  }
  return {
    unitId: payload.unitId,
    from: payload.from,
    to: payload.to,
    facing: payload.facing,
    movementType: payload.movementType,
    mpUsed: payload.mpUsed,
    heatGenerated: payload.heatGenerated,
    ...(payload.path !== undefined ? { path: payload.path } : {}),
    ...(payload.backward === true ? { backward: true } : {}),
    ...(Array.isArray(payload.backwardHexes)
      ? { backwardHexes: payload.backwardHexes.map(Number) }
      : {}),
    ...(payload.stayProne === true ? { stayProne: true } : {}),
  };
}

export function asStandPayload(payload: unknown): IStandIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  return { unitId: payload.unitId };
}

export function asGoPronePayload(
  payload: unknown,
): IGoProneIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  return { unitId: payload.unitId };
}

export function asChangeAltitudePayload(
  payload: unknown,
): IChangeAltitudeIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  if (payload.direction !== 'up' && payload.direction !== 'down') return null;
  return { unitId: payload.unitId, direction: payload.direction };
}

export function asActivateMovementEnhancementPayload(
  payload: unknown,
): IActivateMovementEnhancementIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  if (
    payload.enhancement !== 'MASC' &&
    payload.enhancement !== 'Supercharger'
  ) {
    return null;
  }
  return { unitId: payload.unitId, enhancement: payload.enhancement };
}

export function asTorsoTwistPayload(
  payload: unknown,
): ITorsoTwistIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  if (!isFacing(payload.secondaryFacing)) {
    return null;
  }
  return { unitId: payload.unitId, secondaryFacing: payload.secondaryFacing };
}

export function asAttackPayload(
  payload: unknown,
): IDeclareAttackIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.attackerId !== 'string') return null;
  if (typeof payload.targetId !== 'string') return null;
  if (
    !Array.isArray(payload.weapons) ||
    payload.weapons.length === 0 ||
    !payload.weapons.every(
      (value) => typeof value === 'string' && value.length > 0,
    )
  ) {
    return null;
  }
  if (!isFiniteNumber(payload.toHitNumber)) return null;
  if (
    payload.weaponAttacks !== undefined &&
    !(
      Array.isArray(payload.weaponAttacks) &&
      payload.weaponAttacks.every(isWeaponAttackData)
    )
  ) {
    return null;
  }
  return {
    attackerId: payload.attackerId,
    targetId: payload.targetId,
    weapons: payload.weapons,
    toHitNumber: payload.toHitNumber,
    ...(payload.weaponAttacks !== undefined
      ? { weaponAttacks: payload.weaponAttacks }
      : {}),
  };
}

export function asPhysicalPayload(
  payload: unknown,
): IDeclarePhysicalIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.attackerId !== 'string') return null;
  if (typeof payload.targetId !== 'string') return null;
  if (!isSupportedPhysicalAttackType(payload.attackType)) return null;
  if (
    payload.toHitNumber !== undefined &&
    typeof payload.toHitNumber !== 'number'
  ) {
    return null;
  }
  if (payload.limb !== undefined && !isPhysicalAttackLimb(payload.limb)) {
    return null;
  }
  return {
    attackerId: payload.attackerId,
    targetId: payload.targetId,
    attackType: payload.attackType,
    ...(payload.limb !== undefined ? { limb: payload.limb } : {}),
    ...(payload.toHitNumber !== undefined
      ? { toHitNumber: payload.toHitNumber }
      : {}),
  };
}

export function asRequestSpotPayload(
  payload: unknown,
): IRequestSpotIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  if (typeof payload.targetId !== 'string' || payload.targetId.length === 0) {
    return null;
  }
  return { unitId: payload.unitId, targetId: payload.targetId };
}

export function asEndPhasePayload(
  payload: unknown,
): IEndPhaseIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (!isGamePhase(payload.phase)) return null;
  return { phase: payload.phase };
}

export function asEjectPayload(payload: unknown): IEjectIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  return { unitId: payload.unitId };
}

export function asWithdrawPayload(
  payload: unknown,
): IWithdrawIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.unitId !== 'string' || payload.unitId.length === 0) {
    return null;
  }
  if (!isWithdrawalEdge(payload.edge)) return null;
  return { unitId: payload.unitId, edge: payload.edge };
}

export function asConcedePayload(
  payload: unknown,
): IConcedeIntentPayload | null {
  if (!isRecord(payload)) return null;
  if (!isGameSide(payload.side)) return null;
  return { side: payload.side };
}

function isHexCoord(value: unknown): value is IHexCoordinate {
  return isRecord(value) && isFiniteNumber(value.q) && isFiniteNumber(value.r);
}

function isFacing(value: unknown): value is Facing {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= FacingValue.North &&
    value <= FacingValue.Northwest
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMovementType(value: unknown): value is MovementType {
  return Object.values(MovementType).includes(value as MovementType);
}

function isWeaponAttackData(value: unknown): value is IWeaponAttackData {
  return (
    isRecord(value) &&
    typeof value.weaponId === 'string' &&
    value.weaponId.length > 0 &&
    typeof value.weaponName === 'string' &&
    value.weaponName.length > 0 &&
    isFiniteNumber(value.damage) &&
    isFiniteNumber(value.heat)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPhysicalAttackLimb(value: unknown): value is PhysicalAttackLimb {
  return (PHYSICAL_ATTACK_LIMBS as readonly unknown[]).includes(value);
}

function isWithdrawalEdge(value: unknown): value is WithdrawalEdge {
  return (
    value === 'north' ||
    value === 'south' ||
    value === 'east' ||
    value === 'west'
  );
}

function isGameSide(value: unknown): value is GameSide {
  return value === GameSide.Player || value === GameSide.Opponent;
}

function isGamePhase(value: unknown): value is GamePhase {
  return Object.values(GamePhase).includes(value as GamePhase);
}
