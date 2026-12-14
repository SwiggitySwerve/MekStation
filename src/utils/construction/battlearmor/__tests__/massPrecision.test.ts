import { BlkParserService } from '@/services/conversion/BlkParserService';
import {
  BAArmorType,
  BAChassisType,
  BAManipulator,
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import { measureBlkSourceMass } from '@/utils/construction/blkSourceMass';
import { constructionWeightErrors } from '@/utils/validation/nativeConstructionMass';

import {
  assessTrooperMass,
  computeTrooperMass,
  validateTrooperMass,
} from '../mass';
import { deriveBattleArmorSourceMass } from '../sourceMassAdapter';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
// (config/reference-policy/derivation.json goalPins.megamek):
// - RoundWeight.java:84-88, TestEntity.java:997-1000,2069-2074 (BattleArmor uses kg standard)
// - EntityWeightClass.java:77,438-440 (BAWeightLimits = { 0.4, 0.75, 1, 1.5, 2 } t)
// - BattleArmor.java:1200-1201 (getTrooperWeight -> class limit)
// - TestBattleArmor.java:1050-1062 (per-trooper strict check, no squad allowance)
// - TestBattleArmor.java:1248,1304,1308-1314 (kg component/trooper rounding & squad sum)
// Approved whole-kg policy compares Battle Armor per-trooper caps via assessWeightCap(..., 'kilogram').

const parser = new BlkParserService();

function makeLightTrooperBlk(targetTrooperKg: number) {
  // IS Light biped Leg cruiseMP=1 -> structure 100 kg (0.100 t)
  // IS Standard armor (type 28, tech 1) 6 pts -> 6 * 50 = 300 kg (0.300 t)
  // Mission Equipment Storage:Body:SIZE:<kg> -> exact kg via roundWeightToNearestKg(size / 1000)
  const storageKg = targetTrooperKg - 400;
  const text = [
    '<UnitType>\nBattleArmor\n</UnitType>',
    '<Name>\nPrecision Fixture BA\n</Name>',
    '<year>\n3064\n</year>',
    '<type>\nIS Level 2\n</type>',
    '<motion_type>\nLeg\n</motion_type>',
    '<cruiseMP>\n1\n</cruiseMP>',
    '<jumpingMP>\n0\n</jumpingMP>',
    '<armor_type>\n28\n</armor_type>',
    '<armor_tech>\n1\n</armor_tech>',
    '<armor>\n6\n</armor>',
    '<Trooper Count>\n4\n</Trooper Count>',
    '<weightclass>\n1\n</weightclass>',
    '<chassis>\nbiped\n</chassis>',
    `<Squad Equipment>\nMission Equipment Storage:Body:SIZE:${storageKg}\n</Squad Equipment>`,
  ].join('\n');
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

describe('Battle Armor mass precision and editor/native agreement', () => {
  it('enforces whole-kg cap on Light (750 kg max), failing 751..755 kg with measured kg', () => {
    expect(assessTrooperMass(750, BAWeightClass.LIGHT)).toEqual({
      allocated: 0.75,
      design: 0.75,
      limit: 0.75,
      remaining: 0,
      excess: 0,
      overweight: false,
    });
    expect(assessTrooperMass(751, BAWeightClass.LIGHT)).toEqual({
      allocated: 0.751,
      design: 0.75,
      limit: 0.75,
      remaining: -0.001,
      excess: 0.001,
      overweight: true,
    });
    expect(assessTrooperMass(754, BAWeightClass.LIGHT)).toEqual({
      allocated: 0.754,
      design: 0.75,
      limit: 0.75,
      remaining: -0.004,
      excess: 0.004,
      overweight: true,
    });

    const passAtCap = validateTrooperMass(750, BAWeightClass.LIGHT);
    expect(passAtCap.isValid).toBe(true);
    expect(passAtCap.errors).toEqual([]);
    expect(passAtCap.breakdown.totalMass).toBe(750);

    const passSubHalfKg = validateTrooperMass(750.49, BAWeightClass.LIGHT);
    expect(passSubHalfKg.isValid).toBe(true);
    expect(passSubHalfKg.errors).toEqual([]);

    const failHalfKgTie = validateTrooperMass(750.5, BAWeightClass.LIGHT);
    expect(failHalfKgTie.isValid).toBe(false);

    const failAt751 = validateTrooperMass(751, BAWeightClass.LIGHT);
    expect(failAt751.isValid).toBe(false);
    expect(failAt751.breakdown.totalMass).toBe(751);
    expect(failAt751.errors).toEqual([
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 751 kg exceeds maximum 750 kg`,
    ]);

    const failAt754 = validateTrooperMass(754, BAWeightClass.LIGHT);
    expect(failAt754.isValid).toBe(false);
    expect(failAt754.breakdown.totalMass).toBe(754);
    expect(failAt754.errors).toEqual([
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 754 kg exceeds maximum 750 kg`,
    ]);

    const failAt755 = validateTrooperMass(755, BAWeightClass.LIGHT);
    expect(failAt755.isValid).toBe(false);
    expect(failAt755.breakdown.totalMass).toBe(755);
    expect(failAt755.errors).toEqual([
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 755 kg exceeds maximum 750 kg`,
    ]);
  });

  it('enforces strict whole-kg excess with no 0.25 t squad allowance across every BA weight class', () => {
    for (const weightClass of Object.values(BAWeightClass)) {
      const capKg = BA_WEIGHT_CLASS_LIMITS[weightClass].maxMassKg;
      expect(validateTrooperMass(capKg, weightClass).isValid).toBe(true);

      const fail1 = validateTrooperMass(capKg + 1, weightClass);
      expect(fail1.isValid).toBe(false);
      expect(fail1.errors[0]).toContain(`${capKg + 1} kg`);
      expect(fail1.errors[0]).toContain(`maximum ${capKg} kg`);

      const fail4 = validateTrooperMass(capKg + 4, weightClass);
      expect(fail4.isValid).toBe(false);
      expect(fail4.errors[0]).toContain(`${capKg + 4} kg`);
      expect(fail4.errors[0]).toContain(`maximum ${capKg} kg`);

      // Squad 0.25 t (250 kg) allowance must NOT apply to individual troopers.
      expect(validateTrooperMass(capKg + 200, weightClass).isValid).toBe(false);
    }
  });

  it('fails closed on non-finite trooper masses and invalid weight classes', () => {
    for (const badMass of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_VALUE,
    ]) {
      const result = validateTrooperMass(badMass, BAWeightClass.LIGHT);
      expect(result.isValid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(/^VAL-BA-CLASS:/);
    }

    const unknownClass = validateTrooperMass(
      500,
      'Unknown' as unknown as BAWeightClass,
    );
    expect(unknownClass.isValid).toBe(false);
    expect(unknownClass.errors[0]).toMatch(/^VAL-BA-CLASS:/);
  });

  it('preserves exact per-suit kg sums in computeTrooperMass without 10 kg rounding', () => {
    const breakdown750 = computeTrooperMass({
      armorPoints: 6, // 300 kg
      armorType: BAArmorType.STANDARD,
      chassisType: BAChassisType.BIPED,
      leftManipulator: BAManipulator.NONE,
      rightManipulator: BAManipulator.NONE,
      weapons: [],
      equipment: [
        {
          equipmentId: 'custom-gear',
          name: 'Custom Gear',
          location: 'Body' as never,
          massKg: 450,
          slotsUsed: 1,
        },
      ],
    });
    expect(breakdown750.totalMass).toBe(750);
    expect(
      validateTrooperMass(breakdown750.totalMass, BAWeightClass.LIGHT).isValid,
    ).toBe(true);

    const breakdown751 = computeTrooperMass({
      armorPoints: 6,
      armorType: BAArmorType.STANDARD,
      chassisType: BAChassisType.BIPED,
      leftManipulator: BAManipulator.NONE,
      rightManipulator: BAManipulator.NONE,
      weapons: [],
      equipment: [
        {
          equipmentId: 'custom-gear',
          name: 'Custom Gear',
          location: 'Body' as never,
          massKg: 451,
          slotsUsed: 1,
        },
      ],
    });
    expect(breakdown751.totalMass).toBe(751);
    expect(
      validateTrooperMass(breakdown751.totalMass, BAWeightClass.LIGHT).isValid,
    ).toBe(false);

    const breakdown754 = computeTrooperMass({
      armorPoints: 6,
      armorType: BAArmorType.STANDARD,
      chassisType: BAChassisType.BIPED,
      leftManipulator: BAManipulator.NONE,
      rightManipulator: BAManipulator.NONE,
      weapons: [],
      equipment: [
        {
          equipmentId: 'custom-gear',
          name: 'Custom Gear',
          location: 'Body' as never,
          massKg: 454,
          slotsUsed: 1,
        },
      ],
    });
    expect(breakdown754.totalMass).toBe(754);
    expect(
      validateTrooperMass(breakdown754.totalMass, BAWeightClass.LIGHT).isValid,
    ).toBe(false);
  });

  it('matches native sourceMassAdapter + constructionWeightErrors on 750 kg vs 751 kg / 754 kg while preserving exact per-suit and squad sums', () => {
    const doc750 = makeLightTrooperBlk(750);
    const facts750 = deriveBattleArmorSourceMass(doc750);
    expect(facts750.unresolved).toEqual([]);
    expect(facts750.quantities.weightDesign).toBe(3);
    expect(facts750.troopers.map((t) => t.total)).toEqual([
      0.75, 0.75, 0.75, 0.75,
    ]);
    expect(facts750.weightTotal).toBeCloseTo(3, 12);
    expect(facts750.quantities.weightRounded).toBe(3);
    expect(
      constructionWeightErrors(measureBlkSourceMass(doc750)!, 'BattleArmor'),
    ).toEqual([]);
    expect(validateTrooperMass(750, BAWeightClass.LIGHT).isValid).toBe(true);

    const doc751 = makeLightTrooperBlk(751);
    const facts751 = deriveBattleArmorSourceMass(doc751);
    expect(facts751.unresolved).toEqual([]);
    expect(facts751.troopers.map((t) => t.total)).toEqual([
      0.751, 0.751, 0.751, 0.751,
    ]);
    expect(facts751.weightTotal).toBeCloseTo(3.004, 12);
    expect(facts751.quantities.weightRounded).toBe(3.004);
    expect(
      constructionWeightErrors(measureBlkSourceMass(doc751)!, 'BattleArmor'),
    ).toHaveLength(3);
    expect(validateTrooperMass(751, BAWeightClass.LIGHT).isValid).toBe(false);

    const doc754 = makeLightTrooperBlk(754);
    const facts754 = deriveBattleArmorSourceMass(doc754);
    expect(facts754.unresolved).toEqual([]);
    expect(facts754.troopers.map((t) => t.total)).toEqual([
      0.754, 0.754, 0.754, 0.754,
    ]);
    expect(facts754.weightTotal).toBeCloseTo(3.016, 12);
    expect(facts754.quantities.weightRounded).toBe(3.016);
    expect(
      constructionWeightErrors(measureBlkSourceMass(doc754)!, 'BattleArmor'),
    ).toHaveLength(3);
    expect(validateTrooperMass(754, BAWeightClass.LIGHT).isValid).toBe(false);
  });
});
