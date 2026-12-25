import type {
  IPhysicalAttackInput,
  IPhysicalToHitResult,
  PhysicalAttackType,
} from './types';

import { calculateClubToHit, calculateFindClubToHit } from './clubs';
import { calculateFrenzyToHit } from './frenzy';
import { calculateGasAttackToHit } from './gasAttack';
import { calculateLegAttackToHit } from './legAttack';
import {
  calculateStopSwarmToHit,
  calculateSwarmAttackToHit,
} from './swarmAttack';
import {
  calculateChargeToHit,
  calculateDFAToHit,
  calculateKickToHit,
  calculatePunchToHit,
  calculatePushToHit,
  calculateTripToHit,
} from './toHitBasic';
import {
  calculateJumpJetAttackToHit,
  calculateThrashToHit,
} from './toHitOptional';
import {
  calculateBreakGrappleToHit,
  calculateBrushOffToHit,
  calculateGrappleToHit,
  calculateMeleeWeaponToHit,
} from './toHitSpecial';

type PhysicalToHitResolver = (
  input: IPhysicalAttackInput,
) => IPhysicalToHitResult;

const PHYSICAL_TO_HIT_RESOLVERS = {
  punch: calculatePunchToHit,
  kick: calculateKickToHit,
  charge: calculateChargeToHit,
  dfa: calculateDFAToHit,
  push: calculatePushToHit,
  trip: calculateTripToHit,
  thrash: calculateThrashToHit,
  'jump-jet-attack': calculateJumpJetAttackToHit,
  'brush-off': calculateBrushOffToHit,
  grapple: calculateGrappleToHit,
  'break-grapple': calculateBreakGrappleToHit,
  'leg-attack': calculateLegAttackToHit,
  'toxin-gas': calculateGasAttackToHit,
  'pheromone-gas': calculateGasAttackToHit,
  swarm: calculateSwarmAttackToHit,
  frenzy: calculateFrenzyToHit,
  'stop-swarm': calculateStopSwarmToHit,
  'find-club': calculateFindClubToHit,
  club: calculateClubToHit,
  hatchet: calculateMeleeWeaponToHit,
  sword: calculateMeleeWeaponToHit,
  mace: calculateMeleeWeaponToHit,
  lance: calculateMeleeWeaponToHit,
  'retractable-blade': calculateMeleeWeaponToHit,
  flail: calculateMeleeWeaponToHit,
  'wrecking-ball': calculateMeleeWeaponToHit,
  backhoe: calculateMeleeWeaponToHit,
  chainsaw: calculateMeleeWeaponToHit,
  'dual-saw': calculateMeleeWeaponToHit,
  combine: calculateMeleeWeaponToHit,
  'mining-drill': calculateMeleeWeaponToHit,
  'pile-driver': calculateMeleeWeaponToHit,
  'rock-cutter': calculateMeleeWeaponToHit,
  'spot-welder': calculateMeleeWeaponToHit,
  'chain-whip': calculateMeleeWeaponToHit,
  vibroblade: calculateMeleeWeaponToHit,
} satisfies Record<PhysicalAttackType, PhysicalToHitResolver>;

export function calculatePhysicalToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  return (
    PHYSICAL_TO_HIT_RESOLVERS[input.attackType]?.(input) ?? {
      baseToHit: Infinity,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: 'Unknown attack type',
      restrictionReasonCode: 'UnsupportedAttackType',
    }
  );
}
