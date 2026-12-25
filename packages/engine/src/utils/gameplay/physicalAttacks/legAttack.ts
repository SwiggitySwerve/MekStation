import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { legAttackDamage } from '../battlearmor/baCombat';
import { getSurvivingTroopers } from '../battlearmor/state';
import { squadAltitude } from '../movement/squadFlight';
import { hasSPA } from '../spaModifiers/canonicalize';
import {
  antiMekFacts,
  antiMekModifiers,
  antiMekRestriction,
  type IAntiMekFacts,
} from './antiMek';
import {
  blocked,
  knownMekUnitType,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';

/** What a leg attack reads from the infantry and from the 'Mech it climbs. */
export interface ILegAttackFacts extends IAntiMekFacts {
  /** A conventional platoon, not battle armor. */
  readonly platoon?: true;
  /** A platoon without anti-'Mek gear, whose skill is no better than 8. */
  readonly noAntiMekGear?: true;
  readonly squadSize: number;
  readonly activeTroopers: number;
  readonly vibroClaws: number;
  readonly myomerBooster: boolean;
  /** Too heavy, or without the hands for it. */
  readonly cannotClimb?: boolean;
  readonly motion?: 'vtol' | 'umu' | 'hover';
  /** From the recorded altitude; absent when none is recorded. */
  readonly flying?: boolean;
  readonly targetHasTracks: boolean;
  readonly targetDestroyedLocations: readonly string[];
}

/** The facts of a leg attack, or undefined when the attacker is no infantry. */
export function legAttackFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): ILegAttackFacts | undefined {
  const shared = antiMekFacts(attacker, target);
  if (!shared) return undefined;
  const altitude = squadAltitude(attacker);
  const climbed = {
    ...shared,
    ...(altitude !== undefined && { flying: altitude > 0 }),
    targetHasTracks: Object.values(target.criticalSlotManifest ?? {}).some(
      (slots) =>
        slots.some(({ componentName }) =>
          /^(mek |mech )?tracks$/i.test(componentName),
        ),
    ),
    targetDestroyedLocations: target.destroyedLocations ?? [],
  };
  if (attacker.combatState?.kind === 'platoon') {
    const platoon = attacker.combatState.state;
    return {
      ...climbed,
      platoon: true,
      noAntiMekGear: platoon.hasAntiMechTraining ? undefined : true,
      squadSize: platoon.startingTroopers,
      activeTroopers: platoon.survivingTroopers,
      vibroClaws: 0,
      myomerBooster: false,
      cannotClimb: platoon.cannotLegAttack,
      motion: platoon.motion,
    };
  }
  if (attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    ...climbed,
    squadSize: squad.squadSize,
    activeTroopers: getSurvivingTroopers(squad),
    vibroClaws: squad.vibroClawCount,
    myomerBooster: squad.hasMyomerBooster === true,
    cannotClimb: squad.cannotClimbLegs,
    motion: squad.motion,
  };
}

/**
 * Whether infantry may attack the legs of the 'Mech in its own hex (MegaMek
 * 48fcb2f64, Compute.java:5899-5958 and 6025-6112). MegaMek has it in the
 * weapon phase, as the unit's only attack; here it is a melee order that a
 * unit may give when it fired nothing this turn.
 */
export function canLegAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  const facts = input.legAttack;
  if (!facts || facts.activeTroopers === 0) {
    return blocked('Only infantry can attack legs', 'AttackerNotSquad');
  }
  if (facts.cannotClimb && facts.platoon) {
    return blocked('This platoon cannot attack legs', 'SquadCannotClimb');
  }
  if (facts.platoon && facts.activeTroopers < 5) {
    return blocked('Fewer than 5 troopers are left', 'SquadCannotClimb');
  }
  if (facts.cannotClimb) {
    return blocked(
      'The suits are too heavy, or lack the hands, to attack legs',
      'SquadCannotClimb',
    );
  }
  if (!knownMekUnitType(input.targetUnitType)) {
    return blocked("Leg attacks require a 'Mech target", 'TargetNotMek');
  }
  if ((input.weaponsFiredFromArm?.length ?? 0) > 0) {
    return blocked('The unit fired weapons this turn', 'SquadFiredThisTurn');
  }
  // Not from above the 'Mech (Compute.java:6052-6054). With no altitude
  // recorded, a VTOL squad is in the air.
  if (
    (facts.flying ?? facts.motion === 'vtol') ||
    (input.elevationDifference ?? 0) < 0
  ) {
    return blocked('The unit is above the target', 'SquadFlying');
  }
  const targetDepth =
    input.targetWaterDepth ?? input.terrainContext?.targetWaterDepth ?? 0;
  if (facts.motion === 'umu' && targetDepth < 1) {
    return blocked(
      'Swimming squads attack legs only in water',
      'TargetNotInWater',
    );
  }
  return antiMekRestriction(facts);
}

/** A platoon needs far more troopers than a squad (Compute.java:6064-6097). */
function troopersModifier({
  activeTroopers: active,
  platoon,
}: ILegAttackFacts): number {
  if (platoon) {
    if (active >= 22) return 0;
    if (active >= 16) return 2;
    return active >= 10 ? 5 : 7;
  }
  if (active >= 4) return 0;
  if (active === 3) return 2;
  return active === 2 ? 5 : 7;
}

/**
 * The anti-'Mech skill, how many troopers are left, and what the target is and
 * does (Compute.java:6052-6112 and 5960-6012, ComputeToHit.java:1187-1199).
 * The squad's own movement and the terrain do not count.
 */
export function calculateLegAttackToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canLegAttack(input);
  const facts = input.legAttack;
  if (!restriction.allowed || !facts) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }
  const modifiers: IPhysicalModifier[] = [];
  const add = (name: string, value: number, source: string): void => {
    if (value !== 0) modifiers.push({ name, value, source });
  };
  add('Troopers active', troopersModifier(facts), 'other');
  if (facts.targetHasTracks) add('Target has tracks', -2, 'target');
  modifiers.push(...antiMekModifiers(input, facts));
  if ((input.targetTonnage ?? 0) > 100) add('Superheavy target', -1, 'target');
  if (input.targetProne) add('Target prone', -2, 'target');
  if (input.targetImmobile) add('Target immobile', -4, 'target');
  // ConvInfantry.java:279-285, BVCalculator.java:1321-1322.
  const skill = facts.noAntiMekGear
    ? Math.max(input.pilotingSkill, 8)
    : input.pilotingSkill;
  return {
    baseToHit: skill,
    finalToHit: modifiers.reduce((sum, { value }) => sum + value, skill),
    modifiers,
    allowed: true,
  };
}

/**
 * A platoon does 4 points; a squad's claws, boosters and implants add to them,
 * the last two counting the whole squad (LegAttackHandler.java:105-122).
 */
export function calculateLegAttackHitDamage(
  input: IPhysicalAttackInput,
): number {
  const facts = input.legAttack;
  if (!facts) return 0;
  if (facts.platoon) return 4;
  return (
    legAttackDamage(facts.squadSize, {
      vibroClaws: facts.vibroClaws,
      myomerBoosterActive: facts.myomerBooster,
    }) +
    (hasSPA(input.pilotAbilities ?? [], 'tsm_implant') ? facts.squadSize : 0)
  );
}

/** A leg that is gone gives way to the other (LegAttackHandler.java:87-95). */
export function standingLeg<Location extends string>(
  leg: Location,
  destroyed: readonly string[],
): Location | 'left_leg' | 'right_leg' {
  if (!destroyed.includes(leg)) return leg;
  return leg === 'right_leg' ? 'left_leg' : 'right_leg';
}
