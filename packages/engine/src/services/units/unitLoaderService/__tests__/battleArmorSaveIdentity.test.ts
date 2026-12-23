import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { battleArmorEditorSchema } from '@/types/unit/SmallUnitSerialization';
import { pickPersistedBattleArmorState } from '@/unit-editor/unitDraftPersistence';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

function load(name: string) {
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

function save(state: Suit) {
  return serializeCustomSmallUnitState(state, {
    id: 'copied-suit',
    chassis: state.chassis + ' Copy',
    variant: state.model,
    era: getEditorSaveEra(state),
  });
}

// MegaMek 48fcb2f64 BLKFile.java:654-742,1950-1959. A Mixed design
// carries distinct chassis and armor selections, even on the same side.
const clan = 'Black Wolf Battle Armor [Heavy Mortar](Sqd4)';
const innerSphere = 'Cavalier II Battle Armor [Flamer](Sqd4)';

it.each([
  [clan, TechBase.CLAN, 'CLAN'],
  [innerSphere, TechBase.INNER_SPHERE, 'INNER_SPHERE'],
  [clan, TechBase.INNER_SPHERE, 'INNER_SPHERE'],
  [innerSphere, TechBase.CLAN, 'CLAN'],
] as const)(
  'persists a change from Mixed %s to %s in both save formats',
  (name, target, token) => {
    const state = load(name);
    const store = createBattleArmorStore(state);
    const before = save(store.getState());
    expect(before.techBase).toBe('MIXED');
    expect(before.clanChassis).toBe(name === clan);
    expect(before.armor?.sourceTechLevel).toBe(name === clan ? 6 : 2);
    store.getState().setTechBase(target);
    const live = store.getState();
    expect(live.techBaseMode).toBeUndefined();
    const saved = save(live);
    expect(saved.techBase).toBe(token);
    expect(saved.clanChassis).toBe(target === TechBase.CLAN);
    expect(saved.armor?.sourceTechLevel).toBeUndefined();
    expect(saved.smallUnitEditor.librarySource?.techBase).toBe('MIXED');
    for (const document of [saved, { ...saved, smallUnitEditor: undefined }]) {
      const reopened = mapBattleArmorDefinitionToState(
        UnitContract.parse(JSON.parse(JSON.stringify(document))),
      );
      expect(reopened.techBaseMode).not.toBe(TechBaseMode.MIXED);
      expect(reopened.techBase).toBe(target);
      expect(reopened.sourceArmorTech).toBeUndefined();
      expect(save(reopened).techBase).toBe(token);
    }
  },
);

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
