import type { CustomUnitDefinitionReader } from '@/engine/types';

import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { sharePending } from '@/utils/loadTogether';

import { parseCustomCombatDefinition } from './customCombatDefinition';
import { customUnitApiService } from './CustomUnitApiService';

/** Units of one saved version loaded together read it once. */
const readVersion = sharePending((id: string, version: number) =>
  customUnitApiService.getVersion(id, version),
);

/** Browser launches and repair limits must resolve the same saved construction. */
export function customCombatVersionReader(
  version: number,
): CustomUnitDefinitionReader {
  return async (id) => {
    if (!isSavedDesignVersion(version))
      throw new Error(`Invalid assigned version for ${id}.`);
    const label = `Saved unit ${id} version ${version}`;
    const saved = await readVersion(id, version).catch((cause: unknown) => {
      throw new Error(
        `Could not read saved unit ${id} version ${version} from the library.`,
        { cause },
      );
    });
    if (!saved) throw new Error(`${label} is missing.`);
    if (saved.version !== version)
      throw new Error(
        `${label} was requested but the library returned a different revision.`,
      );
    const snapshot = parseCustomCombatDefinition(saved.data, id);
    if (!snapshot)
      throw new Error(`${label} is invalid or unsupported for combat.`);
    return snapshot;
  };
}
