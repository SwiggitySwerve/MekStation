/**
 * Game session movement event payloads
 */

import type {
  IFallOnUnit,
  IPhysicalDisplacement,
} from './GameSessionAttackEvents';
import type { MovementAnimationMode } from './GameSessionCoreTypes';
import type { IBombLoad } from './GameSessionHexAttackEvents';
import type {
  Facing,
  IHexCoordinate,
  MovementConversionMode,
  MovementType,
} from './HexGridInterfaces';

export type StandUpMode = 'normal' | 'careful';

/** The part of a move only an aircraft in flight has. */
export interface IFlownMove {
  /** Velocity and altitude at the end of the move. */
  readonly velocity: number;
  readonly altitude: number;
  /** The facing with which each hex of the move's `path` was left. */
  readonly facings: readonly Facing[];
  /** Hexes flown straight since the last turn, over earlier rounds as well. */
  readonly straightHexes: number;
  /** The most thrust spent without entering a new hex. */
  readonly thrustInOneHex: number;
  readonly overThrust?: true;
  /** Fuel burnt, in a battle where fuel counts. */
  readonly fuel?: number;
  /** It flew over the edge: to come back, or for good. */
  readonly exit?: 'return' | 'for-good';
  /** It came back onto the map at `from`. */
  readonly entered?: true;
  /** The bombs it was loaded with, on its first flight only. */
  readonly bombs?: IBombLoad;
  /** Bombs loaded into its bomb bay before this first flight. */
  readonly bayBombs?: IBombLoad;
}

/** An aircraft's try to leave the ground; without `failed` it is in the air. */
export interface ITakeOffMove {
  readonly kind: 'runway' | 'vertical';
  readonly failed?: true;
  /** The attempt damaged its landing gear. */
  readonly gearHit?: true;
}

/** An aircraft's landing over a strip ahead of it, or straight down. */
export interface ILandingMove {
  readonly kind: 'runway' | 'vertical';
  /** The ground broke its landing gear. */
  readonly gearHit?: true;
}

/**
 * Movement declared event payload.
 */
export interface IMovementDeclaredPayload {
  /** Unit that moved */
  readonly unitId: string;
  /** Starting position */
  readonly from: IHexCoordinate;
  /** Ending position */
  readonly to: IHexCoordinate;
  /** New facing */
  readonly facing: Facing;
  /** Movement type used */
  readonly movementType: MovementType;
  /**
   * Animation mode. Optional so legacy event streams that only
   * serialized `movementType` continue to replay.
   */
  readonly mode?: MovementAnimationMode;
  /**
   * Ordered axial coordinates visited by the committed move, including
   * the origin and destination. Optional for legacy replay backfill.
   */
  readonly path?: readonly IHexCoordinate[];
  /** The unit walked backwards. Absent on every other move. */
  readonly backward?: true;
  /**
   * Path indexes entered backwards in a move that also went forwards (see
   * `movement/mixedMove.ts`). Absent on every other move.
   */
  readonly backwardHexes?: readonly number[];
  /** A vehicle's driver tried to shake a swarming squad off with this move. */
  readonly shakeOffSwarm?: true;
  /** MP spent */
  readonly mpUsed: number;
  /** Heat generated */
  readonly heatGenerated: number;
  readonly standUpAttempt?: boolean;
  readonly standUpSucceeded?: boolean;
  readonly standUpMode?: StandUpMode;
  /** A prone unit turned in its hex and stayed prone. */
  readonly stayProne?: true;
  readonly hullDownExitAttempt?: boolean;
  /**
   * A later order of a turn whose move a fall ended: `mpUsed` and `hexesMoved`
   * count the whole turn; `heatGenerated` is only what this order adds.
   */
  readonly afterFall?: true;
  readonly hullDownEntryAttempt?: boolean;
  readonly goProneAttempt?: boolean;
  readonly conversionStepCount?: number;
  readonly conversionMpCost?: number;
  readonly altitudeControlStepCount?: number;
  readonly altitudeControlMpCost?: number;
  /**
   * Total hex transitions in the move (`path.length - 1`; in a mixed move only
   * those since the last change between forwards and backwards). Equals the
   * count of forward + backward + lateral + jump steps that result in a
   * hex-position change. Optional for legacy event-stream compat.
   */
  readonly hexesMoved?: number;
  /**
   * Hexes entered without a facing change in the same step (forward + backward
   * + lateral, excluding turns and stand-up / go-prone steps). Used by the
   * readable-companion formatter to render `mp=N(s<sh>+t<th>)` with the
   * straight-vs-turning split.
   */
  readonly straightHexes?: number;
  /**
   * MP spent on facing changes only. Equals `mpUsed - straightHexes -
   * sum(jumpMpCost) - sum(specialStepMpCost)`.
   */
  readonly turningMpCost?: number;
  /**
   * `hexDistance(from, to)` — straight-line distance from start to end
   * regardless of path. Already used for TMM elsewhere; just denormalized onto
   * the event payload.
   */
  readonly netDisplacement?: number;
  /**
   * The chain of micro-moves the unit executed in commit order. Optional for
   * legacy event-stream compat. Discriminated union keyed on `kind`.
   */
  readonly steps?: readonly IMovementStep[];
  /** Set when an aircraft flew this move. */
  readonly flight?: IFlownMove;
  /** Set when an aircraft on the ground tried to take off. */
  readonly takeOff?: ITakeOffMove;
  /** Set when an aircraft in the air landed. */
  readonly landing?: ILandingMove;
}

