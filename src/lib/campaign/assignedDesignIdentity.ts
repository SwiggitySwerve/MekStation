import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import { refMatchesRecordedSource } from './readiness/rosterDesignReference';

/** The library stores family explicitly. Built-ins identify it by unit type. */
export function matchesAssignedConstruction(
  ref: string,
  source: RosterUnitSource,
  design: {
    readonly id?: unknown;
    readonly family?: unknown;
    readonly unitType?: unknown;
  },
  requestedFamily?: UnitFamily,
): boolean {
  if (!refMatchesRecordedSource(ref, source)) return false;
  const { id, family = 'battlemechs' } = parseUnitReference(
    ref,
    requestedFamily,
  );
  if (id !== design.id) return false;
  if (source === 'custom') return (design.family ?? 'battlemechs') === family;
  return (
    typeof design.unitType === 'string' &&
    getFamilyForUnitType(design.unitType) === family
  );
}
