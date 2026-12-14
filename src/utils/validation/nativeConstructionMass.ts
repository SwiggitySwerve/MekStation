import type { IBlkSourceMass } from '@/utils/construction/blkSourceMass';

import { incompleteSourceMassReason } from '@/utils/construction/blkSourceMass';

import { isUnitOverweight } from './unitWeight';

// Preserve fractional kilograms in diagnostics, including the trailing .0
// used by TestEntity.java:1083-1086 at MegaMek 48fcb2f64.
function tons(weight: number): string {
  return Number.isInteger(weight) ? weight.toFixed(1) : String(weight);
}

export function constructionWeightErrors(
  mass: IBlkSourceMass,
  sourceType: string,
): string[] {
  const design = mass.weightDesign;
  const weight = mass.weightRounded;
  if (design === undefined || weight === undefined) {
    return [
      `Construction weight unavailable: ${incompleteSourceMassReason(mass)}`,
    ];
  }

  // TestInfantry.java:176-307: the platoon derives its design weight. Its
  // construction verdict doesn't compare that quantity to a tonnage tag.
  if (mass.family === 'infantry') return [];
  const errors: string[] = [];
  if (isUnitOverweight(weight, design, { unitType: sourceType })) {
    const prefix = mass.family === 'battleArmor' ? 'Squad ' : '';
    errors.push(
      `${prefix}Weight: ${tons(weight)} is greater than ${tons(design)}`,
    );
  }

  // MegaMek 48fcb2f64 TestBattleArmor.java:1033-1063,1293-1314.
  // Index zero is the squad. The individual checks start at one and stop
  // before squadSize, and do not use the squad's overweight tolerance.
  const troopers = mass.troopers;
  if (mass.family === 'battleArmor' && troopers?.length) {
    const perSuit = design / troopers.length;
    for (const { trooperIndex, total } of troopers) {
      if (trooperIndex > 0 && isUnitOverweight(total, perSuit)) {
        errors.push(
          `Trooper ${trooperIndex} Weight: ${tons(total)} is greater than ${tons(perSuit)}`,
        );
      }
    }
  }
  return errors;
}
