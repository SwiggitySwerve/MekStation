import fs from 'fs';
import path from 'path';

import { UnitContract } from '@/types/contracts';
import { getEditorSaveEra } from '@/utils/serialization/CustomUnitSerializer';

import type { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';

import { isDefinitionForFamily } from '../definitionTypes';

const directory = 'public/data/units/aerospace';
const index = JSON.parse(
  fs.readFileSync(`${directory}/index.json`, 'utf8'),
) as {
  units: { id: string; path: string }[];
};
export function definition(row: (typeof index.units)[number]) {
  const value = UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(directory, row.path), 'utf8')),
  );
  if (!isDefinitionForFamily('aerospace', value))
    throw new Error('Wrong catalog family');
  return value;
}
export const groups = new Map<string, typeof index.units>();
for (const row of index.units) {
  const subtype = String(definition(row).subType);
  groups.set(subtype, [...(groups.get(subtype) ?? []), row]);
}
export function semantic(
  state: ReturnType<typeof mapAerospaceDefinitionToState>,
) {
  const {
    id: _id,
    createdAt: _created,
    lastModifiedAt: _modified,
    isModified: _dirty,
    ...configuration
  } = state;
  return {
    ...configuration,
    equipment: state.equipment.map((mount, i) => {
      const target = state.equipment.findIndex(
        (item) => item.id === mount.linkedAmmoId,
      );
      return {
        ...mount,
        id: `mount-${i}`,
        linkedAmmoId:
          target >= 0
            ? `mount-${target}`
            : mount.linkedAmmoId === undefined
              ? undefined
              : { external: mount.linkedAmmoId },
      };
    }),
  };
}
export const identity = (
  state: ReturnType<typeof mapAerospaceDefinitionToState>,
) => ({
  id: state.id,
  chassis: state.chassis,
  variant: state.model,
  era: getEditorSaveEra(state),
});

export const nativeSmallCraft = groups
  .get('SmallCraft')!
  .filter((row) =>
    ['PRIMITIVE_AERO', 'HEAVY_FERRO_ALUMINUM'].includes(
      definition(row).armor!.type,
    ),
  );