/**
 * A move that ended before its declared end. It follows the `MovementDeclared`
 * it corrects, which stays as ordered.
 */
export interface IMovementInterruptedPayload {
  readonly unitId: string;
  /**
   * 'backing': a vehicle failed to back over a level and stayed put.
   * 'destroyed': a wall it broke through was the end of it.
   * 'mine': its move is over, a blast on the way lets it act again.
   * 'probe': the same, for hidden mines it found on the way.
   */
  readonly cause:
    | 'fall'
    | 'skid'
    | 'sideslip'
    | 'bog-down'
    | 'backing'
    | 'destroyed'
    | 'mine'
    | 'probe';
  /** Where the unit is now. */
  readonly at: IHexCoordinate;
  readonly facing: Facing;
  /** Hexes really entered, in a mixed move since its last change of gear. */
  readonly hexesMoved: number;
  /**
   * MP really spent up to where the move stopped; the declaration keeps the
   * order's `mpUsed`. Absent in battles saved before it was recorded.
   */
  readonly mpSpent?: number;
  /**
   * The kind of move it counts as, when that is not the declared one
   * (`movement/kindReached.ts`). Battles saved before it was recorded lack it.
   */
  readonly movementType?: MovementType;
  /** Heat that kind adds to what the declaration recorded; below 0 for less. */
  readonly heatChange?: number;
  /**
   * A vehicle that began the turn off the road gets no road bonus when it moves
   * on. Battles saved before it was recorded lack it.
   */
  readonly roadBonusLost?: true;
  /** Every hex really entered, origin first; `at` may be another one. */
  readonly path: readonly IHexCoordinate[];
  /** Units pushed out of the hex the unit ended in. */
  readonly displaced?: readonly IPhysicalDisplacement[];
  /** The unit dropped two or more levels onto another one. */
  readonly fallOnUnit?: IFallOnUnit;
}

export interface IMovementInvalidPayload {
  readonly unitId: string;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly reason:
    | 'NoMovementCapability'
    | 'DestinationOutOfBounds'
    | 'DestinationOccupied'
    | 'JumpUnavailable'
    | 'NoLegalPath'
    | 'InsufficientMP'
    | 'UnitImmobile'
    | 'UnitAlreadyMoved'
    | 'InvalidPath'
    | 'TerrainBlocked'
    | 'InvalidDestination';
  readonly details?: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}

/**
 * A single micro-move within a committed move. The `IMovementStep` union covers
 * the BattleMech ground-combat subset of MegaMek's `MoveStepType`
 * (`E:/Projects/megamek/megamek/src/megamek/common/enums/MoveStepType.java`).
 * Aerospace, infantry and battle-armor step types are not covered.
 */
export interface IForwardStep {
  readonly kind: 'forward';
  /** 0-based ordinal within the move's `steps` array. */
  readonly index: number;
  /** Direction of travel — FORWARDS or BACKWARDS in MegaMek terms. */
  readonly direction: 'forward' | 'backward';
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  /** Base MP plus terrain modifier (e.g. +1 entering Light Woods). */
  readonly mpCost: number;
  /**
   * `TerrainType`-as-string for forward-compat with new terrain types
   * appearing in source data without breaking serialized event logs.
   */
  readonly terrainEntered: string;
  /** `toElevation - fromElevation` — positive = climbing, negative = falling. */
  readonly elevationDelta: number;
}

