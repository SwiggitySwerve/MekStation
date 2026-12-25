import { unitTechLabel } from '@/utils/unit/unitTechLabel';

import type { IUnitIndexEntry, IUnitQueryCriteria } from '../core/types';

/** Whether an index entry meets every criterion given. The family is not checked: it picks the index. */
export function matchesUnitCriteria(
  entry: IUnitIndexEntry,
  criteria: Omit<IUnitQueryCriteria, 'family'>,
): boolean {
  const { techBase, era, weightClass, unitType, minTonnage, maxTonnage } =
    criteria;
  return (
    (techBase === undefined || unitTechLabel(entry) === techBase) &&
    (era === undefined || entry.era === era) &&
    (weightClass === undefined || entry.weightClass === weightClass) &&
    (unitType === undefined || entry.unitType === unitType) &&
    !(minTonnage !== undefined && entry.tonnage < minTonnage) &&
    !(maxTonnage !== undefined && entry.tonnage > maxTonnage)
  );
}
