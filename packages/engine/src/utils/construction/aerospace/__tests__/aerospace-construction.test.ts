/**
 * Aerospace Construction Tests
 *
 * Covers all VAL-AERO-* validation rules plus happy-path scenarios for each
 * construction calculator. Named scenarios map to canonical BattleTech units:
 *
 *   Shilone SL-17   — 65t ASF, Fusion, thrust 5
 *   Stuka STU-K5    — 100t ASF, Fusion, thrust 4
 *   Sparrowhawk SPR-H5 — 30t Conventional Fighter, ICE, thrust 7
 *   Seeker (shuttle) — 100t Small Craft, Fusion, crew 3
 */

import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { maxTotalArmorPoints } from '@/utils/construction/aerospace/armorArcCalculations';
import {
  makeSmallCraftCrew,
  quartersWeight,
} from '@/utils/construction/aerospace/crewCalculations';
import { calculateFuelPoints } from '@/utils/construction/aerospace/fuelCalculations';
import { defaultSI } from '@/utils/construction/aerospace/siCalculations';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import {
  validateAerospaceUnit,
  validateTonnage,
  validateThrust,
  validateSI,
  validateFuel,
  validateArcArmor,
  validateCrew,
} from '@/utils/construction/aerospace/validationRules';

/** Build a valid Shilone ASF input (65t, Fusion, thrust 5) */
function shiloneInput() {
  return {
    tonnage: 65,
    subType: AerospaceSubType.AEROSPACE_FIGHTER,
    engineType: AerospaceEngineType.FUSION,
    safeThrust: 5,
    structuralIntegrity: 7, // ceil(65/10) = 7
    fuelTons: 5,
    arcArmor: {
      [AerospaceArc.NOSE]: 10,
      [AerospaceArc.LEFT_WING]: 8,
      [AerospaceArc.RIGHT_WING]: 8,
      [AerospaceArc.AFT]: 4,
    },
    quartersTons: 0,
    crewCount: 0,
  };
}

/** Build a valid Stuka ASF input (100t, Fusion, thrust 4) */
function stukaInput() {
  return {
    tonnage: 100,
    subType: AerospaceSubType.AEROSPACE_FIGHTER,
    engineType: AerospaceEngineType.FUSION,
    safeThrust: 4,
    structuralIntegrity: 10, // ceil(100/10) = 10
    fuelTons: 5,
    arcArmor: {
      [AerospaceArc.NOSE]: 16,
      [AerospaceArc.LEFT_WING]: 10,
      [AerospaceArc.RIGHT_WING]: 10,
      [AerospaceArc.AFT]: 8,
    },
    quartersTons: 0,
    crewCount: 0,
  };
}

/** Build a valid Sparrowhawk CF input (30t, ICE, thrust 7) */
function sparrowhawkInput() {
  return {
    tonnage: 30,
    subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
    engineType: AerospaceEngineType.ICE,
    safeThrust: 7,
    structuralIntegrity: 3, // ceil(30/10) = 3
    fuelTons: 2,
    arcArmor: {
      [AerospaceArc.NOSE]: 5,
      [AerospaceArc.LEFT_WING]: 3,
      [AerospaceArc.RIGHT_WING]: 3,
      [AerospaceArc.AFT]: 2,
    },
    quartersTons: 0,
    crewCount: 0,
  };
}

/** Build a valid Seeker small craft input (100t, Fusion, crew 3) */
function seekerInput() {
  return {
    tonnage: 100,
    subType: AerospaceSubType.SMALL_CRAFT,
    engineType: AerospaceEngineType.FUSION,
    safeThrust: 3,
    structuralIntegrity: 10, // ceil(100/10) = 10
    fuelTons: 20,
    arcArmor: {
      [AerospaceArc.NOSE]: 20,
      [AerospaceArc.LEFT_SIDE]: 14,
      [AerospaceArc.RIGHT_SIDE]: 14,
      [AerospaceArc.AFT]: 8,
    },
    quartersTons: 15, // 3 crew × 5t
    crewCount: 3,
  };
}