export interface ITurnStep {
  readonly kind: 'turn';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  /** 1 MP per facing-step (TURN_LEFT / TURN_RIGHT each cost 1 MP). */
  readonly mpCost: number;
}

export interface ILateralStep {
  readonly kind: 'lateral';
  readonly index: number;
  /**
   * Sideslip direction — covers MegaMek's LATERAL_LEFT / LATERAL_RIGHT
   * and their backward variants used during skid resolution.
   */
  readonly direction: 'left' | 'right' | 'left-backwards' | 'right-backwards';
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly mpCost: number;
  readonly terrainEntered: string;
}

export interface IJumpStep {
  readonly kind: 'jump';
  readonly index: number;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  /** Distance jumped (1 MP per hex of jump distance for ground 'Mechs). */
  readonly mpCost: number;
  readonly terrainEntered: string;
  /**
   * Source-backed MegaMek `JUMP_MEK_MECHANICAL_BOOSTER` movement path marker.
   * DFA rejects jump paths that used mechanical boosters.
   */
  readonly usesMechanicalJumpBooster?: boolean;
}

export interface IStandUpStep {
  readonly kind: 'standUp';
  readonly index: number;
  readonly at: IHexCoordinate;
  /** Typically 2 MP per Total Warfare Errata stand-up cost. */
  readonly mpCost: number;
  /** AttemptStand fires regardless of stand outcome — always `true`. */
  readonly psrTriggered: boolean;
  readonly mode?: StandUpMode;
}

export interface IGoProneStep {
  readonly kind: 'goProne';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly mpCost: number;
}

export interface IHullDownStep {
  readonly kind: 'hullDown';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly mpCost: number;
}

export interface IConvertModeStep {
  readonly kind: 'convertMode';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly mpCost: number;
  readonly stepNumber: number;
  readonly stepCount: number;
}

export interface IAltitudeControlStep {
  readonly kind: 'altitudeControl';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly mpCost: number;
  readonly direction: 'up' | 'down';
  readonly stepNumber: number;
  readonly stepCount: number;
}

export type MovementEnhancementActivationKind = 'MASC' | 'Supercharger';

export interface IMovementEnhancementActivatedPayload {
  readonly unitId: string;
  readonly enhancement: MovementEnhancementActivationKind;
}

/** The order given; the armor changes when the next turn starts. */
export interface IStealthArmorSwitchedPayload {
  readonly unitId: string;
  readonly on: boolean;
}

export const UNIT_ORDERS = [
  'ecm',
  'eccm',
  'ecm-eccm',
  'ecm-off',
  'ghost-targets',
  'ecm-ghost',
  'eccm-ghost',
  'shut-down',
  'start-up',
  'dodge',
  'target-long',
  'target-short',
  'clear-jam',
  'detonate',
  'detonate-half',
  'lay-charges',
  'set-charges',
  'detonate-charges',
  'lay-mines',
  'lay-mines-after-move',
] as const;

/**
 * An ECM suite's mode, the reactor's manual switch, a dodge, what Variable Range
 * Targeting is set to, clearing jammed Rotary autocannons, setting off
 * suicide implants, laying, setting and exploding demolition charges, or laying
 * mines from a dispenser.
 */
export type UnitOrder = (typeof UNIT_ORDERS)[number];

/**
 * The orders a player is offered. `detonate-half` is only read: battles
 * recorded before `detonate` took a number of troopers hold it.
 */
export type OfferedUnitOrder = Exclude<UnitOrder, 'detonate-half'>;

/** Orders recorded as a changed movement state, not as an order given. */
export const MOVEMENT_STATE_ORDERS = [
  'mek-mode',
  'airmek-mode',
  'fighter-mode',
  'vehicle-mode',
] as const;

export type MovementStateOrder = (typeof MOVEMENT_STATE_ORDERS)[number];

export function isMovementStateOrder(
  order: string,
): order is MovementStateOrder {
  return MOVEMENT_STATE_ORDERS.some((each) => each === order);
}

