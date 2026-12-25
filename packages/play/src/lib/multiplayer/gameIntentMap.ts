/**
 * Game Intent Mapping — `IGameIntent` → server `IIntentPayload`.
 *
 * Per `complete-multiplayer-game-surface` D3: a player's tactical-map
 * action is encoded as an `IGameIntent` (the `multiplayer-sync` contract
 * — abstract `type` + `payload`) and forwarded to the server as an
 * `Intent` envelope. The server's wire protocol (`IIntentPayload` in
 * `Protocol.ts`) speaks a slightly different, discriminated-union shape
 * (`Move` / `Attack` / `AdvancePhase` / `Concede`). This module is the
 * pure translation layer between the two.
 *
 * The client NEVER resolves an action locally — `toServerIntent` only
 * shapes the wire payload; the server validates it, runs engine
 * resolution, and broadcasts the resulting `Event`. An unmappable or
 * malformed intent returns `null` so the caller can surface a non-fatal
 * notification rather than send garbage (D3 / scenario "Rejected intent
 * surfaces without breaking the surface").
 */

import type { IVolleyGroup } from '@/engine/InteractiveSession.actions.attack';
import type { IStrafeOrder } from '@/engine/InteractiveSession.strafing';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import type { IBombOrder } from '@/utils/gameplay/bombAttack';
import type { IHexAttackOrder } from '@/utils/gameplay/hexAttack';

