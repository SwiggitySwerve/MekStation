import type { IUnitGameState } from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import { MovementType } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { legAttackDamage } from '../battlearmor/baCombat';
import { getSurvivingTroopers } from '../battlearmor/state';
import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers';
import { hasSPA } from '../spaModifiers/canonicalize';
import {
  blocked,
  canonicalUnitType,
  knownMekUnitType,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';

/** What a leg attack reads from the squad and from the 'Mech it climbs. */
export interface ILegAttackFacts {
  readonly squadSize: number;
  readonly activeTroopers: number;
  readonly vibroClaws: number;
  readonly myomerBooster: boolean;
  /** Too heavy, or without the hands for it. */
  readonly cannotClimb?: boolean;
  /** Rounds are left for a launcher on the body. */
  readonly burdened: boolean;
  /** The squad jumped this turn, and only its booster lets it jump. */
  readonly jumpedOnBooster: boolean;
  readonly swarming: boolean;
  readonly motion?: 'vtol' | 'umu';
  readonly targetHasTracks: boolean;
  readonly targetQuirks: readonly string[];
  readonly targetDestroyedLocations: readonly string[];
}

/** The facts of a leg attack, or undefined when the attacker is no squad. */
export function legAttackFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): ILegAttackFacts | undefined {
  if (attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    squadSize: squad.squadSize,
    activeTroopers: getSurvivingTroopers(squad),
    vibroClaws: squad.vibroClawCount,
    myomerBooster: squad.hasMyomerBooster === true,
    cannotClimb: squad.cannotClimbLegs,
    burdened:
      squad.hasBodyLauncher === true &&
      Object.values(attacker.ammoState ?? {}).some(
        ({ remainingRounds }) => remainingRounds > 0,
      ),
    jumpedOnBooster:
      squad.jumpsOnBooster === true &&
      attacker.movementThisTurn === MovementType.Jump,
    swarming: squad.swarmingUnitId !== undefined,
    motion: squad.motion,
    targetHasTracks: Object.values(target.criticalSlotManifest ?? {}).some(
      (slots) =>
        slots.some(({ componentName }) =>
          /^(mek |mech )?tracks$/i.test(componentName),
        ),
    ),
    targetQuirks: target.unitQuirks ?? [],
    targetDestroyedLocations: target.destroyedLocations ?? [],
  };
}

/**
 * Whether a squad may attack the legs of the 'Mech in its own hex (MegaMek
 * 48fcb2f64, Compute.java:5899-5958 and 6025-6060). MegaMek has it in the
 * weapon phase, as the unit's only attack; here it is a melee order that a
 * squad may give when it fired nothing this turn.
 */
export function canLegAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  const facts = input.legAttack;
  if (!facts || facts.activeTroopers === 0) {
    return blocked('Only battle armor can attack legs', 'AttackerNotSquad');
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
    return blocked('The squad fired weapons this turn', 'SquadFiredThisTurn');
  }
  // A VTOL squad has no landed state here, so it is always in flight.
  if (facts.motion === 'vtol' || (input.elevationDifference ?? 0) < 0) {
    return blocked('The squad is above the target', 'SquadFlying');
  }
  const targetDepth =
    input.targetWaterDepth ?? input.terrainContext?.targetWaterDepth ?? 0;
  if (facts.motion === 'umu' && targetDepth < 1) {
    return blocked(
      'Swimming squads attack legs only in water',
      'TargetNotInWater',
    );
  }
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

/** Compute.java:6064-6076 */
function troopersModifier(active: number): number {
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
  add('Troopers active', troopersModifier(facts.activeTroopers), 'other');
  if (facts.targetHasTracks) add('Target has tracks', -2, 'target');
  if (canonicalUnitType(input.targetUnitType) === 'industrialmech') {
    add('IndustrialMech target', -1, 'target');
  }
  if (hasQuirk(facts.targetQuirks, UNIT_QUIRK_IDS.PROTECTED_ACTUATORS)) {
    add('Protected actuators', 1, 'quirk');
  }
  if (hasQuirk(facts.targetQuirks, UNIT_QUIRK_IDS.EXPOSED_ACTUATORS)) {
    add('Exposed actuators', -1, 'quirk');
  }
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
  if ((input.targetTonnage ?? 0) > 100) add('Superheavy target', -1, 'target');
  if (input.targetProne) add('Target prone', -2, 'target');
  if (input.targetImmobile) add('Target immobile', -4, 'target');
  return {
    baseToHit: input.pilotingSkill,
    finalToHit: modifiers.reduce(
      (sum, { value }) => sum + value,
      input.pilotingSkill,
    ),
    modifiers,
    allowed: true,
  };
}

/** Boosters and implants count the whole squad (LegAttackHandler.java:107-122). */
export function calculateLegAttackHitDamage(
  input: IPhysicalAttackInput,
): number {
  const facts = input.legAttack;
  if (!facts) return 0;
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
