import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';
import { loadCatalogBA } from './battleArmorLegacySuitMassReopen.test-helpers';

export function load(name: string) {
  return mapBattleArmorDefinitionToState(loadCatalogBA(name + '.json'));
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
