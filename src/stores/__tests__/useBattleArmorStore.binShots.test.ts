/** The shots of a battle armor ammunition bin (BABuildView.java:323-344, MegaMekLab 62bf193). */

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import {
  measureState,
  readCatalogBA,
} from '@/services/units/unitLoaderService/__tests__/battleArmorPortableContract.roundTrip.test-helpers';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  createBattleArmorStore,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { battleArmorBinShots } from '@/utils/construction/battlearmor/binShots';

const SRM_SUIT = 'Cavalier Battle Armor [SRM](Sqd4).json';
const srmSuit = () =>
  createBattleArmorStore(
    mapBattleArmorDefinitionToState(readCatalogBA(SRM_SUIT)),
  );
const binOf = (store: ReturnType<typeof srmSuit>) => {
  const bin = store.getState().equipment.find((e) => battleArmorBinShots(e));
  if (!bin) throw new Error('no bin');
  return bin;
};

const round = (id: string, name: string) => ({
  id,
  name,
  category: EquipmentCategory.AMMUNITION,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 0.01,
  criticalSlots: 1,
  costCBills: 0,
  battleValue: 1,
  introductionYear: 3050,
});

it('offers one to four shots, and nothing for a weapon', () => {
  const store = srmSuit();
  expect(battleArmorBinShots(binOf(store))).toEqual({
    shots: 4,
    choices: [1, 2, 3, 4],
  });
  const launcher = store.getState().equipment.find((e) => /SRM1$/.test(e.name));
  expect(launcher && battleArmorBinShots(launcher)).toBeUndefined();
});

it('changes the weight and the exported count of a suit from a file', () => {
  const store = srmSuit();
  const before = measureState(store.getState());
  store.getState().setEquipmentShots(binOf(store).id, 2);
  const after = measureState(store.getState());
  if (!before.ok || !after.ok) throw new Error('no weight');
  // Two shots of 10 kg less (AmmoType.java:14724-14737, 48fcb2f64).
  expect(before.maxKg - after.maxKg).toBe(20);
  const file = getBlkExportService().export(store.getState());
  expect(file.content).toContain('BA-SRM1 Ammo:Body:Shots2#');
});

it('refuses a count MegaMekLab does not offer', () => {
  const store = srmSuit();
  store.getState().setEquipmentShots(binOf(store).id, 5);
  expect(battleArmorBinShots(binOf(store))?.shots).toBe(4);
});

it('sets the shots of an added bin', () => {
  const store = createNewBattleArmorStore({ chassis: 'Test' });
  const id = store
    .getState()
    .addEquipment(round('ba-srm2', 'BA SRM 2 Ammo') as never);
  expect(battleArmorBinShots(binOf(store))?.shots).toBe(1);
  store.getState().setEquipmentShots(id, 3);
  expect(battleArmorBinShots(binOf(store))?.shots).toBe(3);
  const file = getBlkExportService().export(store.getState());
  expect(file.content).toContain(':Shots3#');
});

it('counts tube artillery in steps of two up to eight', () => {
  const store = createNewBattleArmorStore({ chassis: 'Test' });
  store
    .getState()
    .addEquipment(
      round(
        'isbatubeartilleryammo-registry',
        'BA Tube Artillery Ammo',
      ) as never,
    );
  const bin = battleArmorBinShots(binOf(store));
  expect(bin?.choices.at(-1)).toBeLessThanOrEqual(8);
  expect(bin?.choices.map((n, i, all) => n - (all[i - 1] ?? n - 2))).toEqual(
    bin?.choices.map(() => 2),
  );
});
