import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import { smallCraftArmor } from '../armor';
import {
  validateAerospaceUnit,
  validateCrew,
  validateFuel,
  validateTonnage,
} from '../validationRules';

describe('aerospace validationRules precision and unavailable-measurement handling', () => {
  it('accepts binary64 fuel noise within 0.01t of minimum and formats real deficits cleanly', () => {
    expect(
      validateFuel(4.999999999999999, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toEqual([]);
    expect(validateFuel(4.996, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual([]);

    const below = validateFuel(4.994, AerospaceSubType.AEROSPACE_FIGHTER);
    expect(below).toHaveLength(1);
    expect(below[0].ruleId).toBe('VAL-AERO-FUEL');
    expect(below[0].message).toContain('4.99t');
    expect(below[0].message).not.toContain('4.994');

    const unavailable = validateFuel(
      Number.NaN,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0].ruleId).toBe('VAL-AERO-FUEL');
    expect(unavailable[0].message).toMatch(/unavailable/i);

    const infinite = validateFuel(
      Number.POSITIVE_INFINITY,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(infinite).toHaveLength(1);
    expect(infinite[0].message).toMatch(/unavailable/i);
  });

  it('validates small-craft crew quarters at 0.01t boundary and rejects NaN', () => {
    expect(validateCrew(AerospaceSubType.SMALL_CRAFT, 0.001, 2)).toEqual([
      {
        ruleId: 'VAL-AERO-CREW',
        message: 'Small craft must allocate tonnage for crew quarters',
      },
    ]);
    expect(validateCrew(AerospaceSubType.SMALL_CRAFT, 0.005, 2)).toEqual([]);

    const nanQuarters = validateCrew(
      AerospaceSubType.SMALL_CRAFT,
      Number.NaN,
      2,
    );
    expect(nanQuarters).toHaveLength(1);
    expect(nanQuarters[0].message).toMatch(/unavailable/i);

    const nanCrew = validateCrew(AerospaceSubType.SMALL_CRAFT, 10, Number.NaN);
    expect(nanCrew).toHaveLength(1);
    expect(nanCrew[0].ruleId).toBe('VAL-AERO-CREW');
  });

  it('rejects non-finite tonnage in validateTonnage', () => {
    const nanErr = validateTonnage(
      Number.NaN,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(nanErr).toHaveLength(1);
    expect(nanErr[0].ruleId).toBe('VAL-AERO-TONNAGE');
    expect(nanErr[0].message).toMatch(/unavailable/i);
  });

  it('aligns small-craft armorTonnage check with strict hundredths (TestSmallCraft.java:514-528) and rejects NaN', () => {
    const facts = {
      tonnage: 200,
      structuralIntegrity: 8,
      motionType: AerospaceMotionType.AERODYNE,
      techBase: TechBase.INNER_SPHERE,
      armorType: ArmorTypeEnum.STANDARD,
    };
    const limits = smallCraftArmor({ ...facts, armorTonnage: 0 });

    const baseInput = {
      tonnage: 200,
      subType: AerospaceSubType.SMALL_CRAFT,
      engineType: AerospaceEngineType.FUSION,
      safeThrust: 4,
      structuralIntegrity: 8,
      fuelTons: 20,
      arcArmor: { [AerospaceArc.NOSE]: 10 },
      quartersTons: 20,
      crewCount: 4,
    };

    // Sub-hundredth drift (+0.004t) passes, matching sourceValidation.ts:72.
    const driftErrors = validateAerospaceUnit({
      ...baseInput,
      smallCraftArmor: {
        ...facts,
        armorTonnage: limits.maximumTonnage + 0.004,
      },
    }).filter((e) => e.ruleId === 'VAL-AERO-ARMOR-TOTAL');
    expect(driftErrors).toEqual([]);

    // Real 0.01t excess (+0.005t) fails strictly (no +0.25t whole-unit aero allowance).
    const overErrors = validateAerospaceUnit({
      ...baseInput,
      smallCraftArmor: {
        ...facts,
        armorTonnage: limits.maximumTonnage + 0.005,
      },
    }).filter((e) => e.ruleId === 'VAL-AERO-ARMOR-TOTAL');
    expect(overErrors).toHaveLength(1);
    expect(overErrors[0].message).not.toMatch(/0\.005/);

    // NaN armorTonnage fails honestly instead of passing `NaN > max`.
    const nanErrors = validateAerospaceUnit({
      ...baseInput,
      smallCraftArmor: {
        ...facts,
        armorTonnage: Number.NaN,
      },
    }).filter((e) => e.ruleId === 'VAL-AERO-ARMOR-TOTAL');
    expect(nanErrors).toHaveLength(1);
    expect(nanErrors[0].message).toMatch(/unavailable/i);
  });
});
