/** Rows for movement, and for the orders and plans a unit is given. */
import type {
  IAttackLockedPayload,
  IC3NetworkChosenPayload,
  IEquipmentSwitchedPayload,
  IFacingChangedPayload,
  IForcedWithdrawalTriggeredPayload,
  IMovementDeclaredPayload,
  ILandingMove,
  ITakeOffMove,
  IMovementEnhancementActivatedPayload,
  IMovementInterruptedPayload,
  IMovementInvalidPayload,
  IMovementLockedPayload,
  IPhysicalDisplacement,
  IRetreatTriggeredPayload,
  IRuntimeMovementStateChangedPayload,
  ISpottingDeclaredPayload,
  IStealthArmorSwitchedPayload,
  IUnitOrderGivenPayload,
  IUnitRetreatedPayload,
  IWithdrawalDeclaredPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { lightUpTargetOf } from '@/utils/gameplay/searchlights';

import { FALL_ON_UNIT } from './shownEvents.nested';
import {
  each,
  isRecord,
  one,
  orderRule,
  unitInSightOrNone,
  unitsInSight,
  unitRule,
  UNIT,
  type Field,
  type ICut,
  type IRule,
} from './shownEvents.rule';

type Hex = Parameters<ICut['audience']['seesHex']>[1];

function seesEvery(cut: ICut, id: unknown, hexes: readonly unknown[]): boolean {
  return (
    typeof id === 'string' &&
    hexes.every(
      (hex) => hex === undefined || cut.audience.seesHex(id, hex as Hex),
    )
  );
}

/**
 * Another side's move is told only if the unit was in sight before and after
 * and so is every hex it names. Never a part of a path.
 */
function watchedMove(cut: ICut): boolean {
  const id = cut.ids.unit;
  if (typeof id !== 'string') return false;
  if (cut.audience.owns(id)) return true;
  if (!cut.audience.saw(id) || !cut.audience.sees(id)) return false;
  const { from, to, at, path } = cut.payload;
  const route = Array.isArray(path) ? path : [];
  return seesEvery(cut, id, [from, to, at, ...route]);
}

function moveRule(fields: IRule['fields']): IRule {
  return { roles: UNIT, when: watchedMove, fields };
}

const DISPLACEMENT: IRule = {
  roles: { moved: 'unitId' },
  when: (cut) =>
    cut.reads('moved', 'contact') &&
    (cut.reads('moved', 'owner') ||
      seesEvery(cut, cut.ids.moved, [cut.payload.from, cut.payload.to])),
  fields: {
    unitId: 'contact',
    from: 'contact',
    to: 'contact',
    reason: 'contact',
  } satisfies Record<keyof IPhysicalDisplacement, Field>,
};

export const displacements: Field = each(DISPLACEMENT);

/** How it flies is seen; its thrust, fuel and bombs are on its sheet. */
const FLIGHT: IRule = {
  roles: {},
  when: () => true,
  fields: {
    velocity: 'contact',
    altitude: 'contact',
    facings: 'contact',
    straightHexes: 'exact',
    thrustInOneHex: 'exact',
    overThrust: 'exact',
    fuel: 'exact',
    exit: 'contact',
    entered: 'contact',
    bombs: 'exact',
    bayBombs: 'exact',
  } satisfies Record<
    keyof NonNullable<IMovementDeclaredPayload['flight']>,
    Field
  >,
};

/** A take-off is seen; whether the gear held is on its sheet. */
const TAKE_OFF: IRule = {
  roles: {},
  when: () => true,
  fields: {
    kind: 'contact',
    failed: 'contact',
    gearHit: 'exact',
  } satisfies Record<keyof ITakeOffMove, Field>,
};

/** So is a landing. */
const LANDING: IRule = {
  roles: {},
  when: () => true,
  fields: {
    kind: 'contact',
    gearHit: 'exact',
  } satisfies Record<keyof ILandingMove, Field>,
};

/** The owner's steps, less any aimed at a unit it does not see. */
const ownSteps: Field = (value, cut) =>
  cut.reads('unit', 'owner') && Array.isArray(value)
    ? value.filter(
        (step) =>
          isRecord(step) &&
          (step.targetId === undefined || cut.knows(step.targetId)),
      )
    : undefined;

const ownOf = (ids: unknown, cut: ICut): readonly unknown[] =>
  Array.isArray(ids)
    ? ids.filter((id) => typeof id === 'string' && cut.audience.owns(id))
    : [];

/**
 * An order is its owner's alone, except that a searchlight is noticed by the
 * side it lights. MegaMek reports it with the names of unseen units blanked
 * (SearchlightAttackAction.java:158-166, TWGameManager.java:26151-26219). It
 * also marks the beam for everyone (TWGameManager.java:10583-10591), which
 * would tell where an unseen lighter stands, so that is left out here.
 */
const LIGHT_OR_ORDER: IRule = {
  roles: UNIT,
  when: (cut) =>
    cut.reads('unit', 'owner') || ownOf(cut.payload.litUnitIds, cut).length > 0,
  fields: {
    unitId: 'contact',
    on: 'open',
    weaponId: (value, cut) =>
      cut.reads('unit', 'owner') ||
      ownOf([lightUpTargetOf(value as string)], cut).length > 0
        ? value
        : undefined,
    litUnitIds: (value, cut) =>
      cut.reads('unit', 'owner') ? unitsInSight(value, cut) : ownOf(value, cut),
  } satisfies Record<keyof IEquipmentSwitchedPayload, Field>,
};

export const MOVEMENT_RULES = {
  [GameEventType.MovementDeclared]: moveRule({
    unitId: 'contact',
    from: 'contact',
    to: 'contact',
    facing: 'contact',
    movementType: 'contact',
    mode: 'contact',
    path: 'contact',
    backward: 'contact',
    backwardHexes: 'contact',
    shakeOffSwarm: 'identified',
    mpUsed: 'exact',
    heatGenerated: 'exact',
    standUpAttempt: 'identified',
    standUpSucceeded: 'identified',
    standUpMode: 'exact',
    hullDownExitAttempt: 'identified',
    afterFall: 'contact',
    hullDownEntryAttempt: 'identified',
    goProneAttempt: 'identified',
    // Prone or not is plain to see, and a turn without it reads as standing.
    stayProne: 'contact',
    conversionStepCount: 'exact',
    conversionMpCost: 'exact',
    altitudeControlStepCount: 'exact',
    altitudeControlMpCost: 'exact',
    hexesMoved: 'contact',
    straightHexes: 'exact',
    turningMpCost: 'exact',
    netDisplacement: 'contact',
    steps: ownSteps,
    flight: one(FLIGHT),
    takeOff: one(TAKE_OFF),
    landing: one(LANDING),
  } satisfies Record<keyof IMovementDeclaredPayload, Field>),
  [GameEventType.MovementInterrupted]: moveRule({
    unitId: 'contact',
    cause: 'contact',
    at: 'contact',
    facing: 'contact',
    hexesMoved: 'contact',
    mpSpent: 'exact',
    movementType: 'contact',
    heatChange: 'exact',
    roadBonusLost: 'exact',
    path: 'contact',
    displaced: displacements,
    fallOnUnit: one(FALL_ON_UNIT),
  } satisfies Record<keyof IMovementInterruptedPayload, Field>),
  [GameEventType.MovementInvalid]: orderRule({
    unitId: 'owner',
    from: 'owner',
    to: 'owner',
    facing: 'owner',
    movementType: 'owner',
    reason: 'owner',
    details: 'owner',
    mpCost: 'owner',
    heatGenerated: 'owner',
  } satisfies Record<keyof IMovementInvalidPayload, Field>),
  [GameEventType.MovementLocked]: unitRule({
    unitId: 'contact',
  } satisfies Record<keyof IMovementLockedPayload, Field>),
  [GameEventType.RuntimeMovementStateChanged]: unitRule(
    {
      unitId: 'contact',
      source: 'identified',
      conversionMode: 'identified',
      conversionStepCount: 'exact',
      conversionMpCost: 'exact',
      unitHeight: 'contact',
      vehicleAltitude: 'identified',
      protoAltitude: 'identified',
      lamAirMekAltitude: 'contact',
      altitudeControlStepCount: 'exact',
      altitudeControlMpCost: 'exact',
      lamAirMekLandingControlRequired: 'exact',
      lamAirMekLandingControlReason: 'exact',
      lamAirMekLandingControlModifier: 'exact',
      lamAirMekLandingControlModifierDetails: 'exact',
      lamAirMekLandingControlFallHeight: 'exact',
      infantryMounted: 'identified',
      infantryMountHeight: 'identified',
    } satisfies Record<keyof IRuntimeMovementStateChangedPayload, Field>,
    'identified',
  ),
  [GameEventType.MovementEnhancementActivated]: unitRule(
    {
      unitId: 'contact',
      enhancement: 'exact',
    } satisfies Record<keyof IMovementEnhancementActivatedPayload, Field>,
    'exact',
  ),
  [GameEventType.FacingChanged]: unitRule({
    unitId: 'contact',
    facing: 'contact',
    secondaryFacing: 'identified',
    frontTurretFacing: 'identified',
    twist: 'identified',
    torsoTwist: 'identified',
  } satisfies Record<keyof IFacingChangedPayload, Field>),
  // It left the map in plain view of whoever was watching it.
  [GameEventType.UnitRetreated]: {
    ...unitRule({
      unitId: 'contact',
      retreatEdge: 'contact',
      turn: 'contact',
    } satisfies Record<keyof IUnitRetreatedPayload, Field>),
    leaves: () => true,
  } as IRule,
  [GameEventType.StealthArmorSwitched]: orderRule({
    unitId: 'owner',
    on: 'owner',
  } satisfies Record<keyof IStealthArmorSwitchedPayload, Field>),
  [GameEventType.EquipmentSwitched]: LIGHT_OR_ORDER,
  [GameEventType.UnitOrderGiven]: orderRule({
    unitId: 'owner',
    order: 'owner',
    troopers: 'owner',
    charge: 'owner',
  } satisfies Record<keyof IUnitOrderGivenPayload, Field>),
  [GameEventType.C3NetworkChosen]: orderRule({
    unitId: 'owner',
    peerId: unitInSightOrNone,
  } satisfies Record<keyof IC3NetworkChosenPayload, Field>),
  [GameEventType.AttackLocked]: orderRule({
    unitId: 'owner',
    clearTurretJam: 'owner',
    clearedWeaponJam: 'owner',
  } satisfies Record<keyof IAttackLockedPayload, Field>),
  [GameEventType.PhysicalAttackLocked]: orderRule({
    unitId: 'owner',
    clearTurretJam: 'owner',
    clearedWeaponJam: 'owner',
  } satisfies Record<keyof IAttackLockedPayload, Field>),
  [GameEventType.SpottingDeclared]: orderRule(
    {
      unitId: 'owner',
      targetId: { target: 'contact' },
      turn: 'owner',
      mayFire: 'owner',
    } satisfies Record<keyof ISpottingDeclaredPayload, Field>,
    { unit: 'unitId', target: 'targetId' },
  ),
  // MegaMek's computer says in the chat that a unit withdraws, not where to
  // (Princess.java:3804-3811).
  [GameEventType.RetreatTriggered]: unitRule({
    unitId: 'contact',
    edge: 'owner',
    reason: 'owner',
  } satisfies Record<keyof IRetreatTriggeredPayload, Field>),
  [GameEventType.WithdrawalDeclared]: {
    roles: UNIT,
    // One the rules force is the same news; a player's own order stays secret.
    when: ({ payload, reads }: ICut): boolean =>
      reads('unit', payload.declaredBy === 'forced' ? 'contact' : 'owner'),
    fields: {
      unitId: 'contact',
      edge: 'owner',
      declaredBy: 'contact',
      turn: 'contact',
    } satisfies Record<keyof IWithdrawalDeclaredPayload, Field>,
  },
  [GameEventType.ForcedWithdrawalTriggered]: orderRule({
    unitId: 'owner',
    reason: 'owner',
    turn: 'owner',
  } satisfies Record<keyof IForcedWithdrawalTriggeredPayload, Field>),
};
