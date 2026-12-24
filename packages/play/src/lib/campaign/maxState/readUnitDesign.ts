import type { CustomUnitDefinitionReader } from '@/engine/types';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { customCombatVersionReader } from '@/services/units/customCombatVersionReader';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { parseUnitReference } from '@/types/unit/UnitIndex';

/**
 * The unit file or saved design behind a reference; a saved custom version is
 * read at that version. Null when a latest-only reader cannot prove it.
 */
export async function readUnitDesign(
  {
    unitRef,
    sourceVersion,
  }: { readonly unitRef: string; readonly sourceVersion?: number },
  readCustom?: CustomUnitDefinitionReader,
): Promise<unknown> {
  if (!isCustomCombatReference(unitRef))
    return getCanonicalUnitService().getById(unitRef);
  if (sourceVersion !== undefined && readCustom) return null;
  const read =
    sourceVersion !== undefined
      ? customCombatVersionReader(sourceVersion)
      : (readCustom ?? ((id: string) => customUnitApiService.getById(id)));
  return read(parseUnitReference(unitRef).id);
}
