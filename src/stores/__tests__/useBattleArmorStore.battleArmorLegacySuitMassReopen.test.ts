/**
 * Pre-Phase-2 Battle Armor Editor Snapshot Reopen — Stale `weightPerTrooper` Healing
 *
 * Verifies that reopening saved Battle Armor contracts carrying pre-Phase-2
 * `smallUnitEditor.weightPerTrooper` values (class budget caps such as 750/1000/1500
 * or stale pre-Phase-2 defaults) re-derives actual per-suit mass from current edited
 * inputs through the single owner `deriveBattleArmorSuitMassFromState`, while
 * preserving valid construction hand edits, explicit zeros, unavailable results (`NaN`,
 * never falling back to a stale class cap), and metadata.
 *
 * Constructs representative pre-Phase-2
 * snapshots directly from canonical catalog units and custom drafts.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/verifier/TestBattleArmor.java:465-505,1293-1314`
 *   - `megamek/src/megamek/common/battleArmor/BattleArmor.java:1200-1202`
 *   - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:69-79,145-156`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:1950-1989`
 */

import { loadCatalogBA } from '@/services/units/unitLoaderService/__tests__/battleArmorLegacySuitMassReopen.test-helpers';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  createBattleArmorStore,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

describe('pre-Phase-2 Battle Armor editor snapshot reopen — weightPerTrooper healing', () => {
  it('does not resurrect cleared sourceArmorTech from librarySource after Mixed->IS techBase edit or armor edit', () => {
    // Mixed Clan Black Wolf switched to pure IS -> clears sourceArmorTech; reopen must keep IS mass, not librarySource Clan armor tech 6
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        loadCatalogBA('Black Wolf Battle Armor [Plasma](Sqd4).json'),
      ),
    );
    store.getState().setTechBase(TechBase.INNER_SPHERE);
    const live = store.getState();
    expect(live.sourceArmorTech).toBeUndefined();
    const liveKg = live.weightPerTrooper;
    expect(Number.isFinite(liveKg)).toBe(true);

    const saved = UnitContract.parse(
      JSON.parse(
        JSON.stringify(
          serializeCustomSmallUnitState(live, {
            id: 'black-wolf-is-edit',
            chassis: live.chassis,
            variant: live.model,
            era: Era.DARK_AGE,
          }),
        ),
      ),
    );
    const reopened = mapBattleArmorDefinitionToState(saved);
    expect(reopened.techBase).toBe(TechBase.INNER_SPHERE);
    expect(reopened.techBaseMode).toBeUndefined();
    expect(reopened.sourceArmorTech).toBeUndefined();
    expect(reopened.weightPerTrooper).toBe(liveKg);
  });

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
