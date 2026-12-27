/**
 * A reopened Battle Armor suit is weighed again from its current inputs.
 *
 * MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * `TestBattleArmor.java:465-505,1293-1314`, `BattleArmor.java:1200-1202`,
 * `BLKBattleArmorFile.java:69-79,145-156`, `BLKFile.java:1950-1989`
 */

import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createNewBattleArmorStore } from '@/stores/useBattleArmorStore';
import { UnitContract } from '@/types/contracts';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

describe('pre-Phase-2 Battle Armor editor snapshot reopen — weightPerTrooper healing', () => {
  it('opens a saved suit whose added item was weighed too light, unchanged and over its limit', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Overweight',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    for (let i = 0; i < 3; i += 1)
      store.getState().addEquipment({
        id: 'baisangelecmsuite-registry',
        name: 'Angel ECM Suite',
        category: EquipmentCategory.ELECTRONICS,
      } as IEquipmentItem);
    const live = store.getState();
    const document = serializeCustomSmallUnitState(
      // What a save from before the correct weight holds.
      { ...live, weightPerTrooper: 700 },
      {
        id: 'overweight',
        chassis: live.chassis,
        variant: live.model,
        era: Era.DARK_AGE,
      },
    );
    const reopened = mapBattleArmorDefinitionToState(
      UnitContract.parse(JSON.parse(JSON.stringify(document))),
    );
    expect(reopened.equipment.map((mount) => mount.equipmentId)).toEqual(
      live.equipment.map((mount) => mount.equipmentId),
    );
    expect(reopened.armorPerTrooper).toBe(live.armorPerTrooper);
    // The weight readout marks anything over the class limit as an error.
    expect(reopened.weightPerTrooper).toBe(live.weightPerTrooper);
    expect(reopened.weightPerTrooper).toBeGreaterThan(750);
  });
});
