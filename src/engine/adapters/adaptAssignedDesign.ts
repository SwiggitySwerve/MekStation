/** @spec openspec/specs/unit-entity-model/spec.md */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import type { IAdaptedUnit, IAdaptUnitOptions } from '../types';

import {
  adaptCustomCombatDesign,
  adaptUnitFromData,
} from './CompendiumAdapter';

type BoundAssignedDesign = Extract<AssignedDesignResult, { kind: 'bound' }>;

/** A pinned construction and its source, without the binding's digest. */
export type AssignedConstruction = BoundAssignedDesign extends infer T
  ? T extends BoundAssignedDesign
    ? Pick<T, 'unitSource' | 'design'>
    : never
  : never;

/**
 * Synchronously adapt a pinned construction. Throws when the design does not
 * match `unitRef`, or when a saved custom design is invalid or unsupported for
 * combat; custom results carry the validated snapshot as
 * `customUnitDefinition`, exactly as `adaptUnit` returns them.
 */
export function adaptAssignedConstruction(
  unitRef: string,
  construction: AssignedConstruction,
  options: IAdaptUnitOptions = {},
): IAdaptedUnit {
  if (
    !matchesAssignedConstruction(
      unitRef,
      construction.unitSource,
      construction.design,
      options.family,
    )
  )
    throw new Error(`Assigned design does not match ${unitRef}.`);
  const reference = parseUnitReference(unitRef, options.family);
  if (construction.unitSource === 'custom')
    // The custom branch of `adaptUnit`, reading the pinned design instead.
    return adaptCustomCombatDesign(
      unitRef,
      reference,
      construction.design,
      options,
    );
  const design: IFullUnit = construction.design;
  return adaptUnitFromData(design, { ...options, family: reference.family });
}

/** Preserve custom snapshot validation and keep built-ins out of custom events. */
export async function adaptAssignedDesign(
  unitRef: string,
  assignment: BoundAssignedDesign,
  options: IAdaptUnitOptions = {},
): Promise<IAdaptedUnit | null> {
  return adaptAssignedConstruction(unitRef, assignment, options);
}
