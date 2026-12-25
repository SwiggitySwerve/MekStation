/**
 * Improvised clubs: a tree trunk, a girder or a lost limb a 'Mech takes out of
 * its own hex, and the swing with it (MegaMek 48fcb2f64, FindClubAction.java,
 * ClubAttackAction.java, TWGameManager.java:11810-11912). The Total Warfare
 * numbers, as for every rule not offered as a house rule. A carried club bars
 * no weapon fire; it only bars picking up a second one (Entity.java:3891).
 */
import type {
  IPhysicalAttackResolvedPayload,
  ImprovisedClubType,
} from '@/types/gameplay/GameSessionAttackEvents';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { FiringArc, TerrainType } from '@/types/gameplay';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalAttackResult,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { carriedPhysicalWeapons } from './carriedWeapons';
import { isTwoHandedZweihanderAttack } from './damage';
import { attackerPhysicalStateRestriction } from './restrictionAttackerState';
import {
  anyPunchArmDestroyed,
  eitherArmCarryingCargo,
  selectedArmActuatorDown,
  zweihanderDeclarationRestriction,
} from './restrictionLimbValidationHelpers';
import { meleeWeaponElevationRestriction } from './restrictionMeleeWeaponValidationHelpers';
import {
  blocked,
  explicitNonMekUnitType,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';
import {
  appendCommonModifiers,
  appendDarknessPhysicalModifiers,
  appendFrogmanPhysicalModifier,
  appendPilotAdvantageModifiers,
  AUTOMATIC_SUCCESS_TO_HIT,
  gunEmplacementAutomaticSuccess,
} from './toHitValidationCommon';

const ARMS = ['left', 'right'] as const;
type Arm = (typeof ARMS)[number];

const ALLOWED: IPhysicalAttackRestriction = { allowed: true };

/**
 * The 2d6 that pulls a girder from rubble of each building class, light (1)
 * giving none, medium, heavy, hardened and wall; anything harder gives way on 4
 * (TWGameManager.java:11847-11880, TWRulesPhysical.java:410).
 */
const GIRDER_TARGETS: Readonly<Record<number, number>> = {
  2: 7,
  3: 6,
  4: 5,
  5: 13,
};
const LIGHT_RUBBLE_LEVEL = 1;

/**
 * The club the attacker's hex gives, a lost limb first, then a girder, then a
 * tree, and the roll a girder takes (TWGameManager.java:11816-11895).
 */
export function clubInHex(
  input: IPhysicalAttackInput,
): { readonly type: ImprovisedClubType; readonly target?: number } | undefined {
  if ((input.limbsInAttackerHex ?? 0) > 0) return { type: 'limb' };
  const features = input.terrainContext?.attackerTerrainFeatures ?? [];
  const rubble =
    features.find(({ type }) => type === TerrainType.Rubble)?.level ?? 0;
  if (rubble > LIGHT_RUBBLE_LEVEL) {
    return { type: 'girder', target: GIRDER_TARGETS[rubble] ?? 4 };
  }
  const wooded = features.some(
    ({ type, level }) =>
      level > 0 &&
      (type === TerrainType.LightWoods || type === TerrainType.HeavyWoods),
  );
  return wooded ? { type: 'tree' } : undefined;
}

function hasClaw(input: IPhysicalAttackInput, arm: Arm): boolean {
  return arm === 'left'
    ? input.leftArmHasClaw === true
    : input.rightArmHasClaw === true;
}

/** An arm's actuator, destroyed or never built. */
function armActuatorDown(
  input: IPhysicalAttackInput,
  arm: Arm,
  actuator: ActuatorType,
): boolean {
  return selectedArmActuatorDown({ ...input, arm, limb: undefined }, actuator);
}

function mekFrameRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (explicitNonMekUnitType(input.attackerUnitType)) {
    return blocked('Only Meks use improvised clubs', 'AttackerNotMek');
  }
  if (input.attackerIsQuad) {
    return blocked('Quad Meks cannot use a club', 'AttackerQuad');
  }
  if (input.attackerProne) {
    return blocked('Attacker is prone', 'AttackerProne');
  }
  return undefined;
}

/**
 * Both arms whole, unfired and working at the shoulder, each with a hand unless
 * `handExempt` says it does without (FindClubAction.java:96-106,
 * ClubAttackAction.java:383-407).
 */
function bothArmsRestriction(
  input: IPhysicalAttackInput,
  handExempt: (arm: Arm) => boolean,
): IPhysicalAttackRestriction | undefined {
  if (anyPunchArmDestroyed(input)) {
    return blocked('A club needs both arms', 'LimbMissing');
  }
  if ((input.weaponsFiredFromArm?.length ?? 0) > 0) {
    return blocked('Arm fired weapons this turn', 'WeaponFiredThisTurn');
  }
  for (const arm of ARMS) {
    if (armActuatorDown(input, arm, ActuatorType.SHOULDER)) {
      return blocked('Shoulder actuator destroyed', 'ShoulderDestroyed');
    }
    if (
      !handExempt(arm) &&
      (input.handActuatorPresent === false ||
        armActuatorDown(input, arm, ActuatorType.HAND))
    ) {
      return blocked('Hand actuator missing or destroyed', 'MissingActuator');
    }
  }
  return undefined;
}

/**
 * A standing Mek with two working arms, carrying no club or hand weapon, in a
 * hex that has something to take (FindClubAction.java:69-117). Sprinting,
 * evading and arm weapons already fired bar it as they bar other melee.
 */
