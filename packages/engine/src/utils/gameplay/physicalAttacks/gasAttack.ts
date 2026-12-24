/**
 * The gas attacks of a platoon whose troopers carry gas effusers, on a platoon
 * in its own hex, and what keeps the gas out (IO p.79; MegaMek 48fcb2f64,
 * ToxinAttackAction.java, PheromoneAttackAction.java,
 * ConvInfantry.java:2786-2801). Both are melee phase orders.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { hasSPA } from '../spaModifiers/canonicalize';
import {
  blocked,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';
import {
  appendCommonModifiers,
  appendDarknessPhysicalModifiers,
  appendPilotAdvantageModifiers,
} from './toHitValidationCommon';

type GasAttackType = 'toxin-gas' | 'pheromone-gas';

/** ToxinAttackAction.java:80-83 */
const TOXIN_DAMAGE_PER_TROOPER = 0.25;

/** The gas attacks a platoon with these abilities carries. */
export function gasAttackTypes(
  abilities: readonly string[] = [],
): readonly GasAttackType[] {
  return [
    ...(hasSPA(abilities, 'gas_effuser_toxin') ? (['toxin-gas'] as const) : []),
    ...(hasSPA(abilities, 'gas_effuser_pheromone')
      ? (['pheromone-gas'] as const)
      : []),
  ];
}

/** What a gas attack reads from the platoon and from its target. */
export interface IGasAttackFacts {
  readonly troopers: number;
  readonly gunnery: number;
  readonly toxin: boolean;
  readonly pheromone: boolean;
  readonly targetIsPlatoon: boolean;
  /** Filtration implants or sealed suits. */
  readonly targetProtected: boolean;
  readonly targetImpaired: boolean;
}

/** The facts of a gas attack, or undefined when the attacker has no effuser. */
export function gasAttackFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): IGasAttackFacts | undefined {
  if (attacker.combatState?.kind !== 'platoon') return undefined;
  const abilities = attacker.abilities ?? [];
  const toxin = hasSPA(abilities, 'gas_effuser_toxin');
  const pheromone = hasSPA(abilities, 'gas_effuser_pheromone');
  if (!(toxin || pheromone)) return undefined;
  const { gunnery } = attacker;
  if (gunnery === undefined)
    throw new Error(`Platoon ${attacker.id} has no gunnery for its gas attack`);
  const defender =
    target.combatState?.kind === 'platoon'
      ? target.combatState.state
      : undefined;
  return {
    troopers: attacker.combatState.state.survivingTroopers,
    gunnery,
    toxin,
    pheromone,
    targetIsPlatoon: defender !== undefined,
    targetProtected:
      defender?.sealedSuits === true ||
      hasSPA(target.abilities ?? [], 'filtration_implants'),
    targetImpaired: defender?.pheromoneImpaired === true,
  };
}

export function canGasAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  const facts = input.gasAttack;
  const toxin = input.attackType === 'toxin-gas';
  if (
    !facts ||
    facts.troopers === 0 ||
    !(toxin ? facts.toxin : facts.pheromone)
  )
    return blocked(
      'Only a platoon with that gas effuser can release its gas',
      'AttackerHasNoEffuser',
    );
  if (!facts.targetIsPlatoon)
    return blocked('Gas affects only infantry platoons', 'TargetNotPlatoon');
  if (facts.targetProtected)
    return blocked(
      'The target is protected from gas',
      'TargetProtectedFromGas',
    );
  // PheromoneAttackAction.java:142-145: it does not stack. Toxin may repeat.
  if (!toxin && facts.targetImpaired)
    return blocked(
      'The target is already impaired by pheromones',
      'TargetAlreadyImpaired',
    );
  return { allowed: true };
}

/**
 * Gunnery, then how the target moved and where it stands. A platoon's own
 * movement does not count (Compute.java:2794-2797), and there is no range.
 */
export function calculateGasAttackToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canGasAttack(input);
  const facts = input.gasAttack;
  if (!restriction.allowed || !facts)
    return {
      baseToHit: facts?.gunnery ?? input.pilotingSkill,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  const modifiers: IPhysicalModifier[] = [];
  appendCommonModifiers(modifiers, { ...input, attackerMovementModifier: 0 });
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  return {
    baseToHit: facts.gunnery,
    finalToHit: modifiers.reduce(
      (sum, { value }) => sum + value,
      facts.gunnery,
    ),
    modifiers,
    allowed: true,
  };
}

/** Damage points of a toxin cloud; a pheromone cloud does none. */
export function gasAttackDamage(input: IPhysicalAttackInput): number {
  return input.attackType === 'toxin-gas'
    ? Math.round((input.gasAttack?.troopers ?? 0) * TOXIN_DAMAGE_PER_TROOPER)
    : 0;
}
