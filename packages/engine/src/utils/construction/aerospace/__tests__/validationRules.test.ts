/**
 * Aerospace VAL-AERO-* validation rule invariants.
 *
 * Each rule is responsible for one construction constraint:
 *   VAL-AERO-TONNAGE      tonnage range per sub-type
 *   VAL-AERO-THRUST       engine legality + safe thrust cap
 *   VAL-AERO-SI           SI ≤ class max
 *   VAL-AERO-FUEL         fuel ≥ class minimum
 *   VAL-AERO-ARC-MAX      per-arc armor ≤ arc max
 *   VAL-AERO-CREW         small craft must allocate quarters
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  AERO_VALIDATION_RULE_IDS,
  validateAerospaceUnit,
  validateArcArmor,
  validateCrew,
  validateFuel,
  validateSI,
  validateThrust,
  validateTonnage,
} from '../validationRules';

describe('validateTonnage (VAL-AERO-TONNAGE)', () => {
  it('passes for ASF in 5-100 t range', () => {
    expect(validateTonnage(50, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual([]);
    expect(validateTonnage(5, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual([]);
    expect(validateTonnage(100, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual(
      [],
    );
  });

  it('flags ASF tonnage outside 5-100', () => {
    expect(validateTonnage(4, AerospaceSubType.AEROSPACE_FIGHTER)).toHaveLength(
      1,
    );
    expect(
      validateTonnage(101, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toHaveLength(1);
  });

  it('uses CF range 5-50', () => {
    expect(validateTonnage(50, AerospaceSubType.CONVENTIONAL_FIGHTER)).toEqual(
      [],
    );
    expect(
      validateTonnage(51, AerospaceSubType.CONVENTIONAL_FIGHTER),
    ).toHaveLength(1);
  });

  it('uses small-craft range 100-200', () => {
    expect(validateTonnage(100, AerospaceSubType.SMALL_CRAFT)).toEqual([]);
    expect(validateTonnage(99, AerospaceSubType.SMALL_CRAFT)).toHaveLength(1);
    expect(validateTonnage(201, AerospaceSubType.SMALL_CRAFT)).toHaveLength(1);
  });
});

describe('validateThrust (VAL-AERO-THRUST)', () => {
  it('flags illegal engine type for sub-type', () => {
    const errs = validateThrust(
      AerospaceEngineType.FUSION,
      6,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    );
    expect(errs).toHaveLength(1);
    expect(errs[0].ruleId).toBe('VAL-AERO-THRUST');
  });

  it('flags safeThrust above class cap', () => {
    const errs = validateThrust(
      AerospaceEngineType.FUSION,
      13, // ASF cap = 12
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(errs).toHaveLength(1);
  });

  it('returns empty when both checks pass', () => {
    const errs = validateThrust(
      AerospaceEngineType.FUSION,
      8,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(errs).toEqual([]);
  });
});

describe('validateSI (VAL-AERO-SI)', () => {
  it('flags SI above class max', () => {
    expect(validateSI(21, AerospaceSubType.AEROSPACE_FIGHTER)).toHaveLength(1); // max 20
    expect(validateSI(16, AerospaceSubType.CONVENTIONAL_FIGHTER)).toHaveLength(
      1,
    ); // max 15
  });

  it('passes when SI is at or below max', () => {
    expect(validateSI(20, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual([]);
    expect(validateSI(30, AerospaceSubType.SMALL_CRAFT)).toEqual([]);
  });
});

describe('validateFuel (VAL-AERO-FUEL)', () => {
  it('flags fuel tonnage below sub-type minimum', () => {
    expect(validateFuel(4, AerospaceSubType.AEROSPACE_FIGHTER)).toHaveLength(1);
    expect(validateFuel(1, AerospaceSubType.CONVENTIONAL_FIGHTER)).toHaveLength(
      1,
    );
    expect(validateFuel(19, AerospaceSubType.SMALL_CRAFT)).toHaveLength(1);
  });

  it('passes at or above minimum', () => {
    expect(validateFuel(5, AerospaceSubType.AEROSPACE_FIGHTER)).toEqual([]);
    expect(validateFuel(20, AerospaceSubType.SMALL_CRAFT)).toEqual([]);
  });
});

describe('validateArcArmor (VAL-AERO-ARC-MAX)', () => {
  it('does not reject small-craft side armor using a fighter fraction', () => {
    expect(
      validateArcArmor(
        { [AerospaceArc.LEFT_SIDE]: 608 },
        200,
        AerospaceSubType.SMALL_CRAFT,
      ),
    ).toEqual([]);
  });
  const subType = AerospaceSubType.AEROSPACE_FIGHTER;
  it('passes when total armor is within fighter max without false per-arc rejections', () => {
    // Pinned MegaMek 48fcb2f64 TestAero.java:187-197,604-627: 50 t ASF max = 400.
    const errs = validateArcArmor(
      {
        [AerospaceArc.NOSE]: 140,
        [AerospaceArc.LEFT_WING]: 100,
        [AerospaceArc.RIGHT_WING]: 100,
        [AerospaceArc.AFT]: 60,
      },
      50,
      subType,
    );
    expect(errs).toEqual([]);
  });

  it('flags an arc exceeding the fighter maximum (TestAero.correctArmor:608-622)', () => {
    const errs = validateArcArmor(
      {
        [AerospaceArc.NOSE]: 401, // > 50 * 8 = 400
      },
      50,
      subType,
    );
    expect(errs.map((e) => e.ruleId)).toEqual([
      'VAL-AERO-ARC-MAX',
      'VAL-AERO-ARMOR-TOTAL',
    ]);
  });

  it('flags total armor exceeding ASF or CF maximum even when each arc is individually below it', () => {
    expect(
      validateArcArmor(
        {
          [AerospaceArc.NOSE]: 150,
          [AerospaceArc.LEFT_WING]: 100,
          [AerospaceArc.RIGHT_WING]: 100,
          [AerospaceArc.AFT]: 51,
        },
        50,
        subType,
      ).map((e) => e.ruleId),
    ).toEqual(['VAL-AERO-ARMOR-TOTAL']);

    expect(
      validateArcArmor(
        {
          [AerospaceArc.NOSE]: 20,
          [AerospaceArc.LEFT_WING]: 11,
          [AerospaceArc.RIGHT_WING]: 10,
          [AerospaceArc.AFT]: 10,
        },
        50,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ).map((e) => e.ruleId),
    ).toEqual(['VAL-AERO-ARMOR-TOTAL']);
  });

  it('ignores arcs that are not applicable to the sub-type (max=0)', () => {
    // ASF has no LEFT_SIDE; supplying points there is silently fine
    const errs = validateArcArmor(
      {
        [AerospaceArc.LEFT_SIDE]: 5,
      },
      50,
      subType,
    );
    expect(errs).toEqual([]);
  });
});

it('validates the whole small-craft budget without clamping locations', () => {
  const arcArmor = { [AerospaceArc.LEFT_SIDE]: 609 };
  const input = {
    tonnage: 200,
    subType: AerospaceSubType.SMALL_CRAFT,
    engineType: AerospaceEngineType.FUSION,
    safeThrust: 4,
    structuralIntegrity: 8,
    fuelTons: 20,
    arcArmor,
    quartersTons: 20,
    crewCount: 4,
    smallCraftArmor: {
      tonnage: 200,
      structuralIntegrity: 8,
      motionType: AerospaceMotionType.AERODYNE,
      techBase: TechBase.INNER_SPHERE,
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: 36,
    },
  };
  expect(
    validateAerospaceUnit(input).filter(
      (error) => error.ruleId === 'VAL-AERO-ARMOR-TOTAL',
    ),
  ).toEqual([
    {
      ruleId: 'VAL-AERO-ARMOR-TOTAL',
      message: 'Total armor 609 exceeds available armor 608',
    },
  ]);
  expect(arcArmor[AerospaceArc.LEFT_SIDE]).toBe(609);
  expect(
    validateAerospaceUnit({
      ...input,
      arcArmor: { [AerospaceArc.LEFT_SIDE]: 608 },
    }),
  ).toEqual([]);
});

describe('validateCrew (VAL-AERO-CREW)', () => {
  it('is a no-op for ASF and CF', () => {
    expect(validateCrew(AerospaceSubType.AEROSPACE_FIGHTER, 0, 0)).toEqual([]);
    expect(validateCrew(AerospaceSubType.CONVENTIONAL_FIGHTER, 0, 0)).toEqual(
      [],
    );
  });

  it('flags small craft missing quarters', () => {
    const errs = validateCrew(AerospaceSubType.SMALL_CRAFT, 0, 3);
    expect(errs.some((e) => /quarters/.test(e.message))).toBe(true);
  });

  it('flags small craft missing crew', () => {
    const errs = validateCrew(AerospaceSubType.SMALL_CRAFT, 20, 0);
    expect(errs.some((e) => /at least 1 crew/.test(e.message))).toBe(true);
  });
});

describe('validateAerospaceUnit (full runner)', () => {
  it('returns no errors for a legal ASF', () => {
    const errs = validateAerospaceUnit({
      tonnage: 50,
      subType: AerospaceSubType.AEROSPACE_FIGHTER,
      engineType: AerospaceEngineType.FUSION,
      safeThrust: 6,
      structuralIntegrity: 5,
      fuelTons: 5,
      arcArmor: {
        [AerospaceArc.NOSE]: 10,
        [AerospaceArc.LEFT_WING]: 8,
        [AerospaceArc.RIGHT_WING]: 8,
        [AerospaceArc.AFT]: 4,
      },
      quartersTons: 0,
      crewCount: 0,
    });
    expect(errs).toEqual([]);
  });

  it('aggregates errors across all rules', () => {
    const errs = validateAerospaceUnit({
      tonnage: 1000, // VAL-AERO-TONNAGE
      subType: AerospaceSubType.AEROSPACE_FIGHTER,
      engineType: AerospaceEngineType.ICE, // illegal for ASF → VAL-AERO-THRUST
      safeThrust: 99, // > cap → VAL-AERO-THRUST
      structuralIntegrity: 99, // > class max → VAL-AERO-SI
      fuelTons: 0, // < min → VAL-AERO-FUEL
      arcArmor: {},
      quartersTons: 0,
      crewCount: 0,
    });
    expect(errs.length).toBeGreaterThanOrEqual(4);
  });
});

describe('AERO_VALIDATION_RULE_IDS', () => {
  it('exposes the canonical 8 rule ids', () => {
    expect(AERO_VALIDATION_RULE_IDS).toEqual([
      'VAL-AERO-TONNAGE',
      'VAL-AERO-THRUST',
      'VAL-AERO-SI',
      'VAL-AERO-FUEL',
      'VAL-AERO-ARC-MAX',
      'VAL-AERO-ARMOR-TOTAL',
      'VAL-AERO-CREW',
      'VAL-AERO-WING-HEAVY',
      'VAL-AERO-BOMB-BAY',
    ]);
  });
});
