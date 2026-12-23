/**
 * Battle Armor F4 — Actual Suit Mass, Denominator Separation, Strict Bounds,
 * Fail-Closed Validation, and Live Reconstruction Tests
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `EntityWeightClass.java:77,438-440` (`BAWeightLimits = { 0.4, 0.75, 1, 1.5, 2 }` t)
 *   - `BattleArmor.java:1200-1201` (`getTrooperWeight()` returns class limit)
 *   - `BattleArmor.java:1592-1600` (`getMaximumArmorPoints()`: 2 / 6 / 10 / 14 / 18)
 *   - `BLKBattleArmorFile.java:90` (`t.setWeight(t.getSquadSize())` transport tonnage)
 *   - `TestBattleArmor.java:523-525` (`getWeight() = getTrooperWeight() * squadSize` class budget)
 *   - `TestBattleArmor.java:1033-1064` (`correctWeight`: strict per-trooper overweight failure)
 *   - `TestBattleArmor.java:1293-1314` (`calculateWeight(i)` actual per-suit kg & squad sum)
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import fs from 'fs';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import personnelFixtures from '@/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  BAArmorType,
  BAWeightClass,
  BA_VALIDATION_RULES,
} from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';

import { validateTrooperMass } from '../mass';
import { deriveBattleArmorSuitMassFromState } from '../suitMass';

const blkParser = new BlkParserService();
const handler = createBattleArmorHandler();

function readCanonicalBA(filename: string) {
  return UnitContract.parse(
    JSON.parse(
      fs.readFileSync(`public/data/units/battlearmor/${filename}`, 'utf8'),
    ),
  );
}

function parseBlk(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

function fixtureBlk(fragment: string): string {
  const row = personnelFixtures.rows.find((r) => r.path.includes(fragment));
  if (!row) throw new Error(`Missing fixture ${fragment}`);
  return row.content;
}

describe('Battle Armor F4 — Actual suit mass vs class cap vs squad transport mass', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('populates actual measured per-suit kg (not class cap) when mapping canonical library units', () => {
    const ailette = mapBattleArmorDefinitionToState(
      readCanonicalBA('Ailette Zero-G Engineering Exoskeleton (Sqd4).json'),
    );
    expect(ailette.weightClass).toBe(BattleArmorWeightClass.PA_L);
    expect(ailette.weightPerTrooper).toBe(235);

    const aerie = mapBattleArmorDefinitionToState(
      readCanonicalBA('Aerie PA(L) (Salvage)(Sqd4).json'),
    );
    expect(aerie.weightClass).toBe(BattleArmorWeightClass.PA_L);
    expect(aerie.weightPerTrooper).toBe(395);

    const achileus = mapBattleArmorDefinitionToState(
      readCanonicalBA('Achileus Light Battle Armor [David](Sqd4).json'),
    );
    expect(achileus.weightClass).toBe(BattleArmorWeightClass.LIGHT);
    expect(achileus.weightPerTrooper).toBe(640);

    const golem = mapBattleArmorDefinitionToState(
      readCanonicalBA('Golem Assault Armor (Rock Golem)(Sqd4).json'),
    );
    expect(golem.weightClass).toBe(BattleArmorWeightClass.ASSAULT);
    expect(golem.weightPerTrooper).toBe(1988);
    expect(golem.armorPerTrooper).toBe(18);

    const fenrir = mapBattleArmorDefinitionToState(
      readCanonicalBA('Fenrir Battle Armor [ERML](Sqd4).json'),
    );
    expect(fenrir.weightClass).toBe(BattleArmorWeightClass.ASSAULT);
    expect(fenrir.weightPerTrooper).toBe(2000);

    // Heavy canonical BA + explicit denominator separation
    const corona = mapBattleArmorDefinitionToState(
      readCanonicalBA('Corona Heavy Battle Armor (Sqd4).json'),
    );
    const coronaReport = deriveBattleArmorSuitMassFromState(corona);
    expect(coronaReport.available).toBe(true);
    expect(coronaReport.perSuitMassKg).toBe(corona.weightPerTrooper);
    expect(coronaReport.perSuitMassKg).toBeGreaterThan(0);
    expect(coronaReport.perSuitMassKg).toBeLessThanOrEqual(1500);
    expect(coronaReport.classBudgetPerSuitKg).toBe(1500);
    expect(coronaReport.squadClassBudgetTons).toBe(6);
    expect(coronaReport.squadTransportTons).toBe(4);

    // Heterogeneous canonical BA (Trooper 1..4 carry ISBAMineDispenser)
    const faShih = mapBattleArmorDefinitionToState(
      readCanonicalBA('Fa Shih Battle Armor [Flamer](Sqd4).json'),
    );
    const faShihReport = deriveBattleArmorSuitMassFromState(faShih);
    expect(faShihReport.available).toBe(true);
    expect(faShihReport.isHeterogeneous).toBe(true);
    expect(faShihReport.perSuitMassKg).toBe(faShihReport.maxSuitMassKg);
    expect(faShihReport.maxSuitMassKg).toBeGreaterThan(
      faShihReport.minSuitMassKg,
    );
    expect(faShih.weightPerTrooper).toBe(faShihReport.maxSuitMassKg);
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

  it('rejects 0 kg and negative/non-finite per-suit masses in validateTrooperMass', () => {
    for (const bad of [
      0,
      -0,
      -50,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const result = validateTrooperMass(bad, BAWeightClass.MEDIUM);
      expect(result.isValid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(
        new RegExp(`^${BA_VALIDATION_RULES.VAL_BA_CLASS}:`),
      );
    }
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

  it('parses real BA BLKs with actual suit kg and squad transport tonnage (squadSize), and marks incomplete BLKs unavailable', () => {
    const achileusBlk = fixtureBlk('Achileus BA (Sqd 4) [David]');
    const parsed = handler.parse(parseBlk(achileusBlk));
    expect(parsed.success).toBe(true);
    const unit = parsed.data!.unit;
    // Actual suit mass (640 kg), squad transport mass (4 t), squad actual mass (2.56 t), remaining vs 3.0 t class budget (0.44 t)
    expect(unit.weightPerTrooper).toBe(640);
    expect(unit.tonnage).toBe(4);
    expect(unit.totalWeight).toBe(2.56);
    expect(unit.remainingTonnage).toBeCloseTo(0.44, 9);
    expect(handler.validate(unit).isValid).toBe(true);

    // Mutated unresolved equipment -> weightPerTrooper is NaN (no 750 kg class-cap fallback) and invalid
    const brokenBlk = achileusBlk.replace(
      '</Squad Equipment>',
      'NonexistentSuperWeapon:Body\n</Squad Equipment>',
    );
    const brokenParsed = handler.parse(parseBlk(brokenBlk));
    expect(brokenParsed.success).toBe(true);
    const brokenUnit = brokenParsed.data!.unit;
    expect(Number.isNaN(brokenUnit.weightPerTrooper)).toBe(true);
    expect(Number.isNaN(brokenUnit.totalWeight)).toBe(true);
    expect(brokenUnit.isValid).toBe(false);

    // Mutated missing <motion_type> -> unavailable (NaN, no 750 kg class-cap fallback) and invalid
    const missingMotionBlk = achileusBlk.replace(
      /<motion_type>\s*Jump\s*<\/motion_type>/i,
      '',
    );
    const missingMotionParsed = handler.parse(parseBlk(missingMotionBlk));
    expect(missingMotionParsed.success).toBe(true);
    const missingMotionUnit = missingMotionParsed.data!.unit;
    expect(Number.isNaN(missingMotionUnit.weightPerTrooper)).toBe(true);
    expect(Number.isNaN(missingMotionUnit.totalWeight)).toBe(true);
    expect(missingMotionUnit.isValid).toBe(false);
    expect(
      missingMotionUnit.validationErrors.some((e) =>
        e.includes('Construction weight unavailable'),
      ),
    ).toBe(true);

    // Mutated weight class on parsed native unit (Light 640 kg -> PA(L) 400 kg cap) must fail as ERROR
    const shrunkClass = handler.validate({
      ...unit,
      baWeightClass: BattleArmorWeightClass.PA_L,
    });
    expect(shrunkClass.isValid).toBe(false);
    expect(
      shrunkClass.errors.some(
        (e) => e.includes('640 kg') && e.includes('400 kg'),
      ),
    ).toBe(true);
  });

  it('fails validation as an ERROR (not warning-only) when BattleArmorUnitHandler validates overweight or zero per-suit mass', () => {
    const achileusParsed = handler.parse(
      parseBlk(fixtureBlk('Achileus BA (Sqd 4) [David]')),
    );
    const achileus = achileusParsed.data!.unit;

    // Overweight edited suit (1500 kg on 750 kg Light) -> MUST be error, isValid: false (TestBattleArmor.java:1052)
    const overweight = handler.validate({
      ...achileus,
      weightPerTrooper: 1500,
    });
    expect(overweight.isValid).toBe(false);
    expect(
      overweight.errors.some(
        (e) => e.includes('1500 kg') && e.includes('750 kg'),
      ),
    ).toBe(true);

    // Strict whole-kg boundary: 750 kg passes, 751 kg / 754 kg / 755 kg fail as ERROR
    expect(
      handler.validate({ ...achileus, weightPerTrooper: 750 }).isValid,
    ).toBe(true);
    for (const overKg of [751, 754, 755]) {
      const over = handler.validate({ ...achileus, weightPerTrooper: overKg });
      expect(over.isValid).toBe(false);
      expect(over.errors.some((e) => e.includes(`${overKg} kg`))).toBe(true);
    }

    // Zero per-suit mass -> MUST fail as ERROR (not below-min warning)
    const zero = handler.validate({ ...achileus, weightPerTrooper: 0 });
    expect(zero.isValid).toBe(false);
    expect(zero.errors.length).toBeGreaterThan(0);

    // Mutated native overweight BLK matches pinned Java per-trooper diagnostics (TestBattleArmor.java:1050-1062)
    const overloadedBlk = fixtureBlk('Achileus BA (Sqd 4) [David]').replace(
      '<Trooper 1 Equipment>',
      '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:200.0',
    );
    const overloadedParsed = handler.parse(parseBlk(overloadedBlk));
    const overloadedUnit = overloadedParsed.data!.unit;
    expect(overloadedUnit.weightPerTrooper).toBe(840);
    expect(overloadedUnit.tonnage).toBe(4);
    expect(overloadedUnit.isValid).toBe(false);
    expect(overloadedUnit.validationErrors).toContain(
      'Trooper 1 Weight: 0.84 is greater than 0.75',
    );
  });
});