import { PHYSICAL_ORDER_LIMBS } from '@/types/gameplay/GameSessionAttackEvents';
import {
  GameSide,
  type GameIntentType,
  type IGameIntent,
  type IGmCorrectionAppliedPayload,
  type MovementEnhancementActivationKind,
  type MovementStateOrder,
  type UnitOrder,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  AttackIntentSchema,
  GmCorrectionIntentSchema,
  HexAttackIntentSchema,
  BombIntentSchema,
  StrafeIntentSchema,
  ClearWeaponJamIntentSchema,
  SwitchEquipmentIntentSchema,
  UnitOrderIntentSchema,
  FlyIntentSchema,
  C3NetworkIntentSchema,
  DeclareResultIntentSchema,
  ChangeAltitudeIntentSchema,
  MoveIntentSchema,
  type IIntentPayload,
} from '@/types/multiplayer/Protocol';
import {
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';
import { isSupportedPhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';

// =============================================================================
// Action payload shapes
// =============================================================================

/**
 * Movement-declaration payload carried by a `declareMovement`
 * `IGameIntent`. Mirrors the `Move` wire intent's fields so the mapper
 * is a straight projection.
 */
export interface IDeclareMovementPayload {
  readonly unitId: string;
  readonly to: { readonly q: number; readonly r: number };
  readonly path?: readonly IHexCoordinate[];
  readonly facing: number;
  readonly movementType: string;
  readonly backward?: boolean;
  readonly backwardHexes?: readonly number[];
  readonly shakeOffSwarm?: true;
  /** A prone unit turns in its hex and does not get up. */
  readonly stayProne?: true;
  readonly hullDownEntryAttempt?: boolean;
}

/**
 * Stand-up payload carried by a `stand` `IGameIntent`. The server owns the
 * PSR roll; the intent only names the unit trying to rise.
 */
export interface IStandPayload {
  readonly unitId: string;
}

export interface IGoPronePayload {
  readonly unitId: string;
}

export interface IChangeAltitudePayload {
  readonly unitId: string;
  readonly direction: 'up' | 'down';
}

export interface IActivateMovementEnhancementPayload {
  readonly unitId: string;
  readonly enhancement: MovementEnhancementActivationKind;
}

export interface ITorsoTwistPayload {
  readonly unitId: string;
  readonly secondaryFacing: number;
}

export interface IClearTurretJamPayload {
  readonly unitId: string;
}

export interface IClearWeaponJamPayload {
  readonly unitId: string;
  readonly weaponId: string;
}

export interface ISwitchEquipmentPayload {
  readonly unitId: string;
  readonly on: boolean;
  readonly weaponId?: string;
}

export interface IUnitOrderPayload {
  readonly unitId: string;
  readonly order: UnitOrder | MovementStateOrder;
}

export interface IFlyPayload {
  readonly unitId: string;
  readonly orders: IAircraftOrders;
}

export interface IChooseC3NetworkPayload {
  readonly unitId: string;
  readonly peerId: string | null;
}

export interface ISwitchStealthArmorPayload {
  readonly unitId: string;
  readonly on: boolean;
}

/**
 * Attack-declaration payload carried by a `declareAttack` `IGameIntent`.
 */
export interface IDeclareAttackPayload {
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly modesByWeaponId?: IVolleyGroup['modesByWeaponId'];
  readonly aimedLocation?: IVolleyGroup['aimedLocation'];
  readonly aimedLocationsByWeaponId?: IVolleyGroup['aimedLocationsByWeaponId'];
  readonly calledShots?: IVolleyGroup['calledShots'];
  readonly secondaryFacing?: number;
  readonly frontTurretFacing?: number;
  readonly secondaryTargets?: readonly IVolleyGroup[];
}

/**
 * Physical-attack-declaration payload carried by a `declarePhysical`
 * `IGameIntent`. Physical combat has a dedicated `Physical` wire intent
 * so punch / kick / melee declarations never masquerade as ranged weapon
 * ids in the server dispatcher.
 */
export interface IDeclarePhysicalPayload {
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly limb?: PhysicalOrderLimb;
  /** Swung with both hands (Zweihander). */
  readonly twoHandedZweihander?: boolean;
}

export interface IRequestSpotPayload {
  readonly unitId: string;
  readonly targetId: string;
}

/**
 * Concede payload carried by a `concede` `IGameIntent`. `side` is the
 * side the conceding player owns.
 */
export interface IConcedePayload {
  readonly side: GameSide;
}

export type IDeclareResultPayload = Extract<
  IIntentPayload,
  { kind: 'DeclareResult' }
>;

export interface IEjectPayload {
  readonly unitId: string;
}

export type WithdrawalEdge = 'north' | 'south' | 'east' | 'west';

export interface IWithdrawPayload {
  readonly unitId: string;
  readonly edge: WithdrawalEdge;
}

// =============================================================================
// Intent constructors
// =============================================================================

/**
 * Build a typed `IGameIntent` for a tactical-map action. `authorPeerId`
 * is the local player's id — the server uses it to authorize the intent
 * against the seat assignment. These constructors keep every call site
 * shaping a well-formed intent rather than hand-rolling the envelope.
 */
export function declareMovementIntent(
  authorPeerId: string,
  payload: IDeclareMovementPayload,
): IGameIntent {
  return { type: 'declareMovement', payload, authorPeerId };
}

export function standIntent(
  authorPeerId: string,
  payload: IStandPayload,
): IGameIntent {
  return { type: 'stand', payload, authorPeerId };
}

export function goProneIntent(
  authorPeerId: string,
  payload: IGoPronePayload,
): IGameIntent {
  return { type: 'goProne', payload, authorPeerId };
}

export function changeAltitudeIntent(
  authorPeerId: string,
  payload: IChangeAltitudePayload,
): IGameIntent {
  return { type: 'changeAltitude', payload, authorPeerId };
}

export function activateMovementEnhancementIntent(
  authorPeerId: string,
  payload: IActivateMovementEnhancementPayload,
): IGameIntent {
  return { type: 'activateMovementEnhancement', payload, authorPeerId };
}

export function torsoTwistIntent(
  authorPeerId: string,
  payload: ITorsoTwistPayload,
): IGameIntent {
  return { type: 'torsoTwist', payload, authorPeerId };
}

export function clearTurretJamIntent(
  authorPeerId: string,
  payload: IClearTurretJamPayload,
): IGameIntent {
  return { type: 'clearTurretJam', payload, authorPeerId };
}

export function clearWeaponJamIntent(
  authorPeerId: string,
  payload: IClearWeaponJamPayload,
): IGameIntent {
  return { type: 'clearWeaponJam', payload, authorPeerId };
}

export function switchStealthArmorIntent(
  authorPeerId: string,
  payload: ISwitchStealthArmorPayload,
): IGameIntent {
  return { type: 'switchStealthArmor', payload, authorPeerId };
}

export function switchEquipmentIntent(
  authorPeerId: string,
  payload: ISwitchEquipmentPayload,
): IGameIntent {
  return { type: 'switchEquipment', payload, authorPeerId };
}

export function unitOrderIntent(
  authorPeerId: string,
  payload: IUnitOrderPayload,
): IGameIntent {
  return { type: 'giveUnitOrder', payload, authorPeerId };
}

export function flyIntent(
  authorPeerId: string,
  payload: IFlyPayload,
): IGameIntent {
  return { type: 'fly', payload, authorPeerId };
}

export function chooseC3NetworkIntent(
  authorPeerId: string,
  payload: IChooseC3NetworkPayload,
): IGameIntent {
  return { type: 'chooseC3Network', payload, authorPeerId };
}

export function declareAttackIntent(
  authorPeerId: string,
  payload: IDeclareAttackPayload,
): IGameIntent {
  return { type: 'declareAttack', payload, authorPeerId };
}

export function declareHexAttackIntent(
  authorPeerId: string,
  payload: IHexAttackOrder,
): IGameIntent {
  const order = { ...payload, kind: 'HexAttack' as const };
  return { type: 'declareHexAttack', payload: order, authorPeerId };
}

export function strafeIntent(
  authorPeerId: string,
  payload: IStrafeOrder,
): IGameIntent {
  return { type: 'strafe', payload, authorPeerId };
}

export function bombIntent(
  authorPeerId: string,
  payload: IBombOrder,
): IGameIntent {
  return { type: 'bomb', payload, authorPeerId };
}

export function declarePhysicalIntent(
  authorPeerId: string,
  payload: IDeclarePhysicalPayload,
): IGameIntent {
  return { type: 'declarePhysical', payload, authorPeerId };
}

export function requestSpotIntent(
  authorPeerId: string,
  payload: IRequestSpotPayload,
): IGameIntent {
  return { type: 'requestSpot', payload, authorPeerId };
}

export function endPhaseIntent(
  authorPeerId: string,
  firstMover?: GameSide,
): IGameIntent {
  return {
    type: 'endPhase',
    payload: firstMover === undefined ? {} : { firstMover },
    authorPeerId,
  };
}

export function passActivationIntent(
  authorPeerId: string,
  unitId: string,
): IGameIntent {
  return { type: 'passActivation', payload: { unitId }, authorPeerId };
}

/** The authenticated host expands this selection against the current target. */
export const ALL_AVAILABLE_WEAPONS = 'all-weapons';

export function ejectIntent(
  authorPeerId: string,
  payload: IEjectPayload,
): IGameIntent {
  return { type: 'eject', payload, authorPeerId };
}

export function withdrawIntent(
  authorPeerId: string,
  payload: IWithdrawPayload,
): IGameIntent {
  return { type: 'withdraw', payload, authorPeerId };
}

export function declareResultIntent(
  authorPeerId: string,
  payload: Omit<IDeclareResultPayload, 'kind'>,
): IGameIntent {
  return { type: 'declareResult', payload, authorPeerId };
}

export function concedeIntent(
  authorPeerId: string,
  payload: IConcedePayload,
): IGameIntent {
  return { type: 'concede', payload, authorPeerId };
}

/** A value the game master sets; the server takes it from the host alone. */
export function gmCorrectionIntent(
  authorPeerId: string,
  payload: IGmCorrectionAppliedPayload,
): IGameIntent {
  return { type: 'gmCorrection', payload, authorPeerId };
}

// =============================================================================
// Server-wire translation
// =============================================================================

/**
 * Translate an `IGameIntent` into the server's `IIntentPayload` wire
 * shape. Returns `null` when the intent type is not one the Wave-3
 * server protocol accepts, or when the payload is structurally invalid
 * — the caller surfaces a non-fatal notification instead of sending.
 *
 * Note `confirmHeat` has no engine-mutating wire intent (heat is
 * server-resolved automatically); it maps to `AdvancePhase` so a player
 * confirming the heat phase advances the match like any other phase.
 */
export function toServerIntent(intent: IGameIntent): IIntentPayload | null {
  const mapper = SERVER_INTENT_MAPPERS[intent.type as GameIntentType];
  return mapper ? mapper(intent.payload) : null;
}

type ServerIntentMapper = (payload: unknown) => IIntentPayload | null;

const advancePhaseIntent = (): IIntentPayload => ({ kind: 'AdvancePhase' });

const SERVER_INTENT_MAPPERS: Partial<
  Record<GameIntentType, ServerIntentMapper>
> = {
  declareMovement: toMoveIntent,
  stand: (payload) => toUnitIntent(payload, 'Stand'),
  goProne: (payload) => toUnitIntent(payload, 'GoProne'),
  changeAltitude: (payload) =>
    parsedAs('ChangeAltitude', ChangeAltitudeIntentSchema)(payload),
  activateMovementEnhancement: toActivateMovementEnhancementIntent,
  torsoTwist: toTorsoTwistIntent,
  clearTurretJam: (payload) => toUnitIntent(payload, 'ClearTurretJam'),
  clearWeaponJam: toClearWeaponJamIntent,
  switchStealthArmor: toSwitchStealthArmorIntent,
  switchEquipment: (payload) =>
    parsedAs('SwitchEquipment', SwitchEquipmentIntentSchema)(payload),
  giveUnitOrder: (payload) =>
    parsedAs('UnitOrder', UnitOrderIntentSchema)(payload),
  fly: (payload) => parsedAs('Fly', FlyIntentSchema)(payload),
  chooseC3Network: (payload) =>
    parsedAs('ChooseC3Network', C3NetworkIntentSchema)(payload),
  declareAttack: toAttackIntent,
  declareHexAttack: (payload) =>
    HexAttackIntentSchema.safeParse(payload).data ?? null,
  strafe: (payload) => parsedAs('Strafe', StrafeIntentSchema)(payload),
  bomb: (payload) => parsedAs('Bomb', BombIntentSchema)(payload),
  declarePhysical: toPhysicalIntent,
  requestSpot: toRequestSpotIntent,
  endPhase: (payload) => {
    if (!isRecord(payload) || payload.firstMover === undefined)
      return advancePhaseIntent();
    const { firstMover } = payload;
    return firstMover === GameSide.Player || firstMover === GameSide.Opponent
      ? { kind: 'AdvancePhase', firstMover }
      : null;
  },
  passActivation: (payload) => toUnitIntent(payload, 'Pass'),
  confirmHeat: advancePhaseIntent,
  eject: (payload) => toUnitIntent(payload, 'Eject'),
  withdraw: toWithdrawIntent,
  concede: toConcedeIntent,
  gmCorrection: (payload) =>
    GmCorrectionIntentSchema.safeParse({
      kind: 'GmCorrection',
      correction: payload,
    }).data ?? null,
  declareResult: (payload) =>
    parsedAs('DeclareResult', DeclareResultIntentSchema)(payload),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toMoveIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, to, facing, movementType, hullDownEntryAttempt } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (!isRecord(to)) return null;
  if (typeof to.q !== 'number' || typeof to.r !== 'number') return null;
  if (typeof facing !== 'number') return null;
  if (typeof movementType !== 'string' || movementType.length === 0) {
    return null;
  }
  if (
    hullDownEntryAttempt !== undefined &&
    typeof hullDownEntryAttempt !== 'boolean'
  ) {
    return null;
  }
  const result = MoveIntentSchema.safeParse({
    kind: 'Move',
    unitId,
    to: { q: Math.trunc(to.q), r: Math.trunc(to.r) },
    ...(payload.path !== undefined ? { path: payload.path } : {}),
    // The wire schema clamps facing to 0-5; normalize a hex facing into
    // range so a wrapped value (e.g. 6) still sends a valid envelope.
    facing: ((Math.trunc(facing) % 6) + 6) % 6,
    movementType,
    ...(payload.backward !== undefined ? { backward: payload.backward } : {}),
    ...(payload.backwardHexes !== undefined
      ? { backwardHexes: payload.backwardHexes }
      : {}),
    ...(payload.shakeOffSwarm !== undefined
      ? { shakeOffSwarm: payload.shakeOffSwarm }
      : {}),
    ...(payload.stayProne !== undefined
      ? { stayProne: payload.stayProne }
      : {}),
    ...(hullDownEntryAttempt !== undefined ? { hullDownEntryAttempt } : {}),
  });
  return result.success ? result.data : null;
}

function toUnitIntent(
  payload: unknown,
  kind: 'Stand' | 'Pass' | 'GoProne' | 'Eject' | 'ClearTurretJam',
): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  return { kind, unitId };
}

