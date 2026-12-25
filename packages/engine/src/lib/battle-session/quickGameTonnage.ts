import { parseUnitReference } from '@/types/unit/UnitIndex';
import { infantryKind } from '@/utils/gameplay/infantry/identity';

/**
 * The tonnage a Quick Game records for a unit of this reference: platoons and
 * squads have none (a squad's catalog `tonnage` is its size).
 */
export function quickGameTonnage(
  reference: string,
  tonnage: number | undefined,
): number {
  const { family } = parseUnitReference(reference);
  return infantryKind({ unitType: family }) ? 0 : (tonnage ?? 0);
}
