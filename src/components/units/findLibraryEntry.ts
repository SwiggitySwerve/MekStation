import type { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { matchesUnitFamily } from '@/types/unit/UnitIndex';

/** Re-resolve the public index on click. A family can share an id with another family. */
export async function findLibraryEntry(
  design:
    | {
        readonly source: 'canonical';
        readonly id: string;
        readonly family: UnitFamily;
      }
    | { readonly source: 'custom'; readonly id: string },
): Promise<IUnitIndexEntry | undefined> {
  if (design.source === 'canonical') {
    const entries = await getCanonicalUnitService().getIndex({
      family: design.family,
      strict: true,
    });
    return entries.find(
      (entry) =>
        entry.id === design.id && matchesUnitFamily(entry, design.family),
    );
  }
  const entries = await customUnitApiService.list();
  const saved = entries.find((entry) => entry.id === design.id);
  return saved && mapCustomUnitIndexEntry(saved);
}
