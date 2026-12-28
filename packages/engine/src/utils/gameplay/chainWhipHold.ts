/**
 * What a grapple lets its two units do, a chain whip's above all. Those two
 * stay a hex apart (only a full grapple moves the attacker in,
 * TWGameManager.java:15114-15121, MegaMek 48fcb2f64a1b). `attackLinks.ts` sets
 * and ends a chain whip's grip, `physicalAttacks/chainWhip.ts` rolls for it.
 */
import {
  GamePhase,
  type IPhysicalAttackResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
} from './physicalAttacks/types';

import { isPhysicalWeaponAttack } from './physicalAttacks/carriedWeapons';

export type ChainWhipArm = 'left' | 'right';

type GrippedUnit = Partial<
  Pick<
    IUnitGameState,
    | 'grappledUnitId'
    | 'grappleSide'
    | 'isGrappleAttacker'
    | 'isChainWhipGrappled'
  >
>;

/**
 * Picking a club up and rolling for a chain whip's grip are recorded as
 * physical attacks but strike nobody.
 */
export function strikesNobody(
  payload: Pick<
    IPhysicalAttackResolvedPayload,
    'attackType' | 'chainWhipGrapple'
  >,
): boolean {
  return (
    payload.attackType === 'find-club' || payload.chainWhipGrapple !== undefined
  );
}

/** The other end of the whip, from either side of it. */
export function chainWhipPartnerId(unit: GrippedUnit): string | undefined {
  return unit.isChainWhipGrappled === true ? unit.grappledUnitId : undefined;
}

/** The arm in the grip: the whip's arm for the holder, the caught one else. */
export function chainWhipArm(unit: GrippedUnit): ChainWhipArm | undefined {
  if (chainWhipPartnerId(unit) === undefined) return undefined;
  return unit.grappleSide === 'left' || unit.grappleSide === 'right'
    ? unit.grappleSide
    : undefined;
}

/**
 * Neither unit in a grapple may move, so neither walks off the map. A chain
 * whip's holder may, which lets go (Mek.java:6250-6259, ProtoMek.java:1176-1182).
 */
export function isHeldInGrapple(unit: GrippedUnit): boolean {
  return (
    unit.grappledUnitId !== undefined &&
    !(unit.isChainWhipGrappled === true && unit.isGrappleAttacker === true)
  );
}

/** A held unit takes no movement turn. */
export function grappleSitsOutPhase(
  unit: GrippedUnit,
  phase: GamePhase | undefined,
): boolean {
  return phase === GamePhase.Movement && isHeldInGrapple(unit);
}

/**
 * A grappled unit shoots only at the other one
 * (ComputeToHitIsImpossible.java:277-283).
 */
export function chainWhipTargetBlockedReason(
  unit: GrippedUnit,
  targetId: string | undefined,
): string | undefined {
  const partner = chainWhipPartnerId(unit);
  return partner === undefined || partner === targetId
    ? undefined
    : 'Gripped by a chain whip: only the other unit in the grip can be attacked';
}

/** The grip as the physical-attack rules read it. */
export function chainWhipInputFields(
  attacker: GrippedUnit,
  target: GrippedUnit | undefined,
): Pick<
  IPhysicalAttackInput,
  'attackerChainWhipArm' | 'targetChainWhipGrappled'
> {
  const arm = chainWhipArm(attacker);
  return {
    ...(arm && { attackerChainWhipArm: arm }),
    ...(target &&
      chainWhipPartnerId(target) !== undefined && {
        targetChainWhipGrappled: true,
      }),
  };
}

/**
 * What the grip takes away. The arm in it neither punches nor swings
 * (PunchAttackAction.java:147-152, ClubAttackAction.java:335-345; MegaMek's
 * punch check compares the arm to a location number and never fires, so the
 * punch follows its stated intent). A grappled 'Mech neither pushes nor trips
 * (PushAttackAction.java:93, TripAttackAction.java:90), and neither end of a
 * whip takes a second grapple (TWGameManager.java:15063).
 */
export function chainWhipAttackRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const gripped = input.attackerChainWhipGrappled === true;
  const reason =
    input.attackType === 'grapple'
      ? (gripped || input.targetChainWhipGrappled === true) &&
        'A unit in a chain whip grip cannot grapple or be grappled'
      : input.attackType === 'push' || input.attackType === 'trip'
        ? gripped && 'A unit in a chain whip grip cannot push or trip'
        : swingsGrippedArm(input) && 'That arm is in a chain whip grip';
  return reason
    ? { allowed: false, reason, reasonCode: 'ChainWhipGrappled' }
    : { allowed: true };
}

/** Whether a punch or a hand weapon needs the arm in the grip. */
function swingsGrippedArm(input: IPhysicalAttackInput): boolean {
  const gripped = input.attackerChainWhipArm;
  if (
    gripped === undefined ||
    !(input.attackType === 'punch' || isPhysicalWeaponAttack(input.attackType))
  )
    return false;
  if (input.twoHandedZweihander === true) return true;
  const swung =
    input.limb === undefined
      ? input.arm
      : input.limb === 'leftArm'
        ? 'left'
        : input.limb === 'rightArm'
          ? 'right'
          : undefined;
  return swung === gripped;
}
