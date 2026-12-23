import type { IBlkSourceMass } from '@/utils/construction/blkSourceMass';

import {
  constructionCharge,
  incompleteSourceMassReason,
} from '@/utils/construction/blkSourceMass';
import { formatTonnage } from '@/utils/physical/tonnage';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

import {
  assessUnitWeight,
  assessWeightCap,
  usesKilogramStandard,
} from './unitWeight';

// Preserve actual measured kilograms in Battle Armor per-trooper diagnostics
// (MegaMek 48fcb2f64 TestBattleArmor.java:1053-1059,1304) without 0.01 t coarsening.
function formatMeasuredKgTons(weight: number): string {
  const kgTons = roundWeightToNearestKg(weight);
  return Number.isInteger(kgTons) ? kgTons.toFixed(1) : String(kgTons);
}

export function constructionWeightErrors(
  mass: IBlkSourceMass,
  sourceType: string,
): string[] {
  const design = mass.weightDesign;
  const weight = constructionCharge(mass);
  if (design === undefined || weight === undefined) {
    return [
      `Construction weight unavailable: ${incompleteSourceMassReason(mass)}`,
    ];
  }

  // TestInfantry.java:176-307: the platoon derives its design weight. Its
  // construction verdict doesn't compare that quantity to a tonnage tag.
  if (mass.family === 'infantry') return [];
  const errors: string[] = [];
  const context = { unitType: sourceType };
  const squadAssessment = assessUnitWeight(weight, design, context);
  if (
    !Number.isFinite(squadAssessment.allocated) ||
    !Number.isFinite(squadAssessment.design)
  ) {
    const prefix = mass.family === 'battleArmor' ? 'Squad ' : '';
    errors.push(`${prefix}Construction weight unavailable: invalid mass`);
  } else if (squadAssessment.overweight) {
    const prefix = mass.family === 'battleArmor' ? 'Squad ' : '';
    const format = usesKilogramStandard(design, context)
      ? formatMeasuredKgTons
      : (tons: number) => formatTonnage(tons, 1);
    errors.push(
      `${prefix}Weight: ${format(squadAssessment.allocated)} is greater than ${format(squadAssessment.design)}`,
    );
  }

  // MegaMek 48fcb2f64 TestBattleArmor.java:1033-1063,1293-1314.
  // Index zero is the squad. The individual checks start at one and stop
  // before squadSize, and do not use the squad's overweight tolerance.
  const troopers = mass.troopers;
  if (mass.family === 'battleArmor' && troopers?.length) {
    const perSuit = design / troopers.length;
    for (const { trooperIndex, total } of troopers) {
      if (trooperIndex <= 0) continue;
      const assessment = assessWeightCap(total, perSuit, 'kilogram');
      if (
        !Number.isFinite(assessment.allocated) ||
        !Number.isFinite(assessment.design)
      ) {
        errors.push(
          `Trooper ${trooperIndex} Weight unavailable: invalid Battle Armor trooper mass`,
        );
      } else if (assessment.overweight) {
        errors.push(
          `Trooper ${trooperIndex} Weight: ${formatMeasuredKgTons(total)} is greater than ${formatMeasuredKgTons(perSuit)}`,
        );
      }
    }
  }
  return errors;
}
