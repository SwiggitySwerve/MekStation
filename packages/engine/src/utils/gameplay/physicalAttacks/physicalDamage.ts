import type {
  IPhysicalAttackInput,
  IPhysicalDamageResult,
  PhysicalAttackType,
} from './types';

import {
  CHARGE_HIT_PSR_MODIFIER,
  DFA_HIT_ATTACKER_PSR_MODIFIER,
} from './constants';
import {
  calculateBrushOffDamage,
  calculateChargeDamageToAttacker,
  calculateChargeDamageToTarget,
  calculateClubDamage,
  calculateDFADamageToAttacker,
  calculateDFADamageToTarget,
  calculateFlailDamage,
  calculateHatchetDamage,
  calculateJumpJetAttackDamage,
  calculateKickDamage,
  calculateLanceDamage,
  calculateMaceDamage,
  calculatePunchDamage,
  calculateRetractableBladeDamage,
  calculateSwordDamage,
  calculateThrashDamage,
  calculateToolDamage,
  calculateVibrobladeDamage,
  calculateWreckingBallDamage,
  type ToolAttackType,
} from './damage';
import { calculateFrenzyDamage } from './frenzy';
import { gasAttackDamage } from './gasAttack';
import { calculateLegAttackHitDamage } from './legAttack';
import { selectPhysicalHitTable } from './physicalHitTable';

type PhysicalDamageResolver = (
  input: IPhysicalAttackInput,
) => IPhysicalDamageResult;

function noDamageResult(
  input: IPhysicalAttackInput,
  overrides: Partial<IPhysicalDamageResult> = {},
): IPhysicalDamageResult {
  return {
    targetDamage: 0,
    attackerDamage: 0,
    targetPSR: false,
    attackerPSR: false,
    attackerPSRModifier: 0,
    hitTable: selectPhysicalHitTable(input),
    targetDisplaced: false,
    ...overrides,
  };
}

const toolResolver =
  (tool: ToolAttackType): PhysicalDamageResolver =>
  (input) =>
    noDamageResult(input, {
      targetDamage: calculateToolDamage(input, tool),
    });

const PHYSICAL_DAMAGE_RESOLVERS = {
  punch: (input) =>
    noDamageResult(input, {
      targetDamage: calculatePunchDamage(input),
    }),
  kick: (input) =>
    noDamageResult(input, {
      targetDamage: calculateKickDamage(input),
      targetPSR: true,
      hitTable: 'kick',
    }),
  charge: (input) =>
    noDamageResult(input, {
      targetDamage: calculateChargeDamageToTarget(input),
      attackerDamage: calculateChargeDamageToAttacker(input),
      targetPSR: true,
      attackerPSR: true,
      attackerPSRModifier: CHARGE_HIT_PSR_MODIFIER,
    }),
  dfa: (input) =>
    noDamageResult(input, {
      targetDamage: calculateDFADamageToTarget(input),
      // Apply the total in five-point groups on the kick table.
      attackerDamage: calculateDFADamageToAttacker(input),
      targetPSR: true,
      attackerPSR: true,
      attackerPSRModifier: DFA_HIT_ATTACKER_PSR_MODIFIER,
    }),
  push: (input) =>
    noDamageResult(input, {
      targetPSR: true,
      targetDisplaced: true,
    }),
  trip: (input) =>
    noDamageResult(input, {
      targetPSR: true,
    }),
  thrash: (input) =>
    noDamageResult(input, {
      targetDamage: calculateThrashDamage(input),
      attackerPSR: true,
    }),
  'jump-jet-attack': (input) =>
    noDamageResult(input, {
      targetDamage: calculateJumpJetAttackDamage(input),
    }),
  'brush-off': (input) =>
    noDamageResult(input, {
      targetDamage: calculateBrushOffDamage(input),
    }),
  grapple: noDamageResult,
  'break-grapple': noDamageResult,
  swarm: noDamageResult,
  'stop-swarm': noDamageResult,
  'find-club': noDamageResult,
  club: (input) =>
    noDamageResult(input, { targetDamage: calculateClubDamage(input) }),
  'leg-attack': (input) =>
    noDamageResult(input, {
      targetDamage: calculateLegAttackHitDamage(input),
    }),
  'toxin-gas': (input) =>
    noDamageResult(input, { targetDamage: gasAttackDamage(input) }),
  'pheromone-gas': noDamageResult,
  frenzy: (input) =>
    noDamageResult(input, { targetDamage: calculateFrenzyDamage(input) }),
  hatchet: (input) =>
    noDamageResult(input, {
      targetDamage: calculateHatchetDamage(input),
    }),
  sword: (input) =>
    noDamageResult(input, {
      targetDamage: calculateSwordDamage(input),
    }),
  mace: (input) =>
    noDamageResult(input, {
      targetDamage: calculateMaceDamage(input),
    }),
  lance: (input) =>
    noDamageResult(input, {
      // Per task 9.4: charge-double is applied by the resolution layer.
      targetDamage: calculateLanceDamage(input, false),
    }),
  'retractable-blade': (input) =>
    noDamageResult(input, {
      targetDamage: calculateRetractableBladeDamage(input),
    }),
  flail: (input) =>
    noDamageResult(input, {
      targetDamage: calculateFlailDamage(input),
    }),
  'wrecking-ball': (input) =>
    noDamageResult(input, {
      targetDamage: calculateWreckingBallDamage(input),
    }),
  backhoe: toolResolver('backhoe'),
  chainsaw: toolResolver('chainsaw'),
  'dual-saw': toolResolver('dual-saw'),
  combine: toolResolver('combine'),
  'mining-drill': toolResolver('mining-drill'),
  'pile-driver': toolResolver('pile-driver'),
  'rock-cutter': toolResolver('rock-cutter'),
  'spot-welder': toolResolver('spot-welder'),
  'chain-whip': toolResolver('chain-whip'),
  vibroblade: (input) =>
    noDamageResult(input, {
      targetDamage: calculateVibrobladeDamage(input),
    }),
} satisfies Record<PhysicalAttackType, PhysicalDamageResolver>;

/**
 * What a blow that lands is worth to the one who makes it: the damage to the
 * target less the damage to itself, which only a charge and a Death From Above
 * do. The computer scores those two with this.
 */
export function netPhysicalDamage(input: IPhysicalAttackInput): number {
  const { targetDamage, attackerDamage } = calculatePhysicalDamage(input);
  return targetDamage - attackerDamage;
}

export function calculatePhysicalDamage(
  input: IPhysicalAttackInput,
): IPhysicalDamageResult {
  return (
    PHYSICAL_DAMAGE_RESOLVERS[input.attackType]?.(input) ?? {
      targetDamage: 0,
      attackerDamage: 0,
      targetPSR: false,
      attackerPSR: false,
      attackerPSRModifier: 0,
      hitTable: 'punch',
      targetDisplaced: false,
    }
  );
}
