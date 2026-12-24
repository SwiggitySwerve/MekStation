/**
 * What every anti-'Mech attack of infantry shares, leg and swarm alike
 * (MegaMek 48fcb2f64, Compute.getAntiMekMods, Compute.java:5899-6012).
 */

import type { IUnitGameState } from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import { MovementType } from '@/types/gameplay';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
} from './types';

import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers';
import { blocked, canonicalUnitType } from './restrictionValidationShared';

/** What an anti-'Mech attack reads from the squad and from its target. */
export interface IAntiMekFacts {
  /** Rounds are left for a launcher on the body. */
  readonly burdened: boolean;
  /** The squad jumped this turn, and only its booster lets it jump. */
  readonly jumpedOnBooster: boolean;
  readonly swarming: boolean;
  readonly targetQuirks: readonly string[];
  /** A mountain platoon takes 2 off (Compute.java:5989-5992). */
  readonly mountainTroops?: true;
}

/** The shared facts, or undefined when the attacker is no infantry. */
export function antiMekFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): IAntiMekFacts | undefined {
  const targetQuirks = target.unitQuirks ?? [];
  if (attacker.combatState?.kind === 'platoon') {
    const { mountainTroops } = attacker.combatState.state;
    return {
      burdened: false,
      jumpedOnBooster: false,
      swarming: false,
      targetQuirks,
      mountainTroops,
    };
  }
  if (attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    burdened:
      squad.hasBodyLauncher === true &&
      Object.values(attacker.ammoState ?? {}).some(
        ({ remainingRounds }) => remainingRounds > 0,
      ),
    jumpedOnBooster:
      squad.jumpsOnBooster === true &&
      attacker.movementThisTurn === MovementType.Jump,
    swarming: squad.swarmingUnitId !== undefined,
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
  if (hasQuirk(facts.targetQuirks, UNIT_QUIRK_IDS.PROTECTED_ACTUATORS)) {
    add('Protected actuators', 1, 'quirk');
  }
  if (hasQuirk(facts.targetQuirks, UNIT_QUIRK_IDS.EXPOSED_ACTUATORS)) {
    add('Exposed actuators', -1, 'quirk');
  }
  if (facts.mountainTroops) add('Mountain troops', -2, 'other');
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
 * Whether a platoon may make leg attacks at all: not one that rides vehicles,
 * wears encumbering armor or serves field guns (ConvInfantry.java:287-290,
 * Infantry.java:683-685), nor one on beasts too large to climb
 * (TestInfantry.java:691, InfantryMount.java:50-52). Anti-'Mek gear is not
 * needed; without it the skill is only worse.
 */
export function platoonMayAttackLegs(platoon: {
  readonly motion: string;
  readonly encumberingArmor: boolean;
  readonly fieldGuns: number;
  readonly beastMount?: string;
}): boolean {
  return (
    !/^(mechanized|wheeled|tracked|hover|vtol|submarine)$/i.test(
      platoon.motion,
    ) &&
    !platoon.encumberingArmor &&
    platoon.fieldGuns === 0 &&
    (platoon.beastMount === undefined ||
      !['VERY_LARGE', 'MONSTROUS'].includes(
        parseInfantryMount(platoon.beastMount)?.size ?? '',
      ))
  );
}
