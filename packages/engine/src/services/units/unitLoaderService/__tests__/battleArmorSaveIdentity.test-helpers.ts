import { readFileSync } from 'node:fs';
import path from 'node:path';

import { UnitContract } from '@/types/contracts';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

export function load(name: string) {
  const file = path.join(
    process.cwd(),
    'public/data/units/battlearmor',
    name + '.json',
  );
  return mapBattleArmorDefinitionToState(
    UnitContract.parse(JSON.parse(readFileSync(file, 'utf8'))),
  );
}

type Suit = ReturnType<typeof load>;

export function save(state: Suit) {
  return serializeCustomSmallUnitState(state, {
    id: 'copied-suit',
    chassis: state.chassis + ' Copy',
    variant: state.model,
    era: getEditorSaveEra(state),
  });
}

// MegaMek 48fcb2f64 BLKFile.java:654-742,1950-1959. A Mixed design
// carries distinct chassis and armor selections, even on the same side.
export const clan = 'Black Wolf Battle Armor [Heavy Mortar](Sqd4)';
export const innerSphere = 'Cavalier II Battle Armor [Flamer](Sqd4)';
