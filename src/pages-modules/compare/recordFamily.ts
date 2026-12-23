/**
 * The unit family a serialized record belongs to, for the comparison.
 *
 * A saved vehicle or aerospace document writes `family`; a saved 'Mech and
 * most stock records write only `unitType`. When both are present they must
 * agree, read through the family table owner (`getFamilyForUnitType`).
 *
 * Browser-safe and pure.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 */
import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { isUnitFamily, type UnitFamily } from '@/types/unit/UnitIndex';

export type RecordFamily =
  | { readonly status: 'known'; readonly family: UnitFamily }
  | { readonly status: 'absent' }
  /** `family` is not a family, or disagrees with `unitType`. */
  | { readonly status: 'invalid' };

export function readRecordFamily(
  record: Readonly<Record<string, unknown>>,
): RecordFamily {
  const { family, unitType } = record;
  const typed =
    typeof unitType === 'string' && unitType
      ? getFamilyForUnitType(unitType)
      : undefined;
  if (family === undefined) {
    return typed === undefined
      ? { status: 'absent' }
      : { status: 'known', family: typed };
  }
  if (!isUnitFamily(family)) return { status: 'invalid' };
  if (typed !== undefined && typed !== family) return { status: 'invalid' };
  return { status: 'known', family };
}

/** The family when the record states one consistently. */
export function recordFamily(
  record: Readonly<Record<string, unknown>>,
): UnitFamily | undefined {
  const read = readRecordFamily(record);
  return read.status === 'known' ? read.family : undefined;
}
