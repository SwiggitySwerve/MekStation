/**
 * The one reading of which hand weapons a 'Mech holds, in which arm, and
 * whether they still work: its critical slots, which battle state keeps
 * current. A unit without a slot manifest holds nothing.
 */
import type { CriticalSlotManifest } from '../criticalHitResolution';

import {
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from './types';

/** Slot names, without their tech base, spacing or pod marker. */
const ATTACK_TYPE_BY_SLOT_NAME: Readonly<Record<string, PhysicalAttackType>> = {
  hatchet: 'hatchet',
  sword: 'sword',
  mace: 'mace',
  lance: 'lance',
  retractableblade: 'retractable-blade',
  flail: 'flail',
  wreckingball: 'wrecking-ball',
  // An inactive vibroblade hits, rolls and strengthens as a sword does
  // (ClubAttackAction.java:132-144, 244-250). Switching it on is not built.
  smallvibroblade: 'sword',
  mediumvibroblade: 'sword',
  largevibroblade: 'sword',
};

export interface ICarriedPhysicalWeapon {
  readonly attackType: PhysicalAttackType;
  readonly limb: PhysicalAttackLimb;
  /** Any of its slots destroyed, breached or gone (ClubAttackAction.java:470). */
  readonly damaged: boolean;
}

function attackTypeOfSlot(name: string): PhysicalAttackType | undefined {
  const key = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/^(is|clan|cl)/, '');
  return ATTACK_TYPE_BY_SLOT_NAME[key];
}

export function isPhysicalWeaponAttack(
  attackType: PhysicalAttackType,
): boolean {
  return (
    SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES as readonly PhysicalAttackType[]
  ).includes(attackType);
}

/** Every hand weapon in the arms, the right arm's first. */
export function carriedPhysicalWeapons(
  manifest: CriticalSlotManifest | undefined,
): readonly ICarriedPhysicalWeapon[] {
  const arms = [
    ['rightArm', manifest?.right_arm],
    ['leftArm', manifest?.left_arm],
  ] as const;
  return arms.flatMap(([limb, slots = []]) => {
    const damaged = new Map<PhysicalAttackType, boolean>();
    for (const slot of slots) {
      const attackType = attackTypeOfSlot(slot.componentName);
      if (!attackType) continue;
      damaged.set(
        attackType,
        damaged.get(attackType) === true ||
          slot.destroyed ||
          slot.missing === true ||
          slot.breached === true,
      );
    }
    return Array.from(damaged, ([attackType, isDamaged]) => ({
      attackType,
      limb,
      damaged: isDamaged,
    }));
  });
}

/** The arm an order that names none swings with: a working one if it can. */
export function carriedWeaponLimb(
  manifest: CriticalSlotManifest | undefined,
  attackType: PhysicalAttackType,
): PhysicalAttackLimb | undefined {
  const holding = carriedPhysicalWeapons(manifest).filter(
    (weapon) => weapon.attackType === attackType,
  );
  return (holding.find((weapon) => !weapon.damaged) ?? holding[0])?.limb;
}