export function canFindClub(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const state =
    attackerPhysicalStateRestriction(input) ?? mekFrameRestriction(input);
  if (state) return state;
  if (hasNoArms(input.unitQuirks ?? [])) {
    return blocked('No Arms quirk prevents picking up', 'NoArmsQuirk');
  }
  // Every hand weapon is a club to MegaMek (Entity.getClubs, Entity.java:5704).
  if (
    input.attackerCarriedClub ||
    carriedPhysicalWeapons(input.attackerCriticalSlots).length > 0
  ) {
    return blocked('Already carries a club', 'AttackerCarriesClub');
  }
  return (
    bothArmsRestriction(input, (arm) => hasClaw(input, arm)) ??
    (clubInHex(input)
      ? ALLOWED
      : blocked('No club lies in this hex', 'NoClubInHex'))
  );
}

/**
 * Swinging a carried improvised club takes both arms and strikes forward; claws
 * stand in for hands (ClubAttackAction.java:354-525).
 */
export function canClub(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  if (!input.attackerCarriedClub) {
    return blocked('Not carrying a club', 'WeaponNotCarried');
  }
  const frame = mekFrameRestriction(input);
  if (frame) return frame;
  const zweihander = zweihanderDeclarationRestriction(input);
  if (!zweihander.allowed) return zweihander;
  const claws = ARMS.some((arm) => hasClaw(input, arm));
  const arms = bothArmsRestriction(input, () => claws);
  if (arms) return arms;
  if (eitherArmCarryingCargo(input)) {
    return blocked('Arm is carrying cargo', 'AttackerCargoInteraction');
  }
  if (input.limbsUsedThisTurn?.some((limb) => limb.endsWith('Arm'))) {
    return blocked('Limb already used this turn', 'SameLimbUsedThisTurn');
  }
  const elevation = meleeWeaponElevationRestriction(input);
  if (elevation) return elevation;
  return input.targetArcFromTorso !== undefined &&
    input.targetArcFromTorso !== FiringArc.Front
    ? blocked('Target is not in the forward arc', 'TargetNotInArc')
    : ALLOWED;
}

/**
 * What a resolved order does to the attacker's club: a find that succeeded
 * picks one up; a tree trunk that lands, or any club that lands from a
 * two-handed Zweihander swing, is lost (TWGameManager.java:14738-14750).
 */
export function clubOutcome(
  input: IPhysicalAttackInput,
  result: Pick<IPhysicalAttackResult, 'hit'>,
): Pick<IPhysicalAttackResolvedPayload, 'foundClub' | 'clubLost'> {
  if (!result.hit) return {};
  if (input.attackType === 'find-club') {
    return { foundClub: clubInHex(input)?.type };
  }
  const lost =
    input.attackType === 'club' &&
    (input.attackerCarriedClub === 'tree' ||
      isTwoHandedZweihanderAttack(input));
  return lost ? { clubLost: true } : {};
}

function refused(
  input: IPhysicalAttackInput,
  restriction: IPhysicalAttackRestriction,
): IPhysicalToHitResult {
  return {
    baseToHit: input.pilotingSkill,
    finalToHit: Infinity,
    modifiers: [],
    allowed: false,
    restrictionReason: restriction.reason,
    restrictionReasonCode: restriction.reasonCode,
  };
}

/** Picking up is certain; only a girder has to be pulled free. */
export function calculateFindClubToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canFindClub(input);
  if (!restriction.allowed) return refused(input, restriction);
  const target = clubInHex(input)?.target;
  return target === undefined
    ? {
        baseToHit: AUTOMATIC_SUCCESS_TO_HIT,
        finalToHit: AUTOMATIC_SUCCESS_TO_HIT,
        modifiers: [],
        allowed: true,
        automaticHit: true,
        automaticHitReason: 'Picking up needs no roll.',
      }
    : { baseToHit: target, finalToHit: target, modifiers: [], allowed: true };
}

/**
 * Piloting -1 for a tree, girder or limb, the common melee modifiers, +2 for
 * each arm actuator gone on either arm, +2 with claws and -1 with AES in both
 * arms (ClubAttackAction.java:533-572).
 */
export function calculateClubToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canClub(input);
  if (!restriction.allowed) return refused(input, restriction);
  const automaticSuccess = gunEmplacementAutomaticSuccess(input);
  if (automaticSuccess) return automaticSuccess;

  const modifiers: IPhysicalModifier[] = [
    { name: 'Improvised club', value: -1, source: 'weapon' },
  ];
  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);
  for (const arm of ARMS) {
    if (armActuatorDown(input, arm, ActuatorType.UPPER_ARM)) {
      modifiers.push({
        name: 'Upper arm actuator destroyed',
        value: 2,
        source: 'actuator',
      });
    }
    if (armActuatorDown(input, arm, ActuatorType.LOWER_ARM)) {
      modifiers.push({
        name: 'Lower arm actuator missing or destroyed',
        value: 2,
        source: 'actuator',
      });
    }
  }
  if (ARMS.some((arm) => hasClaw(input, arm))) {
    modifiers.push({ name: 'Claws', value: 2, source: 'other' });
  }
  if (input.leftArmAesFunctional && input.rightArmAesFunctional) {
    modifiers.push({ name: 'AES', value: -1, source: 'other' });
  }
  return {
    baseToHit: input.pilotingSkill,
    finalToHit: modifiers.reduce(
      (total, { value }) => total + value,
      input.pilotingSkill,
    ),
    modifiers,
    allowed: true,
  };
}
