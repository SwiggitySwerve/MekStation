import fs from 'fs';
import path from 'path';

import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '../smallUnitDefinitionMapper';

export const families = [
  {
    family: 'protomechs',
    type: UnitType.PROTOMECH,
    map: mapProtoMechDefinitionToState,
  },
  {
    family: 'battlearmor',
    type: UnitType.BATTLE_ARMOR,
    map: mapBattleArmorDefinitionToState,
  },
] as const;
export type SmallState = ReturnType<(typeof families)[number]['map']>;
export function semantic(state: SmallState) {
  const {
    id: _id,
    createdAt: _created,
    lastModifiedAt: _modified,
    isModified: _dirty,
    bvBreakdown: _bv,
    ...facts
  } = state;
  return {
    ...facts,
    equipment: state.equipment.map((mount, index) => {
      const linked = 'linkedAmmoId' in mount ? mount.linkedAmmoId : undefined;
      const target = state.equipment.findIndex((m) => m.id === linked);
      return {
        ...mount,
        id: `mount-${index}`,
        ...('linkedAmmoId' in mount
          ? { linkedAmmoId: target < 0 ? linked : `mount-${target}` }
          : {}),
      };
    }),
  };
}
export const identity = (state: SmallState) => ({
  id: 'custom-small',
  chassis: state.chassis,
  variant: state.model,
  era: Era.DARK_AGE,
});
export function rows(family: string) {
  const directory = `public/data/units/${family}`;
  const index = JSON.parse(
    fs.readFileSync(`${directory}/index.json`, 'utf8'),
  ) as { units: { id: string; path: string }[] };
  return index.units.map((row) => ({
    ...row,
    definition: () =>
      UnitContract.parse(
        JSON.parse(fs.readFileSync(path.join(directory, row.path), 'utf8')),
      ),
  }));
}
