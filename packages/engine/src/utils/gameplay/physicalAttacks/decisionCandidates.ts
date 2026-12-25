import type {
  IChooseBestPhysicalAttackOptions,
  IPhysicalAttackCandidate,
  IPhysicalAttackInput,
} from './types';

import { carriedPhysicalWeapons, isTorsoLimb } from './carriedWeapons';
import {
  calculateBrushOffDamage,
  calculateJumpJetAttackDamage,
  calculateKickDamage,
  calculatePunchDamage,
  calculateThrashDamage,
} from './damage';
import { calculatePhysicalDamage, netPhysicalDamage } from './physicalDamage';
import {
  canBrushOffPhysical,
  canBreakGrapplePhysical,
  canCharge,
  canDFA,
  canGrapplePhysical,
  canJumpJetAttackPhysical,
  canKick,
  canMeleeWeapon,
  canPunch,
  canThrashPhysical,
} from './restrictions';

type CandidateAppender = (
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
) => void;

function appendThrashCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'thrash',
    weaponsFiredFromArm: options.weaponsFiredThisTurn,
  };
  if (canThrashPhysical(input).allowed) {
    candidates.push({
      type: 'thrash',
      expectedDamage: calculateThrashDamage(input),
    });
  }
}

function appendJumpJetCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'jump-jet-attack',
    limb: options.jumpJetAttackSelectedLeg === 'left' ? 'leftLeg' : 'rightLeg',
  };
  if (canJumpJetAttackPhysical(input).allowed) {
    candidates.push({
      type: 'jump-jet-attack',
      expectedDamage: calculateJumpJetAttackDamage(input),
    });
  }
}

function appendBrushOffCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'brush-off',
    arm: 'right',
    limb: 'rightArm',
    weaponsFiredFromArm: options.weaponsFiredFromRightArm,
  };
  if (canBrushOffPhysical(input).allowed) {
    candidates.push({
      type: 'brush-off',
      expectedDamage: calculateBrushOffDamage(input),
    });
  }
}

function appendGrappleCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'grapple',
    weaponsFiredFromArm: options.weaponsFiredThisTurn,
  };
  if (canGrapplePhysical(input).allowed) {
    candidates.push({ type: 'grapple', expectedDamage: 0 });
  }
}

function appendBreakGrappleCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'break-grapple',
  };
  if (canBreakGrapplePhysical(input).allowed) {
    candidates.push({ type: 'break-grapple', expectedDamage: 0 });
  }
}

function appendKickCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
): void {
  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'kick',
  };
  if (canKick(input).allowed) {
    candidates.push({
      type: 'kick',
      expectedDamage: calculateKickDamage(input),
    });
  }
}

function appendPunchCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  const leftInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'punch',
    arm: 'left',
    weaponsFiredFromArm: options.weaponsFiredFromLeftArm,
  };
  const rightInput: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'punch',
    arm: 'right',
    weaponsFiredFromArm: options.weaponsFiredFromRightArm,
  };
  const leftAllowed = canPunch(leftInput).allowed;
  const rightAllowed = canPunch(rightInput).allowed;
  if (!leftAllowed && !rightAllowed) return;

  candidates.push({
    type: 'punch',
    expectedDamage: Math.max(
      leftAllowed ? calculatePunchDamage(leftInput) : 0,
      rightAllowed ? calculatePunchDamage(rightInput) : 0,
    ),
  });
}

/** A charge or Death From Above that hurts its maker as much is no choice. */
function pushWorthwhile(
  candidates: IPhysicalAttackCandidate[],
  type: 'charge' | 'dfa',
  input: IPhysicalAttackInput,
): void {
  const expectedDamage = netPhysicalDamage(input);
  if (expectedDamage > 0) candidates.push({ type, expectedDamage });
}

function appendDfaCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  if (!options.isJumping) return;

  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'dfa',
    attackerJumpedThisTurn: true,
  };
  if (canDFA(input).allowed) pushWorthwhile(candidates, 'dfa', input);
}

function appendChargeCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  if (!options.canReachForCharge || (options.hexesMoved ?? 0) <= 1) return;

  const input: IPhysicalAttackInput = {
    ...baseInput,
    attackType: 'charge',
    hexesMoved: options.hexesMoved,
    attackerJumpedThisTurn: options.isJumping,
    attackerRanThisTurn: true,
    attackerMovedBackwardThisTurn: options.attackerMovedBackwardThisTurn,
  };
  if (canCharge(input).allowed) pushWorthwhile(candidates, 'charge', input);
}

function appendMeleeWeaponCandidate(
  candidates: IPhysicalAttackCandidate[],
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): void {
  for (const { attackType, limb } of carriedPhysicalWeapons(
    baseInput.attackerCriticalSlots,
  )) {
    const input: IPhysicalAttackInput = {
      ...baseInput,
      attackType,
      limb,
      targetProne: options.targetProne,
      weaponsFiredFromArm: isTorsoLimb(limb)
        ? undefined
        : limb === 'leftArm'
          ? options.weaponsFiredFromLeftArm
          : options.weaponsFiredFromRightArm,
    };
    if (!canMeleeWeapon(input).allowed) continue;

    candidates.push({
      type: attackType,
      expectedDamage: calculatePhysicalDamage(input).targetDamage,
    });
  }
}

const CANDIDATE_APPENDERS: readonly CandidateAppender[] = [
  appendThrashCandidate,
  appendJumpJetCandidate,
  appendBrushOffCandidate,
  appendGrappleCandidate,
  appendBreakGrappleCandidate,
  appendKickCandidate,
  appendPunchCandidate,
  appendDfaCandidate,
  appendChargeCandidate,
  appendMeleeWeaponCandidate,
];

export function collectPhysicalAttackCandidates(
  baseInput: IPhysicalAttackInput,
  options: IChooseBestPhysicalAttackOptions,
): IPhysicalAttackCandidate[] {
  const candidates: IPhysicalAttackCandidate[] = [];
  for (const appendCandidate of CANDIDATE_APPENDERS) {
    appendCandidate(candidates, baseInput, options);
  }
  return candidates;
}
