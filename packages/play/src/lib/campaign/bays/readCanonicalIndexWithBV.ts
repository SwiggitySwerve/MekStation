import {
  formatUnitReference,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

/**
 * Rows of one unit family with their Battle Values, each under the reference a
 * roster names it by; none when they cannot be read.
 */
export async function readCanonicalIndexWithBV(
  family: UnitFamily,
): Promise<readonly IUnitIndexEntry[]> {
  try {
    const query = family === 'battlemechs' ? '' : `&family=${family}`;
    const response = await fetch(`/api/units?includeBV=true${query}`);
    if (!response.ok) return [];
    const { success, data } = (await response.json()) as {
      readonly success: boolean;
      readonly data?: unknown;
    };
    if (!success || !Array.isArray(data)) return [];
    return (data as readonly IUnitIndexEntry[]).map((row) => ({
      ...row,
      id: formatUnitReference(row.id, family),
    }));
  } catch {
    return [];
  }
}