function toActivateMovementEnhancementIntent(
  payload: unknown,
): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, enhancement } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (enhancement !== 'MASC' && enhancement !== 'Supercharger') return null;
  return { kind: 'ActivateMovementEnhancement', unitId, enhancement };
}

function toTorsoTwistIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, secondaryFacing } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (typeof secondaryFacing !== 'number') return null;
  return {
    kind: 'TorsoTwist',
    unitId,
    secondaryFacing: ((Math.trunc(secondaryFacing) % 6) + 6) % 6,
  };
}

function toClearWeaponJamIntent(payload: unknown): IIntentPayload | null {
  const result = ClearWeaponJamIntentSchema.safeParse(
    isRecord(payload) ? { ...payload, kind: 'ClearWeaponJam' } : payload,
  );
  return result.success ? result.data : null;
}

/** A payload that needs only its kind added to satisfy its intent schema. */
function parsedAs(
  kind: IIntentPayload['kind'],
  schema: {
    safeParse(input: unknown): { success: boolean; data?: IIntentPayload };
  },
): ServerIntentMapper {
  return (payload) =>
    schema.safeParse(isRecord(payload) ? { ...payload, kind } : payload).data ??
    null;
}

function toSwitchStealthArmorIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, on } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (typeof on !== 'boolean') return null;
  return { kind: 'SwitchStealthArmor', unitId, on };
}

function toAttackIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const result = AttackIntentSchema.safeParse({ ...payload, kind: 'Attack' });
  return result.success ? result.data : null;
}

function toPhysicalIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { attackerId, targetId, attackType, limb, twoHandedZweihander } =
    payload;
  if (typeof attackerId !== 'string' || attackerId.length === 0) return null;
  if (typeof targetId !== 'string' || targetId.length === 0) return null;
  if (!isSupportedPhysicalAttackType(attackType)) return null;
  if (
    limb !== undefined &&
    !(PHYSICAL_ORDER_LIMBS as readonly string[]).includes(String(limb))
  ) {
    return null;
  }
  return {
    kind: 'Physical',
    attackerId,
    targetId,
    attackType,
    ...(limb !== undefined ? { limb: limb as PhysicalOrderLimb } : {}),
    ...(twoHandedZweihander === true ? { twoHandedZweihander } : {}),
  };
}

function toRequestSpotIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, targetId } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (typeof targetId !== 'string' || targetId.length === 0) return null;
  return { kind: 'RequestSpot', unitId, targetId };
}

function isWithdrawalEdge(value: unknown): value is WithdrawalEdge {
  return (
    value === 'north' ||
    value === 'south' ||
    value === 'east' ||
    value === 'west'
  );
}

function toWithdrawIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { unitId, edge } = payload;
  if (typeof unitId !== 'string' || unitId.length === 0) return null;
  if (!isWithdrawalEdge(edge)) return null;
  return { kind: 'Withdraw', unitId, edge };
}

function toConcedeIntent(payload: unknown): IIntentPayload | null {
  if (!isRecord(payload)) return null;
  const { side } = payload;
  if (side !== GameSide.Player && side !== GameSide.Opponent) return null;
  return { kind: 'Concede', side };
}
