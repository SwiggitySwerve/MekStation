/**
 * Native construction families whose totals can be calculated directly from BLK
 * fields. Ground vehicles and ProtoMechs still need a mounted unit projection.
 * No editor estimates, cached totals or reference measurements are inputs.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { findBlkField } from '@/services/conversion/blkConstructionFields';

import { computeAerospaceConstructionMass } from './aerospace/sourceMass';
import {
  deriveBattleArmorSourceMass,
  type BattleArmorSourceQuantityKey,
  type BattleArmorTrooperMassTerms,
} from './battlearmor/sourceMassAdapter';
import {
  computeInfantrySourceConstruction,
  INFANTRY_ORIGINAL_ARMOR_POINTS,
} from './infantry/sourceWeight';

export interface IBlkSourceMass {
  readonly family: 'aerospace' | 'battleArmor' | 'infantry';
  readonly terms: Readonly<Record<string, number>>;
  readonly termGaps?: Readonly<Record<string, string>>;
  readonly quantityGaps?: Partial<Record<BattleArmorSourceQuantityKey, string>>;
  readonly weightExact?: number;
  readonly weightRounded?: number;
  readonly weightDesign?: number;
  readonly armorPoints?: number;
  readonly troopers?: readonly BattleArmorTrooperMassTerms[];
  readonly unresolved?: readonly string[];
  readonly unavailable?: string;
}

/**
 * The BLK parser requires a UnitType block. A few older projections carry
 * selected raw tags only, so their totals cannot be verified as native BLK.
 */
export function hasNativeBlkHeader(
  source: Pick<IBlkDocument, 'rawTags'>,
): boolean {
  return findBlkField(source.rawTags, 'UnitType') !== undefined;
}

export function measureBlkSourceMass(
  document: IBlkDocument,
): IBlkSourceMass | undefined {
  if (document.unitType === 'Infantry') {
    const result = computeInfantrySourceConstruction(document);
    return result.available
      ? { family: 'infantry', ...result }
      : {
          family: 'infantry',
          terms: {},
          // Protection is a damage divisor independent of payload mass.
          armorPoints: INFANTRY_ORIGINAL_ARMOR_POINTS,
          quantityGaps: { weightDesign: result.reason },
          unresolved: result.unresolved,
          unavailable: result.reason,
        };
  }
  if (document.unitType === 'BattleArmor') {
    const result = deriveBattleArmorSourceMass(document);
    return {
      family: 'battleArmor',
      ...result.quantities,
      terms: result.terms,
      termGaps: result.termGaps,
      quantityGaps: result.quantityGaps,
      troopers: result.troopers,
      unresolved: result.unresolved,
      unavailable: result.unavailable,
    };
  }

  const result = computeAerospaceConstructionMass(document);
  if (!result) return undefined;
  const base = {
    family: 'aerospace' as const,
    weightDesign: document.tonnage,
    terms: { ...result.terms },
  };
  if (result.available) {
    return {
      ...base,
      weightExact: result.exact,
      weightRounded: result.rounded,
    };
  }
  return {
    ...base,
    unresolved: result.unresolved,
    ...(Object.keys(base.terms).length
      ? { termGaps: { weightTotal: result.reason } }
      : { unavailable: result.reason }),
  };
}

export function incompleteSourceMassReason(
  mass: IBlkSourceMass,
): string | undefined {
  if (mass.weightRounded !== undefined && mass.weightDesign !== undefined)
    return undefined;
  return (
    [
      ...new Set(
        [
          mass.unavailable,
          mass.quantityGaps?.weightDesign,
          mass.quantityGaps?.weightRounded,
          ...Object.values(mass.termGaps ?? {}),
          ...(mass.unresolved ?? []),
        ].filter(Boolean),
      ),
    ].join('; ') || 'Required construction inputs are missing'
  );
}
