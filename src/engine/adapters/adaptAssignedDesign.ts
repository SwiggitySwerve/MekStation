import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import type { IAdaptedUnit, IAdaptUnitOptions } from '../types';

import { adaptUnit, adaptUnitFromData } from './CompendiumAdapter';

/** Preserve custom snapshot validation and keep built-ins out of custom events. */
export async function adaptAssignedDesign(
  unitRef: string,
  assignment: Extract<AssignedDesignResult, { kind: 'bound' }>,
  options: IAdaptUnitOptions = {},
): Promise<IAdaptedUnit | null> {
  if (
    !matchesAssignedConstruction(
      unitRef,
      assignment.unitSource,
      assignment.design,
      options.family,
    )
  )
    throw new Error(`Assigned design does not match ${unitRef}.`);
  if (assignment.unitSource === 'custom')
    return adaptUnit(unitRef, options, () => assignment.design);
  const { family } = parseUnitReference(unitRef, options.family);
  return adaptUnitFromData(assignment.design, { ...options, family });
}
