import {
  load,
  save,
  clan,
  innerSphere,
} from '@/services/units/unitLoaderService/__tests__/battleArmorSaveIdentity.test-helpers';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';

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
    const liveKg = live.weightPerTrooper;
    expect(Number.isFinite(liveKg)).toBe(true);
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
      expect(reopened.weightPerTrooper).toBe(liveKg);
      expect(save(reopened).techBase).toBe(token);
    }
  },
);
