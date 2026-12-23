import { battleArmorEditorSchema } from '@/types/unit/SmallUnitSerialization';
import { pickPersistedBattleArmorState } from '@/unit-editor/unitDraftPersistence';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';
import {
  load,
  save,
  clan,
  innerSphere,
} from './battleArmorSaveIdentity.test-helpers';

it.each([
  [
    'Gladiator Exoskeleton [AG](Sqd4)',
    { sourceArmorTech: -1, isExoskeleton: true, clanExoWithoutHarJel: false },
  ],
  [
    'Fenrir Battle Armor [ERML](Sqd4)',
    { sourceArmorTech: 3, turretSize: 3, hasModularTurret: true },
  ],
  [
    innerSphere,
    { sourceArmorTech: 2, isExoskeleton: false, clanExoWithoutHarJel: false },
  ],
] as const)(
  'retains the construction facts for %s without a source record',
  (name, facts) => {
    const state = { ...load(name), librarySource: undefined };
    expect(state).toMatchObject(facts);
    const persisted = JSON.parse(
      JSON.stringify(pickPersistedBattleArmorState(state)),
    );
    expect(persisted).toMatchObject(facts);
    expect(persisted.librarySource).toBeUndefined();
    const saved = save(state);
    expect(saved.smallUnitEditor).toMatchObject(facts);
    expect(saved.smallUnitEditor.librarySource).toBeUndefined();
    expect(mapBattleArmorDefinitionToState(saved)).toMatchObject(facts);
  },
);

it.each([-2, 1.2, '2', Infinity, null])(
  'rejects an invalid editor armor technology value %p',
  (sourceArmorTech) => {
    const editor = save(load(clan)).smallUnitEditor;
    expect(
      battleArmorEditorSchema.safeParse({ ...editor, sourceArmorTech }).success,
    ).toBe(false);
  },
);
