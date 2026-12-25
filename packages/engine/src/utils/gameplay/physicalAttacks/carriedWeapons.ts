/**
 * The one reading of which hand weapons and industrial tools a 'Mech mounts,
 * where, and whether they still work: its critical slots, which battle state
 * keeps current. A unit without a slot manifest holds nothing.
 */
import { entryAt } from '@/utils/indexed';

import type {
  CriticalSlotManifest,
  ICriticalSlotEntry,
} from '../criticalHitResolution/types';

import {
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  type PhysicalAttackLimb,
  type PhysicalOrderLimb,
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
  backhoe: 'backhoe',
  chainsaw: 'chainsaw',
  dualsaw: 'dual-saw',
  combine: 'combine',
  miningdrill: 'mining-drill',
  heavydutypiledriver: 'pile-driver',
  rockcutter: 'rock-cutter',
  spotwelder: 'spot-welder',
  chainwhip: 'chain-whip',
  // An inactive vibroblade hits, rolls and strengthens as a sword does
  // (ClubAttackAction.java:132-144, 244-250).
  smallvibroblade: 'sword',
  mediumvibroblade: 'sword',
  largevibroblade: 'sword',
};

/**
 * Industrial tools strike without a hand actuator
 * (ClubAttackAction.java:362-379).
 */
const INDUSTRIAL_TOOLS: ReadonlySet<PhysicalAttackType> = new Set([
  'backhoe',
  'chainsaw',
  'dual-saw',
  'combine',
  'mining-drill',
  'pile-driver',
  'rock-cutter',
  'spot-welder',
]);

export function isIndustrialTool(attackType: PhysicalAttackType): boolean {
  return INDUSTRIAL_TOOLS.has(attackType);
}

/** Where a weapon can be, the right arm's first. */
const MOUNTS = [
  ['rightArm', 'right_arm'],
  ['leftArm', 'left_arm'],
  ['leftTorso', 'left_torso'],
  ['rightTorso', 'right_torso'],
  ['centerTorso', 'center_torso'],
] as const;

export type PhysicalWeaponLocation = (typeof MOUNTS)[number][1];

/** The critical slot location a weapon limb names; none for a leg. */
export function weaponLocationOfLimb(
  limb: PhysicalAttackLimb | null | undefined,
): PhysicalWeaponLocation | undefined {
  return MOUNTS.find(([candidate]) => candidate === limb)?.[1];
}

export function isTorsoLimb(
  limb: PhysicalOrderLimb | null | undefined,
): boolean {
  return (
    limb === 'leftTorso' || limb === 'rightTorso' || limb === 'centerTorso'
  );
}

export interface ICarriedPhysicalWeapon {
  readonly attackType: PhysicalAttackType;
  readonly limb: PhysicalAttackLimb;
  /** Any of its slots destroyed, breached or gone (ClubAttackAction.java:470). */
  readonly damaged: boolean;
  /** A torso mount that faces backwards (ClubAttackAction.java:498-501). */
  readonly rear: boolean;
}

/** A slot name without tech base, spacing, punctuation or pod marker. */
export function slotKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/^(is|clan|cl)/, '');
}

function slotBroken(slot: ICriticalSlotEntry): boolean {
  return slot.destroyed || slot.missing === true || slot.breached === true;
}

/** Active damage and heat of each vibroblade size, by slot name. */
const VIBROBLADES: Readonly<
  Record<string, { readonly damage: number; readonly heat: number }>
> = {
  // ClubAttackAction.java:133-140, MekWithArms.java:258-265.
  smallvibroblade: { damage: 7, heat: 3 },
  mediumvibroblade: { damage: 10, heat: 5 },
  largevibroblade: { damage: 14, heat: 7 },
};

/** The vibroblade in an arm, if it still works. */
export function vibrobladeIn(
  manifest: CriticalSlotManifest | undefined,
  location: string | undefined,
):
  | { readonly damage: number; readonly heat: number; readonly active: boolean }
  | undefined {
  const slots = (manifest?.[location ?? ''] ?? []).filter(
    (slot) => VIBROBLADES[slotKey(slot.componentName)],
  );
  const [first] = slots;
  if (!first || slots.some(slotBroken)) return undefined;
  return {
    ...entryAt(VIBROBLADES, slotKey(first.componentName)),
    active: first.vibrobladeActive === true,
  };
}

/** The manifest with the vibroblade of one arm switched. */
export function withVibrobladeSwitched(
  manifest: CriticalSlotManifest,
  location: string,
  on: boolean,
): CriticalSlotManifest {
  return {
    ...manifest,
    [location]: (manifest[location] ?? []).map((slot) =>
      VIBROBLADES[slotKey(slot.componentName)]
        ? { ...slot, vibrobladeActive: on }
        : slot,
    ),
  };
}

export function isPhysicalWeaponAttack(
  attackType: PhysicalAttackType,
): boolean {
  // An improvised club swings by the hand weapons' rules (ClubAttackAction).
  return (
    attackType === 'club' ||
    (
      SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES as readonly PhysicalAttackType[]
    ).includes(attackType)
  );
}

/** Every weapon in the arms and every torso tool, the right arm's first. */
export function carriedPhysicalWeapons(
  manifest: CriticalSlotManifest | undefined,
): readonly ICarriedPhysicalWeapon[] {
  return MOUNTS.flatMap(([limb, location]) => {
    const found = new Map<PhysicalAttackType, ICarriedPhysicalWeapon>();
    for (const slot of manifest?.[location] ?? []) {
      const attackType =
        slot.vibrobladeActive === true
          ? 'vibroblade'
          : ATTACK_TYPE_BY_SLOT_NAME[slotKey(slot.componentName)];
      if (!attackType) continue;
      // Only tools and wrecking balls strike from a torso.
      if (
        isTorsoLimb(limb) &&
        !isIndustrialTool(attackType) &&
        attackType !== 'wrecking-ball'
      ) {
        continue;
      }
      found.set(attackType, {
        attackType,
        limb,
        damaged: found.get(attackType)?.damaged === true || slotBroken(slot),
        rear: /\(r\)/i.test(slot.componentName),
      });
    }
    return Array.from(found.values());
  });
}

/** The mount an order that names none swings with: a working one if it can. */
export function carriedWeaponLimb(
  manifest: CriticalSlotManifest | undefined,
  attackType: PhysicalAttackType,
): PhysicalAttackLimb | undefined {
  const holding = carriedPhysicalWeapons(manifest).filter(
    (weapon) => weapon.attackType === attackType,
  );
  return (holding.find((weapon) => !weapon.damaged) ?? holding[0])?.limb;
}
