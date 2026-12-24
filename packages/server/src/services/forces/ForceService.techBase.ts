/**
 * The technology a force's units are built with, read from each unit's own
 * data. The catalog index is not used: it lists Mixed units as Inner Sphere.
 */
import type { IAssignment } from '@/types/force';

import { parseUnitReference } from '@/types/unit/UnitIndex';
import { mixesStatedTechBases } from '@/utils/techBase';

import { getSQLiteService } from '../persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '../units/NodeCanonicalUnitService';

/**
 * The `techBase` a unit's data states, saved design first, then catalog.
 * Undefined when the unit cannot be read.
 */
function statedTechBase(unitId: string): string | undefined {
  try {
    const row = getSQLiteService()
      .getDatabase()
      .prepare('SELECT data FROM custom_units WHERE id = ?')
      .get(parseUnitReference(unitId).id) as { data: string } | undefined;
    const unit: unknown = row
      ? JSON.parse(row.data)
      : getNodeCanonicalUnitService().getByIdSync(unitId);
    const techBase = (unit as { techBase?: unknown } | null)?.techBase;
    return typeof techBase === 'string' ? techBase : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True when the units that can be read include Inner Sphere and Clan
 * technology, whether across units or inside one Mixed unit.
 */
export function mixesTechBases(assignments: readonly IAssignment[]): boolean {
  return mixesStatedTechBases(
    assignments.flatMap(({ unitId }) => {
      const techBase = unitId ? statedTechBase(unitId) : undefined;
      return techBase ? [techBase] : [];
    }),
  );
}