describe('thrustCalculations', () => {
  describe('calculateMaxThrust', () => {
    it('safeThrust 5 → maxThrust 8 (ceil(5×1.5))', () => {
      expect(calculateMaxThrust(5)).toBe(8);
    });

    it('safeThrust 4 → maxThrust 6', () => {
      expect(calculateMaxThrust(4)).toBe(6);
    });

    it('safeThrust 7 → maxThrust 11', () => {
      expect(calculateMaxThrust(7)).toBe(11);
    });
  });
});

describe('siCalculations', () => {
  it('defaultSI: 65t → ceil(65/10) = 7', () => {
    expect(defaultSI(65)).toBe(7);
  });

  it('defaultSI: 30t → 3', () => {
    expect(defaultSI(30)).toBe(3);
  });
});

describe('fuelCalculations', () => {
  it('FuelCell: 3t → 180 fuel points (3 × 60)', () => {
    expect(calculateFuelPoints(3, AerospaceEngineType.FUEL_CELL)).toBe(180);
  });

  it('Seeker: 20t Fusion → 1600 fuel points', () => {
    expect(calculateFuelPoints(20, AerospaceEngineType.FUSION)).toBe(1600);
  });
});

describe('armorArcCalculations', () => {
  it('maxTotalArmorPoints: 65t ASF = 520, 30t CF = 30 (TestAero.maxArmorPoints:187-197)', () => {
    expect(maxTotalArmorPoints(65, AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      520,
    );
    expect(maxTotalArmorPoints(30, AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      30,
    );
  });
});

describe('crewCalculations', () => {
  it('quartersWeight: 3 crew, 0 pax, 0 marines → 15t', () => {
    expect(
      quartersWeight({ crew: 3, passengers: 0, marines: 0, quartersTons: 0 }),
    ).toBe(15);
  });

  it('quartersWeight: 2 crew + 4 pax → 2×5 + 4×3 = 22t', () => {
    expect(
      quartersWeight({ crew: 2, passengers: 4, marines: 0, quartersTons: 0 }),
    ).toBe(22);
  });

  it('makeSmallCraftCrew computes quartersTons automatically', () => {
    const crew = makeSmallCraftCrew(3, 0, 0);
    expect(crew.quartersTons).toBe(15);
  });
});

describe('VAL-AERO-TONNAGE', () => {
  it('Shilone 65t ASF — valid, no errors', () => {
    expect(
      validateTonnage(65, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toHaveLength(0);
  });

  it('Sparrowhawk 30t CF — valid, no errors', () => {
    expect(
      validateTonnage(30, AerospaceSubType.CONVENTIONAL_FIGHTER),
    ).toHaveLength(0);
  });
});

describe('VAL-AERO-THRUST', () => {
  it('Shilone Fusion ASF thrust 5 — no errors', () => {
    expect(
      validateThrust(
        AerospaceEngineType.FUSION,
        5,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toHaveLength(0);
  });

  it('Sparrowhawk ICE CF thrust 7 — no errors', () => {
    expect(
      validateThrust(
        AerospaceEngineType.ICE,
        7,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toHaveLength(0);
  });

  it.each([
    [
      'Fusion on CF → VAL-AERO-THRUST (illegal engine)',
      AerospaceEngineType.FUSION,
      5,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    ],
    [
      'ICE on ASF → VAL-AERO-THRUST (illegal engine)',
      AerospaceEngineType.ICE,
      5,
      AerospaceSubType.AEROSPACE_FIGHTER,
    ],
    [
      'safeThrust 13 on ASF → VAL-AERO-THRUST (exceeds cap of 12)',
      AerospaceEngineType.FUSION,
      13,
      AerospaceSubType.AEROSPACE_FIGHTER,
    ],
    [
      'safeThrust 7 on SmallCraft → VAL-AERO-THRUST (exceeds cap of 6)',
      AerospaceEngineType.FUSION,
      7,
      AerospaceSubType.SMALL_CRAFT,
    ],
  ])('%s', (_label, engineType, safeThrust, subType) => {
    const errors = validateThrust(engineType, safeThrust, subType);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-THRUST')).toBe(true);
  });
});

describe('VAL-AERO-SI', () => {
  it('Shilone SI=7 on 65t ASF — no errors', () => {
    expect(validateSI(7, AerospaceSubType.AEROSPACE_FIGHTER)).toHaveLength(0);
  });

  it('SI=21 on ASF → VAL-AERO-SI error (max 20)', () => {
    const errors = validateSI(21, AerospaceSubType.AEROSPACE_FIGHTER);
    expect(errors).toHaveLength(1);
    expect(errors[0].ruleId).toBe('VAL-AERO-SI');
  });

  it('SI=16 on CF → VAL-AERO-SI error (max 15)', () => {
    const errors = validateSI(16, AerospaceSubType.CONVENTIONAL_FIGHTER);
    expect(errors).toHaveLength(1);
    expect(errors[0].ruleId).toBe('VAL-AERO-SI');
  });

  it('SI=31 on SmallCraft → VAL-AERO-SI error (max 30)', () => {
    const errors = validateSI(31, AerospaceSubType.SMALL_CRAFT);
    expect(errors).toHaveLength(1);
    expect(errors[0].ruleId).toBe('VAL-AERO-SI');
  });
});

describe('VAL-AERO-FUEL', () => {
  it('Sparrowhawk 2t fuel CF — no errors (exactly at minimum)', () => {
    expect(validateFuel(2, AerospaceSubType.CONVENTIONAL_FIGHTER)).toHaveLength(
      0,
    );
  });
});

describe('VAL-AERO-ARC-MAX', () => {
  it('Shilone: valid arc allocations — no errors', () => {
    // Valid arcs have no independent clamp (MegaMekLab 62bf1936 UnitUtil.java:900-916).
    const { arcArmor, tonnage, subType } = shiloneInput();
    expect(validateArcArmor(arcArmor, tonnage, subType)).toHaveLength(0);
  });

  it('Stuka: valid arc allocations — no errors', () => {
    const { arcArmor, tonnage, subType } = stukaInput();
    expect(validateArcArmor(arcArmor, tonnage, subType)).toHaveLength(0);
  });

  it.each([
    ['Nose', AerospaceArc.NOSE],
    ['Wing', AerospaceArc.LEFT_WING],
  ])(
    '%s over fighter max (521 > 520) → VAL-AERO-ARC-MAX and VAL-AERO-ARMOR-TOTAL',
    (_label, arc) => {
      // Pinned MegaMek 48fcb2f64 TestAero.java:187-197,604-627: 65t ASF max = 520
      const errors = validateArcArmor(
        { [arc]: 521 },
        65,
        AerospaceSubType.AEROSPACE_FIGHTER,
      );
      expect(errors.map((e) => e.ruleId)).toEqual([
        'VAL-AERO-ARC-MAX',
        'VAL-AERO-ARMOR-TOTAL',
      ]);
    },
  );

  it('Seeker small craft: valid side arc allocations — no errors', () => {
    const { arcArmor, tonnage, subType } = seekerInput();
    expect(validateArcArmor(arcArmor, tonnage, subType)).toHaveLength(0);
  });

  it('Inapplicable arcs (factor=0) are silently ignored', () => {
    // LEFT_WING has factor 0 for small craft — allocating any amount should not error
    expect(
      validateArcArmor(
        { [AerospaceArc.LEFT_WING]: 99 },
        100,
        AerospaceSubType.SMALL_CRAFT,
      ),
    ).toHaveLength(0);
  });
});

describe('VAL-AERO-CREW', () => {
  it('SmallCraft with quarters + crew — no errors', () => {
    expect(validateCrew(AerospaceSubType.SMALL_CRAFT, 15, 3)).toHaveLength(0);
  });

  it('SmallCraft with 0 quarters → VAL-AERO-CREW error', () => {
    const errors = validateCrew(AerospaceSubType.SMALL_CRAFT, 0, 3);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-CREW')).toBe(true);
  });

  it('SmallCraft with 0 crew → VAL-AERO-CREW error', () => {
    const errors = validateCrew(AerospaceSubType.SMALL_CRAFT, 15, 0);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-CREW')).toBe(true);
  });

  it('SmallCraft with 0 quarters AND 0 crew → two VAL-AERO-CREW errors', () => {
    const errors = validateCrew(AerospaceSubType.SMALL_CRAFT, 0, 0);
    expect(errors.filter((e) => e.ruleId === 'VAL-AERO-CREW')).toHaveLength(2);
  });
});

describe('validateAerospaceUnit — full runner', () => {
  it.each([
    ['Shilone (ASF, 65t, Fusion, thrust 5) — clean build', shiloneInput],
    ['Stuka (ASF, 100t, Fusion, thrust 4) — clean build', stukaInput],
    ['Sparrowhawk (CF, 30t, ICE, thrust 7) — clean build', sparrowhawkInput],
    ['Seeker (SmallCraft, 100t, Fusion, crew 3) — clean build', seekerInput],
  ])('%s', (_label, build) => {
    expect(validateAerospaceUnit(build())).toHaveLength(0);
  });

  it.each([
    [
      'Shilone with Fusion engine swapped to ICE → VAL-AERO-THRUST',
      { engineType: AerospaceEngineType.ICE },
      'VAL-AERO-THRUST',
    ],
    [
      'Shilone with tonnage 101 → VAL-AERO-TONNAGE',
      { tonnage: 101 },
      'VAL-AERO-TONNAGE',
    ],
    [
      'Shilone with SI=21 → VAL-AERO-SI',
      { structuralIntegrity: 21 },
      'VAL-AERO-SI',
    ],
    [
      'Shilone with fuelTons=4 → VAL-AERO-FUEL',
      { fuelTons: 4 },
      'VAL-AERO-FUEL',
    ],
  ])('%s', (_label, patch, ruleId) => {
    const errors = validateAerospaceUnit({ ...shiloneInput(), ...patch });
    expect(errors.some((e) => e.ruleId === ruleId)).toBe(true);
  });

  it('Shilone with nose armor over 520 fighter max → VAL-AERO-ARC-MAX', () => {
    const input = {
      ...shiloneInput(),
      arcArmor: {
        [AerospaceArc.NOSE]: 521, // > 65 * 8 = 520
        [AerospaceArc.LEFT_WING]: 0,
        [AerospaceArc.RIGHT_WING]: 0,
        [AerospaceArc.AFT]: 0,
      },
    };
    const errors = validateAerospaceUnit(input);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-ARC-MAX')).toBe(true);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-ARMOR-TOTAL')).toBe(true);
  });

  it('Seeker with no quarters → VAL-AERO-CREW', () => {
    const input = { ...seekerInput(), quartersTons: 0 };
    const errors = validateAerospaceUnit(input);
    expect(errors.some((e) => e.ruleId === 'VAL-AERO-CREW')).toBe(true);
  });

  it('multiple violations are all reported', () => {
    // Tonnage + fuel both wrong
    const input = {
      ...shiloneInput(),
      tonnage: 101,
      fuelTons: 4,
    };
    const errors = validateAerospaceUnit(input);
    const ruleIds = errors.map((e) => e.ruleId);
    expect(ruleIds).toContain('VAL-AERO-TONNAGE');
    expect(ruleIds).toContain('VAL-AERO-FUEL');
  });
});
