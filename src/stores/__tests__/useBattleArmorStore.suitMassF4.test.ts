/**
 * Battle Armor per-suit mass across live store edits. The pinned MegaMek
 * authority is on the engine's `suitMassF4.test.ts`.
 */

import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import { readCanonicalBA } from '@/utils/construction/battlearmor/__tests__/suitMassF4.test-helpers';

describe('Battle Armor F4 — Actual suit mass vs class cap vs squad transport mass', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('recomputes actual per-suit mass live on armor, armor-type, manipulator, weight-class, and equipment edits', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(640);

    // IS Improved Stealth is 60 kg/pt (ArmorType.java:1680-1681): 6 -> 5 pts drops 60 kg
    store.getState().setArmorPerTrooper(5);
    expect(store.getState().weightPerTrooper).toBe(580);

    // Switch to IS Standard BA armor (50 kg/pt): 5 * (50 - 60) = -50 kg -> 530 kg
    store.getState().setBaArmorType(BAArmorType.STANDARD);
    expect(store.getState().weightPerTrooper).toBe(530);

    // Add a 100 kg weapon (ISBASmallLaser = 0.200 t? Let's use exact known catalog item)
    const addedId = store.getState().addEquipment(
      {
        id: 'ISBASmallLaser',
        name: 'ISBASmallLaser',
        category: EquipmentCategory.ENERGY_WEAPON,
        weight: 0.2,
        rulesLevel: store.getState().rulesLevel,
        introductionYear: 3050,
        criticalSlots: 1,
        techBase: TechBase.INNER_SPHERE,
        costCBills: 10000,
        battleValue: 9,
      },
      BattleArmorLocation.BODY,
    );
    expect(store.getState().weightPerTrooper).toBe(730);

    // Removing the weapon restores 530 kg
    store.getState().removeEquipment(addedId);
    expect(store.getState().weightPerTrooper).toBe(530);

    // Changing weight class Light -> Medium recalculates chassis+jump structure, not setting to 1000 cap
    // IS Light biped Jump 3: 100 + 3*25 = 175 kg; IS Medium biped Jump 3: 175 + 3*50 = 325 kg (+150 kg)
    store.getState().setWeightClass(BattleArmorWeightClass.MEDIUM);
    expect(store.getState().weightPerTrooper).toBe(680);

    // Changing manipulator from Basic (0 kg) to Heavy Battle Claw (20 kg) updates suit mass live
    store.getState().setLeftManipulator(ManipulatorType.HEAVY_BATTLE);
    expect(store.getState().weightPerTrooper).toBe(700);
  });

  it('preserves incomplete or unresolvable live edits as unavailable (NaN) with no class-cap fallback', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(640);

    // Unresolvable equipment mount -> mass must become NaN, never fall back to 750 kg class cap
    store.getState().addEquipment(
      {
        id: 'NonexistentSuperWeapon',
        name: 'NonexistentSuperWeapon',
        category: EquipmentCategory.ENERGY_WEAPON,
        weight: 0.5,
        rulesLevel: store.getState().rulesLevel,
        introductionYear: 3050,
        criticalSlots: 1,
        techBase: TechBase.INNER_SPHERE,
        costCBills: 1,
        battleValue: 1,
      },
      BattleArmorLocation.BODY,
    );
    expect(Number.isNaN(store.getState().weightPerTrooper)).toBe(true);
    expect(store.getState().weightPerTrooper).not.toBe(750);
  });

  it('marks Quad turret without explicit capacity and Cargo Lifter without :SIZE: as unavailable', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
      ),
    );
    store.getState().setLeftManipulator(ManipulatorType.CARGO_LIFTER);
    expect(Number.isNaN(store.getState().weightPerTrooper)).toBe(true);

    const fenrirStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCanonicalBA('Fenrir Battle Armor [ERML](Sqd4).json'),
      ),
    );
    expect(fenrirStore.getState().weightPerTrooper).toBe(2000);
    // Clear turret then re-enable turret mount without specifying turretSize
    fenrirStore.getState().setTurretMount(false);
    expect(fenrirStore.getState().weightPerTrooper).toBe(1920);
    fenrirStore.getState().setTurretMount(true);
    expect(Number.isNaN(fenrirStore.getState().weightPerTrooper)).toBe(true);

    // Mixed Tech without chassis side is also unavailable
    const mixedStore = createBattleArmorStore({
      ...mapBattleArmorDefinitionToState(
        readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
      ),
      techBaseMode: TechBaseMode.MIXED,
      chassisTechBase: undefined,
      librarySource: undefined,
    });
    mixedStore.getState().setChassisType(BattleArmorChassisType.BIPED);
    expect(Number.isNaN(mixedStore.getState().weightPerTrooper)).toBe(true);
  });
});

describe('Battle Armor F4 — Reject zero, negative, non-finite, and overweight per-suit entries', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('rejects 0 kg in useBattleArmorStore.setWeightPerTrooper without corrupting good state', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(640);
    store.getState().setWeightPerTrooper(0);
    expect(store.getState().weightPerTrooper).toBe(640);
    expect(store.getState().isModified).toBe(false);
  });
});
