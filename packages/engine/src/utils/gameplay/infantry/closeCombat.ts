/**
 * What prosthetics, implants and beast mounts add to a platoon's fire in its
 * own hex. MegaMek 48fcb2f64.
 */
import type { IInfantryMovementTraits } from '@/types/gameplay/HexGridInterfaces';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import { PROSTHETIC_DAMAGE } from '@/utils/construction/infantry/infantryBVFactors';
import {
  INFANTRY_BEAST_SIZE_SPECS,
  type IInfantryMountDefinition,
} from '@/utils/construction/infantry/infantryMounts';
import { entryAt } from '@/utils/indexed';

import { hasSPA } from '../spaModifiers/canonicalize';

/** ProstheticEnhancementType.java:54-61: these add +2 to hit. */
const MELEE_PROSTHETICS: ReadonlySet<string> = new Set([
  'BLADE',
  'SHOCKER',
  'VIBROBLADE',
  'RUMAL_GARROTE',
]);

/** ProstheticEnhancementType.java:44-65: these hurt conventional infantry only. */
const ANTI_INFANTRY_PROSTHETICS: ReadonlySet<string> = new Set([
  'SONIC_STUNNER',
  'BLADE',
  'SHOCKER',
  'RUMAL_GARROTE',
  'CLIMBING_CLAWS',
]);

type CloseCombatFacts = Pick<
  ISmallUnitWeaponFacts,
  | 'prostheticDamage'
  | 'prostheticAntiInfantryDamage'
  | 'extraLimbDamage'
  | 'extraLimbAntiInfantryDamage'
  | 'prostheticToHit'
  | 'mountDamage'
  | 'mountBurstDice'
  | 'prostheticAntiMek'
>;

/**
 * ProstheticEnhancementType.java:62-63: what these take off a leg or swarm
 * attack's target number.
 */
const ANTI_MEK_PROSTHETICS: Readonly<Record<string, number>> = {
  GRAPPLER: -2,
  CLIMBING_CLAWS: -1,
};

/** The small arms line of a platoon, which carries what it was built with. */
export function platoonLine(unit: {
  readonly smallUnitWeaponsById?: Readonly<
    Record<string, ISmallUnitWeaponFacts>
  >;
}): ISmallUnitWeaponFacts | undefined {
  return Object.values(unit.smallUnitWeaponsById ?? {}).find(
    (facts) =>
      facts.carriedBy === 'platoon' && facts.damagePerTrooper !== undefined,
  );
}

/** What a platoon's line records of its prosthetics and its beast. */
export function closeCombatFacts({
  prosthetics = {},
  prostheticCounts = {},
  mount,
}: {
  readonly prosthetics?: Readonly<Record<string, string>>;
  readonly prostheticCounts?: Readonly<Record<string, number>>;
  readonly mount?: IInfantryMountDefinition;
}): CloseCombatFacts {
  // Enhanced limbs and extraneous ones are separate implants, each with its
  // own ability (InfantryWeaponHandler.java:129-219).
  const enhanced = { any: 0, antiInfantry: 0 };
  const extra = { any: 0, antiInfantry: 0 };
  let melee = false;
  // The best one bonus counts, and only with an enhanced limb among the
  // regular slots (Compute.java:5977-5989, ConvInfantry.java:2334-2351).
  let antiMek = 0;
  let enhancedLimb = false;
  for (const [slot, name] of Object.entries(prosthetics)) {
    const count = prostheticCounts[slot] ?? 0;
    if (count <= 0) continue;
    const damage = entryAt(PROSTHETIC_DAMAGE, name) * count;
    const limbs = slot.startsWith('extraneous') ? extra : enhanced;
    if (ANTI_INFANTRY_PROSTHETICS.has(name)) limbs.antiInfantry += damage;
    else limbs.any += damage;
    melee ||= MELEE_PROSTHETICS.has(name);
    antiMek = Math.min(antiMek, ANTI_MEK_PROSTHETICS[name] ?? 0);
    enhancedLimb ||= !slot.startsWith('extraneous');
  }
  return {
    ...(enhancedLimb && antiMek < 0 && { prostheticAntiMek: antiMek }),
    ...(enhanced.any > 0 && { prostheticDamage: enhanced.any }),
    ...(enhanced.antiInfantry > 0 && {
      prostheticAntiInfantryDamage: enhanced.antiInfantry,
    }),
    ...(extra.any > 0 && { extraLimbDamage: extra.any }),
    ...(extra.antiInfantry > 0 && {
      extraLimbAntiInfantryDamage: extra.antiInfantry,
    }),
    ...(melee && { prostheticToHit: 2 }),
    ...(mount &&
      mount.vehicleDamage > 0 && { mountDamage: mount.vehicleDamage }),
    ...(mount &&
      mount.burstDamage > 0 && { mountBurstDice: mount.burstDamage }),
  };
}

/** A beast's own limits on the move. */
export function beastMountLimits(
  mount: IInfantryMountDefinition,
): NonNullable<IInfantryMovementTraits['mount']> {
  return {
    buildingMP: INFANTRY_BEAST_SIZE_SPECS[mount.size].buildingMP,
    maxWaterDepth: mount.maxWaterDepth,
  };
}

/** Whether the unit may use the enhanced prosthetic limbs it was built with. */
export function hasEnhancedProsthetics(abilities: readonly string[]): boolean {
  return hasSPA(abilities, 'pl_enhanced') || hasSPA(abilities, 'pl_ienhanced');
}

/**
 * The extra damage of one infantry weapon hit at range 0
 * (InfantryWeaponHandler.java:129-244): per trooper from TSM implants,
 * enhanced prosthetics, extraneous limbs and the prosthetic tail, and once per platoon from the
 * beast, which rolls its burst dice against conventional infantry and does its
 * fixed damage to anything else.
 */
export function sameHexFire(
  facts: ISmallUnitWeaponFacts,
  abilities: readonly string[],
  targetIsPlatoon: boolean,
): {
  readonly perTrooper: number;
  readonly flat: number;
  readonly burstDice: number;
} {
  const prosthetics = hasEnhancedProsthetics(abilities)
    ? (facts.prostheticDamage ?? 0) +
      (targetIsPlatoon ? (facts.prostheticAntiInfantryDamage ?? 0) : 0)
    : 0;
  const extraLimbs = hasSPA(abilities, 'pl_extra_limbs')
    ? (facts.extraLimbDamage ?? 0) +
      (targetIsPlatoon ? (facts.extraLimbAntiInfantryDamage ?? 0) : 0)
    : 0;
  return {
    perTrooper:
      (hasSPA(abilities, 'tsm_implant') ? 0.14 : 0) +
      prosthetics +
      extraLimbs +
      // Only a platoon can have the tail; a suit's line is not one.
      (facts.carriedBy === 'platoon' && hasSPA(abilities, 'pl_tail')
        ? 0.21
        : 0),
    flat: targetIsPlatoon ? 0 : (facts.mountDamage ?? 0),
    burstDice: targetIsPlatoon ? (facts.mountBurstDice ?? 0) : 0,
  };
}
