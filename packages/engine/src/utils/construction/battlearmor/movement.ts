/**
 * Battle Armor Movement Utilities
 *
 * BV movement, and the most MP a suit may be built with.
 */

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BAWeightClass } from '@/types/unit/BattleArmorInterfaces';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';

// Java internal and lookup names, EquipmentTypeLookup.java:97-103 and
// MiscType.java:11906-12035 (pin 48fcb2f64).
const nameSet = (...names: string[]) =>
  new Set(names.map((name) => name.toLowerCase()));
export const MYOMER_BOOSTER = nameSet(
  'CLBAMyomerBooster',
  'CLBAMB',
  'BAMyomerBooster',
);
const MECHANICAL_JUMP_BOOSTER = nameSet(
  'BAMechanicalJumpBooster',
  'ISMechanicalJumpBooster',
  'CLMechanicalJumpBooster',
);
const PARTIAL_WING = nameSet('BAPartialWing');
const JUMP_BOOSTER = nameSet(
  'BAJumpBooster',
  'ISBAJumpBooster',
  'CLBAJumpBooster',
);

const isHeavySuit = (weightClass: BAWeightClass): boolean =>
  weightClass === BAWeightClass.HEAVY || weightClass === BAWeightClass.ASSAULT;

/**
 * Movement for BA battle value: BattleArmor.java:446-567 under
 * MPCalculationSetting.BV_CALCULATION (no DWP or burden), with UMU MP from
 * the jumping MP of UMU suits (Infantry.java:301-308, BVCalculator.java:307-343).
 */
export function battleArmorBVMovement(input: {
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP?: number;
  readonly umuMotion: boolean;
  readonly weightClass: BAWeightClass;
  /** Native equipment names, without mount qualifiers. */
  readonly equipment: readonly string[];
}): { groundMP: number; jumpMP: number; umuMP: number } {
  const names = input.equipment.map((name) => name.toLowerCase());
  const has = (set: ReadonlySet<string>) => names.some((n) => set.has(n));
  const mechanicalBooster = has(MECHANICAL_JUMP_BOOSTER);
  const heavy = isHeavySuit(input.weightClass);
  const groundMP =
    input.groundMP +
    (has(MYOMER_BOOSTER) ? (heavy ? 1 : 2) : mechanicalBooster ? 1 : 0);
  let jumpMP = input.umuMotion ? 0 : input.jumpMP;
  if (jumpMP === 0 && mechanicalBooster) jumpMP = 1;
  if (jumpMP > 0 && has(PARTIAL_WING)) jumpMP++;
  if (jumpMP > 0 && has(JUMP_BOOSTER)) jumpMP++;
  // The data model keeps a UMU suit's MP in jumpMP (BLK jumpingMP).
  const umuMP = input.umuMotion
    ? Math.max(input.umuMP ?? 0, input.jumpMP)
    : (input.umuMP ?? 0);
  return { groundMP, jumpMP, umuMP };
}

/** A suit's movement as the editor holds it. */
export interface BattleArmorMovementInput {
  readonly motionType: SquadMotionType;
  readonly weightClass: BAWeightClass;
  readonly chassisType: BattleArmorChassisType;
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
  readonly hasMechanicalJumpBoosters: boolean;
  /** Native equipment names, without mount qualifiers. */
  readonly equipment: readonly string[];
}

/** VTOL movement needs two legs and at most Medium class. */
export function battleArmorCanFly({
  weightClass,
  chassisType,
}: Pick<BattleArmorMovementInput, 'weightClass' | 'chassisType'>): boolean {
  return (
    chassisType !== BattleArmorChassisType.QUAD && !isHeavySuit(weightClass)
  );
}

/** Most UMU and VTOL MP by class (BattleArmor.java:1525-1542). */
const MOST_UMU_MP: Readonly<Record<BAWeightClass, number>> = {
  [BAWeightClass.PA_L]: 5,
  [BAWeightClass.LIGHT]: 5,
  [BAWeightClass.MEDIUM]: 4,
  [BAWeightClass.HEAVY]: 3,
  [BAWeightClass.ASSAULT]: 2,
};
const MOST_VTOL_MP: Readonly<Record<BAWeightClass, number>> = {
  [BAWeightClass.PA_L]: 7,
  [BAWeightClass.LIGHT]: 6,
  [BAWeightClass.MEDIUM]: 5,
  [BAWeightClass.HEAVY]: 0,
  [BAWeightClass.ASSAULT]: 0,
};

/**
 * The most MP a suit may be built with, before what its equipment adds in
 * play: BattleArmor.getMaximumWalkMP and getMaximumJumpMP
 * (BattleArmor.java:1520-1595), which TestBattleArmor.correctMovement reads.
 * Equipment that adds MP raises the limit by as much. `special` is jump, VTOL
 * or UMU MP, whichever the motion type uses.
 */
export function battleArmorMovementLimits(
  input: Omit<BattleArmorMovementInput, 'groundMP' | 'jumpMP' | 'umuMP'>,
): { ground: number; special: number } {
  const { motionType, weightClass } = input;
  const names = input.equipment.map((name) => name.toLowerCase());
  const has = (set: ReadonlySet<string>) => names.some((n) => set.has(n));
  const quad = input.chassisType === BattleArmorChassisType.QUAD;
  const heavy = isHeavySuit(weightClass);
  const base = heavy ? 2 : 3;

  const ground =
    base +
    (quad ? 2 : 0) +
    (input.hasMechanicalJumpBoosters || has(MECHANICAL_JUMP_BOOSTER) ? 1 : 0) +
    (has(MYOMER_BOOSTER) ? (heavy ? 1 : 2) : 0);
  if (quad) return { ground, special: 0 };

  const special =
    motionType === SquadMotionType.UMU
      ? MOST_UMU_MP[weightClass]
      : motionType === SquadMotionType.VTOL
        ? MOST_VTOL_MP[weightClass]
        : base;
  return {
    ground,
    special: special + (has(JUMP_BOOSTER) || has(PARTIAL_WING) ? 1 : 0),
  };
}

/** What a suit's MP break, by the field that holds them. */
export function battleArmorMovementErrors(
  input: BattleArmorMovementInput,
): { field: 'groundMP' | 'jumpMP' | 'umuMP'; message: string }[] {
  const { ground, special } = battleArmorMovementLimits(input);
  const umu = input.motionType === SquadMotionType.UMU;
  return (
    [
      ['groundMP', 'ground', ground],
      ['jumpMP', 'jump', special],
      // Only a UMU suit's jumping MP are UMU MP.
      ['umuMP', 'UMU', umu ? special : 0],
    ] as const
  )
    .filter(([field, , most]) => input[field] > most)
    .map(([field, label, most]) => ({
      field,
      message:
        most > 0
          ? `${input.weightClass} class ${label} MP cap is ${most}`
          : `This suit cannot have ${label} MP`,
    }));
}
