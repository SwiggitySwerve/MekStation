import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import {
  sameAssignedDesignIdentity,
  type IAssignedDesignSubject,
} from '@/types/campaign/AssignedDesign';
import {
  isSkirmishFamily,
  smallUnitRefusal,
} from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';

/**
 * What the campaign's stored assignment says about one roster instance
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * - `bound`: a stored copy the combat parsers accept; it stands in for a
 *   catalog entry the library or catalog no longer lists.
 * - `refused`: the assignment read was refused; the unit cannot launch.
 * - `pending`: the copy is still being read.
 *
 * An unbound unit has no verdict and keeps the catalog rules.
 */
export type AssignedDesignVerdict =
  | { readonly kind: 'bound' }
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'pending' };

export interface IAssignedDesignEntry {
  /** The identity the verdict was read for. */
  readonly unit: AssignedDesignUnit;
  readonly verdict: AssignedDesignVerdict;
}

/** Verdicts for one campaign, keyed by roster `unitId`, never by ref. */
export interface IAssignedDesignAdmissions {
  readonly campaignId: string;
  readonly units: ReadonlyMap<string, IAssignedDesignEntry>;
}

/**
 * The verdict for exactly this instance of this campaign, or undefined.
 * A verdict read for another campaign, another unit id, or an identity the
 * roster unit no longer carries says nothing about this unit.
 */
export function assignedDesignVerdictFor(
  admissions: IAssignedDesignAdmissions | undefined,
  campaignId: string | undefined,
  unit: IAssignedDesignSubject,
): AssignedDesignVerdict | undefined {
  if (!admissions || !campaignId || admissions.campaignId !== campaignId)
    return undefined;
  const entry = admissions.units.get(unit.unitId);
  return entry && sameAssignedDesignIdentity(entry.unit, unit)
    ? entry.verdict
    : undefined;
}

export function hasPendingAssignedDesigns(
  admissions: IAssignedDesignAdmissions | undefined,
): boolean {
  if (!admissions) return false;
  for (const entry of admissions.units.values())
    if (entry.verdict.kind === 'pending') return true;
  return false;
}

/** The copy can field only if its family is supported and its construction parses. */
export function verifyAssignedCombatDesign(
  unitRef: string | undefined,
  result: Extract<AssignedDesignResult, { kind: 'bound' }>,
): Extract<AssignedDesignVerdict, { kind: 'bound' | 'refused' }> {
  if (
    !unitRef ||
    !matchesAssignedConstruction(unitRef, result.unitSource, result.design)
  )
    return {
      kind: 'refused',
      message: 'The stored design identity does not match the roster.',
    };
  const { family } = parseUnitReference(unitRef);
  const smallUnit = smallUnitRefusal('This unit', 'campaign', family);
  if (smallUnit) return { kind: 'refused', message: smallUnit };
  if (!isSkirmishFamily(family))
    return {
      kind: 'refused',
      message: 'This unit family cannot enter combat.',
    };
  if (
    result.unitSource === 'custom' &&
    !parseCustomCombatDefinition(result.design, unitRef)
  )
    return {
      kind: 'refused',
      message: 'The stored design cannot be used in combat.',
    };
  return { kind: 'bound' };
}
