/**
 * What every anti-'Mech attack of infantry shares, leg and swarm alike
 * (MegaMek 48fcb2f64, Compute.getAntiMekMods, Compute.java:5899-6012).
 */

import type { IUnitGameState } from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import { MovementType } from '@/types/gameplay';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { hasEnhancedProsthetics, platoonLine } from '../infantry/closeCombat';
import { getAntiMekActuatorTargetModifier } from '../quirkModifiers';
import { blocked, canonicalUnitType } from './restrictionValidationShared';
import { modifiedToHit } from './toHitResult';

/** What an anti-'Mech attack reads from the squad and from its target. */
export interface IAntiMekFacts {
  /** Rounds are left for a launcher on the body. */
  readonly burdened: boolean;
  /** A platoon without anti-'Mek gear, whose skill is no better than 8. */
  readonly noAntiMekGear?: true;
  /** The squad jumped this turn, and only its booster lets it jump. */
  readonly jumpedOnBooster: boolean;
  readonly swarming: boolean;
  readonly layingCharges?: true;
  /** It laid mines this turn (ComputeToHitIsImpossible.java:334). */
  readonly laidMines?: true;
  readonly targetQuirks: readonly string[];
  /** A mountain platoon takes 2 off (Compute.java:5989-5992). */
  readonly mountainTroops?: true;
  /** Grapplers or climbing claws the unit may use (Compute.java:5977-5989). */
  readonly prostheticAntiMek?: number;
}

/** The shared facts, or undefined when the attacker is no infantry. */
export function antiMekFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): IAntiMekFacts | undefined {
  const targetQuirks = target.unitQuirks ?? [];
  if (attacker.combatState?.kind === 'platoon') {
    const { mountainTroops, swarmingUnitId } = attacker.combatState.state;
    return {
      burdened: false,
      noAntiMekGear: attacker.combatState.state.hasAntiMechTraining
        ? undefined
        : true,
      jumpedOnBooster: false,
      swarming: swarmingUnitId !== undefined,
      layingCharges: attacker.layingCharges && true,
      targetQuirks,
      mountainTroops,
      prostheticAntiMek: hasEnhancedProsthetics(attacker.abilities ?? [])
        ? platoonLine(attacker)?.prostheticAntiMek
        : undefined,
    };
  }
  if (attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    burdened:
      squad.hasBodyLauncher === true &&
      Object.values(usableAmmo(attacker) ?? {}).some(
        ({ remainingRounds }) => remainingRounds > 0,
      ),
    jumpedOnBooster:
      squad.jumpsOnBooster === true &&
      attacker.movementThisTurn === MovementType.Jump,
    swarming: squad.swarmingUnitId !== undefined,
    ...(attacker.minelaying === 'laid' && { laidMines: true }),
    targetQuirks,
  };
}

/** Why the squad itself may make no anti-'Mech attack now. */
export function antiMekRestriction(
  facts: IAntiMekFacts,
): IPhysicalAttackRestriction {
  if (facts.burdened) {
    return blocked(
      'The squad still carries a loaded body launcher',
      'SquadBurdened',
    );
  }
  if (facts.jumpedOnBooster) {
    return blocked(
      'The squad jumped on its mechanical booster',
      'SquadJumpedOnBooster',
    );
  }
  if (facts.swarming) {
    return blocked('The squad is swarming a unit', 'SquadSwarming');
  }
  if (facts.laidMines) {
    return blocked('This unit laid mines this turn', 'LaidMines');
  }
  if (facts.layingCharges) {
    return blocked('This unit is laying demolition charges', 'LayingCharges');
  }
  return { allowed: true };
}

/** What the target is and does, mountain troops and Enhanced Imaging. */
export function antiMekModifiers(
  input: IPhysicalAttackInput,
  facts: IAntiMekFacts,
): IPhysicalModifier[] {
  const modifiers: IPhysicalModifier[] = [];
  const add = (name: string, value: number, source: string): void => {
    if (value !== 0) modifiers.push({ name, value, source });
  };
  if (canonicalUnitType(input.targetUnitType) === 'industrialmech') {
    add('IndustrialMech target', -1, 'target');
  }
  const actuators = getAntiMekActuatorTargetModifier(facts.targetQuirks);
  add(
    actuators > 0 ? 'Protected actuators' : 'Exposed actuators',
    actuators,
    'quirk',
  );
  if (facts.mountainTroops) add('Mountain troops', -2, 'other');
  add('Prosthetic grapplers or claws', facts.prostheticAntiMek ?? 0, 'spa');
  if (
    hasRepresentedActiveEI(
      input.pilotAbilities ?? [],
      input.neuralInterfaceActive,
    )
  ) {
    add('Enhanced Imaging', -1, 'spa');
  }
  add(
    'Target movement modifier',
    input.targetMovementModifier ?? 0,
    'movement',
  );
  return modifiers;
}

/**
 * The number an anti-'Mek attack needs, by the attacker's anti-'Mek skill
 * (ConvInfantry.java:279-285, BVCalculator.java:1321-1322).
 */
export function antiMekToHit(
  input: IPhysicalAttackInput,
  facts: IAntiMekFacts,
  modifiers: readonly IPhysicalModifier[],
): IPhysicalToHitResult {
  return modifiedToHit(
    facts.noAntiMekGear
      ? Math.max(input.pilotingSkill, 8)
      : input.pilotingSkill,
    modifiers,
  );
}

/** What bars a platoon from anti-'Mek attacks. */
interface IPlatoonBuild {
  readonly motion: string;
  readonly encumberingArmor: boolean;
  readonly fieldGuns: number;
  readonly beastMount?: string;
}

const beastSize = ({ beastMount }: IPlatoonBuild): string | undefined =>
  beastMount === undefined ? undefined : parseInfantryMount(beastMount)?.size;

/**
 * Whether a platoon may make leg attacks at all: not one that rides vehicles,
 * wears encumbering armor or serves field guns (ConvInfantry.java:287-290,
 * Infantry.java:683-685), nor one on monstrous beasts
 * (TestInfantry.java:688-691, InfantryMount.java:49-53). Anti-'Mek gear is not
 * needed; without it the skill is only worse.
 */
export function platoonMayAttackLegs(platoon: IPlatoonBuild): boolean {
  return (
    !/^(mechanized|wheeled|tracked|hover|vtol|submarine)$/i.test(
      platoon.motion,
    ) &&
    !platoon.encumberingArmor &&
    platoon.fieldGuns === 0 &&
    beastSize(platoon) !== 'MONSTROUS'
  );
}

/**
 * Whether a platoon may swarm: as for leg attacks, but very large beasts are
 * barred too (InfantryMount.java:51).
 */
export function platoonMaySwarm(platoon: IPlatoonBuild): boolean {
  return platoonMayAttackLegs(platoon) && beastSize(platoon) !== 'VERY_LARGE';
}
