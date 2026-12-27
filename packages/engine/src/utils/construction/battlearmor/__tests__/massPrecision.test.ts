import {
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import { measureBlkSourceMass } from '@/utils/construction/blkSourceMass';
import { constructionWeightErrors } from '@/utils/validation/nativeConstructionMass';

import { assessTrooperMass, validateTrooperMass } from '../mass';
import { deriveBattleArmorSourceMass } from '../sourceMassAdapter';
import { makeLightBlk } from './blkFixtures.test-helpers';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
// (config/reference-policy/derivation.json goalPins.megamek):
// - RoundWeight.java:84-88, TestEntity.java:997-1000,2069-2074 (BattleArmor uses kg standard)
// - EntityWeightClass.java:77,438-440 (BAWeightLimits = { 0.4, 0.75, 1, 1.5, 2 } t)
// - BattleArmor.java:1200-1201 (getTrooperWeight -> class limit)
// - TestBattleArmor.java:1050-1062 (per-trooper strict check, no squad allowance)
// - TestBattleArmor.java:1248,1304,1308-1314 (kg component/trooper rounding & squad sum)
// Approved whole-kg policy compares Battle Armor per-trooper caps via assessWeightCap(..., 'kilogram').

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

    const passSubHalfKg = validateTrooperMass(750.49, BAWeightClass.LIGHT);
    expect(passSubHalfKg.isValid).toBe(true);
    expect(passSubHalfKg.errors).toEqual([]);

    const failHalfKgTie = validateTrooperMass(750.5, BAWeightClass.LIGHT);
    expect(failHalfKgTie.isValid).toBe(false);

    for (const kg of [751, 754, 755]) {
      const fail = validateTrooperMass(kg, BAWeightClass.LIGHT);
      expect(fail.isValid).toBe(false);
      expect(fail.errors).toEqual([
        `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass ${kg} kg exceeds maximum 750 kg`,
      ]);
    }
  });

  it('enforces strict whole-kg excess with no 0.25 t squad allowance across every BA weight class', () => {
    for (const weightClass of Object.values(BAWeightClass)) {
      const capKg = BA_WEIGHT_CLASS_LIMITS[weightClass].maxMassKg;
      expect(validateTrooperMass(capKg, weightClass).isValid).toBe(true);

      for (const delta of [1, 4]) {
        const fail = validateTrooperMass(capKg + delta, weightClass);
        expect(fail.isValid).toBe(false);
        expect(fail.errors[0]).toContain(`${capKg + delta} kg`);
        expect(fail.errors[0]).toContain(`maximum ${capKg} kg`);
      }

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

  it('matches native sourceMassAdapter + constructionWeightErrors on 750 kg vs 751 kg / 754 kg while preserving exact per-suit and squad sums', () => {
    // [suit kg, per-suit t, squad t, rounded t, native errors, editor valid]
    for (const [kg, suit, total, rounded, errorCount, isValid] of [
      [750, 0.75, 3, 3, 0, true],
      [751, 0.751, 3.004, 3.004, 3, false],
      [754, 0.754, 3.016, 3.016, 3, false],
    ] as const) {
      const doc = makeLightBlk(kg);
      const facts = deriveBattleArmorSourceMass(doc);
      expect(facts.unresolved).toEqual([]);
      expect(facts.quantities.weightDesign).toBe(3);
      expect(facts.troopers.map((t) => t.total)).toEqual([
        suit,
        suit,
        suit,
        suit,
      ]);
      expect(facts.weightTotal).toBeCloseTo(total, 12);
      expect(facts.quantities.weightRounded).toBe(rounded);
      expect(
        constructionWeightErrors(measureBlkSourceMass(doc)!, 'BattleArmor'),
      ).toHaveLength(errorCount);
      expect(validateTrooperMass(kg, BAWeightClass.LIGHT).isValid).toBe(
        isValid,
      );
    }
  });
});
