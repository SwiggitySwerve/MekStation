import fs from 'fs';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));

const elementalFireDefinition = UnitContract.parse(
  JSON.parse(
    fs.readFileSync(
      'public/data/units/battlearmor/Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
      'utf8',
    ),
  ),
);

const saveIdentity = (state: BattleArmorState) => ({
  id: 'custom-ba-edit',
  chassis: state.chassis,
  variant: state.model,
  era: Era.CIVIL_WAR,
});

describe('useBattleArmorStore - authoritative live edits and save/reopen (R4)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // Pinned MegaMek 48fcb2f64: EquipmentType.java:113-123, BattleArmor.java:1289-1304,1604-1638
  it('syncs armorType, special armor flags, BV, and saved contract when setBaArmorType edits a loaded Elemental Fire', async () => {
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      const initial = mapBattleArmorDefinitionToState(elementalFireDefinition);
      const store = createBattleArmorStore(initial);

      // Native baseline before edit
      expect(store.getState().armorType).toBe(35);
      expect(store.getState().baArmorType).toBe(BAArmorType.FIRE_RESISTANT);
      expect(store.getState().hasFireResistantArmor).toBe(true);
      expect(store.getState().hasStealthSystem).toBe(false);
      expect(store.getState().bvBreakdown?.final).toBe(576);

      // Edit typed armor -> Improved Stealth (T_ARMOR_BA_STEALTH_IMP = 33)
      store.getState().setBaArmorType(BAArmorType.STEALTH_IMPROVED);

      const edited = store.getState();
      expect(edited.baArmorType).toBe(BAArmorType.STEALTH_IMPROVED);
      expect(edited.armorType).toBe(33);
      expect(edited.hasStealthSystem).toBe(true);
      expect(edited.stealthType).toBe(BAArmorType.STEALTH_IMPROVED);
      expect(edited.hasFireResistantArmor).toBe(false);
      expect(edited.hasMimeticArmor).toBe(false);
      expect(edited.bvBreakdown?.final).toBe(539);
      // Unrelated native facts stay intact
      expect(edited.librarySource).toEqual(elementalFireDefinition);
      expect(edited.equipment).toHaveLength(initial.equipment.length);

      // Downstream serialization and real SQLite save -> UnitLoaderService reopen
      const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
      expect(saved.armor?.type).toBe('STEALTH_IMPROVED');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();
      expect(calculateUnitBV(saved)).toBe(539);

      const repository = new UnitRepository();
      const created = repository.create({
        chassis: edited.chassis,
        variant: edited.model,
        data: saved,
      });
      if (!created.success) throw new Error(created.error.message);

      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(
          JSON.parse(repository.getById(created.data.id)!.data),
        );
      const loaded = await new UnitLoaderService().loadCustomUnit(
        created.data.id,
        'battlearmor',
      );
      if (loaded.familyState?.store !== 'battlearmor')
        throw new Error('Expected reopened battlearmor state');

      const reopenedStore = createBattleArmorStore(loaded.familyState.state);
      const reopened = reopenedStore.getState();
      expect(reopened.armorType).toBe(33);
      expect(reopened.baArmorType).toBe(BAArmorType.STEALTH_IMPROVED);
      expect(reopened.hasStealthSystem).toBe(true);
      expect(reopened.hasFireResistantArmor).toBe(false);
      expect(reopened.bvBreakdown?.final).toBe(539);
      expect(reopened.librarySource).toEqual(elementalFireDefinition);
    } finally {
      resetSQLiteService();
    }
  });

  // Pinned MegaMek 48fcb2f64: EquipmentType.java:113-123, BattleArmor.java:1604-1638
  it('syncs baArmorType, armor flags, live BV, and serialization when setArmorType edits numeric code', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(elementalFireDefinition),
    );
    expect(store.getState().bvBreakdown?.final).toBe(576);

    // T_ARMOR_BA_MIMETIC = 36
    store.getState().setArmorType(36);
    expect(store.getState().armorType).toBe(36);
    expect(store.getState().baArmorType).toBe(BAArmorType.MIMETIC);
    expect(store.getState().hasMimeticArmor).toBe(true);
    expect(store.getState().hasFireResistantArmor).toBe(false);
    expect(store.getState().hasStealthSystem).toBe(false);
    expect(store.getState().bvBreakdown?.final).toBe(539);

    const saved = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    expect(saved.armor?.type).toBe('MIMETIC');
    expect(calculateUnitBV(saved)).toBe(539);

    // T_ARMOR_BA_STANDARD = 28
    store.getState().setArmorType(28);
    expect(store.getState().baArmorType).toBe(BAArmorType.STANDARD);
    expect(store.getState().hasMimeticArmor).toBe(false);
    expect(store.getState().bvBreakdown?.final).not.toBe(539);
    expect(
      calculateUnitBV(
        serializeCustomSmallUnitState(
          store.getState(),
          saveIdentity(store.getState()),
        ),
      ),
    ).toBe(store.getState().bvBreakdown?.final);
  });

  it('syncs armorType, baArmorType, and BV through setStealthSystem, setMimeticArmor, and setFireResistantArmor', () => {
    const store = createBattleArmorStore(createDefaultBattleArmorState());
    const standardBV = store.getState().bvBreakdown!.final;

    store.getState().setStealthSystem(true, BAArmorType.STEALTH_IMPROVED);
    expect(store.getState().armorType).toBe(33);
    expect(store.getState().baArmorType).toBe(BAArmorType.STEALTH_IMPROVED);
    expect(store.getState().hasStealthSystem).toBe(true);
    expect(store.getState().bvBreakdown!.final).toBeGreaterThan(standardBV);

    store.getState().setMimeticArmor(true);
    expect(store.getState().armorType).toBe(36);
    expect(store.getState().baArmorType).toBe(BAArmorType.MIMETIC);
    expect(store.getState().hasStealthSystem).toBe(false);
    expect(store.getState().hasMimeticArmor).toBe(true);

    store.getState().setFireResistantArmor(true);
    expect(store.getState().armorType).toBe(35);
    expect(store.getState().baArmorType).toBe(BAArmorType.FIRE_RESISTANT);
    expect(store.getState().hasMimeticArmor).toBe(false);
    expect(store.getState().hasFireResistantArmor).toBe(true);

    store.getState().setFireResistantArmor(false);
    expect(store.getState().armorType).toBe(28);
    expect(store.getState().baArmorType).toBe(BAArmorType.STANDARD);
    expect(store.getState().hasFireResistantArmor).toBe(false);
    expect(store.getState().bvBreakdown!.final).toBe(standardBV);
  });

  // Pinned MegaMek 48fcb2f64: TestBattleArmor.java:72-90,187-238,465-501,1293-1305
  it('recomputes actual per-suit mass (not class cap) when setWeightClass changes weight class', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(elementalFireDefinition),
    );
    expect(store.getState().weightClass).toBe(BattleArmorWeightClass.MEDIUM);
    // Actual Elemental Fire [AP Gauss] mass: 955 kg (not 1000 kg Medium cap)
    expect(store.getState().weightPerTrooper).toBe(955);

    // Medium -> Heavy (Clan biped Jump 3: 250+150=400 kg -> 400+375=775 kg, +375 kg)
    store.getState().setWeightClass(BattleArmorWeightClass.HEAVY);
    expect(store.getState().weightPerTrooper).toBe(1330);

    // Heavy -> PA(L) (Clan biped Jump 3: 130+75=205 kg, -570 kg from Heavy)
    store.getState().setWeightClass(BattleArmorWeightClass.PA_L);
    expect(store.getState().weightPerTrooper).toBe(760);

    // Fresh default Light BA: 100 chassis + 75 jump + 250 armor + 30 claws = 455 kg (not 750 kg cap)
    const lightDefault = createDefaultBattleArmorState({
      weightClass: BattleArmorWeightClass.LIGHT,
    });
    expect(lightDefault.weightPerTrooper).toBe(455);
  });

  // Pinned MegaMek 48fcb2f64: BattleArmor.java:953-985,1820-1828; MiscType.java:11500-11821
  it('makes removing a loaded manipulator authoritative for Anti-Mek BV and serialization without dropping unrelated mounts', () => {
    const initial = mapBattleArmorDefinitionToState(elementalFireDefinition);
    const store = createBattleArmorStore(initial);
    const beforeBV = store.getState().bvBreakdown!.final;
    expect(beforeBV).toBe(576);
    expect(store.getState().leftManipulator).toBe(ManipulatorType.BATTLE);

    // Remove the Battle Claw on left arm; right arm is already None -> loses Anti-Mek eligibility
    store.getState().setLeftManipulator(ManipulatorType.NONE);

    const after = store.getState();
    expect(after.leftManipulator).toBe(ManipulatorType.NONE);
    expect(after.bvBreakdown!.final).toBeLessThan(beforeBV);
    // Non-manipulator left-arm mounts (armor slots) and weapons stay preserved
    expect(after.equipment.some((m) => m.name === 'CLBAAPGaussRifle')).toBe(
      true,
    );
    expect(
      after.equipment.filter((m) => m.name === 'Clan BA Fire Resistant'),
    ).toHaveLength(5);
    expect(after.equipment.some((m) => m.name === 'BABattleClaw')).toBe(false);

    const saved = serializeCustomSmallUnitState(after, saveIdentity(after));
    expect(saved.manipulators?.leftArm).toBeNull();
    expect(calculateUnitBV(saved)).toBe(after.bvBreakdown!.final);
  });

  it('aligns turret/AP mount flags and inline location qualifiers on equipment edits', () => {
    const initial = mapBattleArmorDefinitionToState(elementalFireDefinition);
    const store = createBattleArmorStore(initial);
    const gauss = store
      .getState()
      .equipment.find((m) => m.name === 'CLBAAPGaussRifle');
    if (!gauss) throw new Error('Expected CLBAAPGaussRifle mount');

    const beforeBV = store.getState().bvBreakdown!.final;

    // Moving weapon to BODY drops Anti-Mek repeat BV (BattleArmorBVCalculator.java:133-160)
    store
      .getState()
      .updateEquipmentLocation(gauss.id, BattleArmorLocation.BODY);
    const bodyBV = store.getState().bvBreakdown!.final;
    expect(bodyBV).toBeLessThan(beforeBV);

    // Moving weapon to TURRET syncs isTurretMounted and hasTurretMount
    store
      .getState()
      .updateEquipmentLocation(gauss.id, BattleArmorLocation.TURRET);
    const updatedGauss = store
      .getState()
      .equipment.find((m) => m.id === gauss.id);
    expect(updatedGauss?.isTurretMounted).toBe(true);
    expect(store.getState().hasTurretMount).toBe(true);
    expect(store.getState().bvBreakdown!.final).toBe(beforeBV);

    // Adding a turret mount aligns isTurretMounted + hasTurretMount immediately
    const addedId = store.getState().addEquipment(
      {
        id: 'CLBASmallPulseLaser',
        name: 'CLBASmallPulseLaser',
        category: EquipmentCategory.ENERGY_WEAPON,
        weight: 0.4,
        rulesLevel: initial.rulesLevel,
        introductionYear: 2865,
        criticalSlots: 1,
        techBase: initial.techBase,
        costCBills: 16000,
        battleValue: 24,
      },
      BattleArmorLocation.TURRET,
    );
    const added = store.getState().equipment.find((m) => m.id === addedId);
    expect(added?.isTurretMounted).toBe(true);
    expect(store.getState().bvBreakdown!.final).toBeGreaterThan(beforeBV);
  });
});
