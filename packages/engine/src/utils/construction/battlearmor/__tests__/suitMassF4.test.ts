/**
 * Battle Armor F4 — Actual Suit Mass, Denominator Separation, Strict Bounds,
 * and Fail-Closed Validation Tests. The live store reconstruction cases are in
 * `useBattleArmorStore.suitMassF4.test.ts`.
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

import { BlkParserService } from '@/services/conversion/BlkParserService';
import personnelFixtures from '@/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  BAWeightClass,
  BA_VALIDATION_RULES,
} from '@/types/unit/BattleArmorInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { readCanonicalBA } from '@/utils/construction/battlearmor/__tests__/suitMassF4.test-helpers';

import { validateTrooperMass } from '../mass';
import { deriveBattleArmorSuitMassFromState } from '../suitMass';

const blkParser = new BlkParserService();

const handler = createBattleArmorHandler();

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
});

describe('Battle Armor F4 — Reject zero, negative, non-finite, and overweight per-suit entries', () => {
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
