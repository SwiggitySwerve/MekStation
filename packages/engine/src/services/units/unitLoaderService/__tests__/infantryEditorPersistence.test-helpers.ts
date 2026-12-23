import { readFileSync } from 'fs';

import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { pickPersistedInfantryState } from '@/unit-editor/unitDraftPersistence';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

export function reopen(doc: IUnitContract): InfantryState {
  const config = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(config), ...config };
}

export function load(name: string) {
  const text = readFileSync(`public/data/units/infantry/${name}.json`, 'utf8');
  return reopen(UnitContract.parse(JSON.parse(text)));
}

export function save(state: InfantryState, id = 'custom-infantry') {
  const doc = serializeCustomSmallUnitState(state, {
    id,
    chassis: 'Custom Platoon',
    variant: 'Copy',
    era: Era.DARK_AGE,
  });
  return JSON.parse(JSON.stringify(doc)) as typeof doc;
}

export function restoreDraft(state: InfantryState): InfantryState {
  const draft: Partial<InfantryState> = JSON.parse(
    JSON.stringify(pickPersistedInfantryState(state)),
  );
  return { ...createDefaultInfantryState(draft), ...draft };
}
export const cyborgs = 'manei-domini-attack-squad-tau-zombie';
export const repeated = 'field-gun-century-mhaf-wheeled-ac2';