/** What the player picks with an order that leaves a choice. */
export interface IUnitOrderChoice {
  /** How many of a platoon or squad set their implants off; all if absent. */
  readonly troopers?: number;
  /** The one charge `detonate-charges` sets off; all of the side if absent. */
  readonly charge?: IChargeChoice;
}

export interface IUnitOrderGivenPayload extends IUnitOrderChoice {
  readonly unitId: string;
  readonly order: UnitOrder;
}

/**
 * Which demolition charge is meant. Two of one size in a hex do the same, so
 * either will do.
 */
export interface IChargeChoice {
  readonly hex: IHexCoordinate;
  readonly damage: number;
}

/** The unit links with `peerId`'s network, or leaves its own when null. */
export interface IC3NetworkChosenPayload {
  readonly unitId: string;
  readonly peerId: string | null;
}

export interface IFacingChangedPayload {
  readonly unitId: string;
  /** Chassis facing after a same-hex turn or fall rotation. */
  readonly facing?: Facing;
  /** Upper-body secondary facing after a torso-twist action. */
  readonly secondaryFacing?: Facing;
  /** The new facing of a dual-turret vehicle's front turret. */
  readonly frontTurretFacing?: Facing;
  /** Which way the torso turned, seen from inside the unit. */
  readonly twist?: 'left' | 'right';
  /**
   * Only in battles saved before 2026-12-22, where "left" named a clockwise
   * turn. `secondaryFacing` always held the true facing.
   */
  readonly torsoTwist?: 'left' | 'right';
}

export interface IChargeDeclaredStep {
  readonly kind: 'chargeDeclared';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly targetId: string;
  /** Length of the trailing forward run that qualifies the charge. */
  readonly straightLineHexes: number;
}

export interface IDfaDeclaredStep {
  readonly kind: 'dfaDeclared';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly targetId: string;
  readonly jumpHeight: number;
}

export interface IShakeOffSwarmStep {
  readonly kind: 'shakeOffSwarm';
  readonly index: number;
  readonly at: IHexCoordinate;
  readonly psrTriggered: boolean;
}

/**
 * Discriminated union of all movement-step shapes. Consumers narrow on
 * `step.kind` before reading kind-specific fields.
 */
export type IMovementStep =
  | IForwardStep
  | ITurnStep
  | ILateralStep
  | IJumpStep
  | IStandUpStep
  | IGoProneStep
  | IHullDownStep
  | IConvertModeStep
  | IAltitudeControlStep
  | IChargeDeclaredStep
  | IDfaDeclaredStep
  | IShakeOffSwarmStep;

/**
 * Movement locked event payload.
 */
export interface IMovementLockedPayload {
  /** Unit whose movement was locked */
  readonly unitId: string;
}

export interface IRuntimeMovementStateChangedPayload {
  readonly unitId: string;
  readonly source:
    | 'conversion_action'
    | 'altitude_control_action'
    | 'automatic_wige_landing'
    | 'infantry_mount_action'
    | 'scenario_setup'
    | 'rules_correction';
  readonly conversionMode?: MovementConversionMode | number | null;
  readonly conversionStepCount?: number;
  readonly conversionMpCost?: number;
  readonly unitHeight?: number | null;
  readonly vehicleAltitude?: number;
  readonly protoAltitude?: number;
  readonly lamAirMekAltitude?: number;
  readonly altitudeControlStepCount?: number;
  readonly altitudeControlMpCost?: number;
  readonly lamAirMekLandingControlRequired?: boolean;
  readonly lamAirMekLandingControlReason?: string;
  readonly lamAirMekLandingControlModifier?: number;
  readonly lamAirMekLandingControlModifierDetails?: readonly string[];
  readonly lamAirMekLandingControlFallHeight?: number;
  /** `infantryMounted` and its height: only in battles recorded while riders could dismount. */
  readonly infantryMounted?: boolean | null;
  readonly infantryMountHeight?: number | null;
}

/**
 * Attack locked event payload.
 */
export interface IAttackLockedPayload {
  /** Unit whose attack was locked */
  readonly unitId: string;
  /** The crew cleared its jammed turrets instead of firing. */
  readonly clearTurretJam?: boolean;
  /** The jammed gun the crew cleared instead of firing. */
  readonly clearedWeaponJam?: string;
}
