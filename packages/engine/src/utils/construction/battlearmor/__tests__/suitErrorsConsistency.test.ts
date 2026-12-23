import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createMockBlkDocument } from '@/services/units/handlers/__tests__/BattleArmorUnitHandler.test-helpers';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { createNewBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBase } from '@/types/enums/TechBase';
import {
  BAArmorType,
  BAChassisType,
  BALocation,
  BAManipulator,
  BAMovementType,
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
  type IBattleArmorUnit,
} from '@/types/unit/BattleArmorInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import {
  measureBlkSourceMass,
  type IBlkSourceMass,
} from '@/utils/construction/blkSourceMass';
import { constructionWeightErrors } from '@/utils/validation/nativeConstructionMass';

import { validateBattleArmorConstruction } from '../validation';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
// (config/reference-policy/derivation.json goalPins.megamek):
// - EntityWeightClass.java:77,438-440 (BAWeightLimits = { 0.4, 0.75, 1, 1.5, 2 } t)
// - BattleArmor.java:1200-1201 (getTrooperWeight -> class limit)
// - TestBattleArmor.java:523-525 (getWeight = getTrooperWeight * squadSize)
// - TestBattleArmor.java:1033-1064 (squad check uses getMaxOverweight=0.25t;
//   per-trooper loop t=1..squadSize-1 is strict with no squad allowance)
// - TestBattleArmor.java:1293-1314 (calculateWeight(t) rounds to nearest kg)
// - RoundWeight.java:84-88, TestEntity.java:997-1000,2069-2074 (BattleArmor uses kg standard)
// Approved whole-kg policy compares Battle Armor per-trooper caps via assessWeightCap(..., 'kilogram').

const parser = new BlkParserService();

function makeLightConstructionUnit(
  equipmentMassKg: number,
  overrides: Partial<IBattleArmorUnit> = {},
): IBattleArmorUnit {
  // 6 pts Standard armor = 300 kg; base 1 MP = 0 extra MP kg; Basic Claws = 0 kg.
  // Total trooper mass = 300 + equipmentMassKg.
  return {
    id: 'suit-consistency-unit',
    name: 'Precision Suit BA',
    chassis: 'Precision Suit',
    model: 'MK-1',
    techBase: TechBase.INNER_SPHERE,
    chassisType: BAChassisType.BIPED,
    weightClass: BAWeightClass.LIGHT,
    squadSize: 4,
    movementType: BAMovementType.GROUND,
    groundMP: 1,
    jumpMP: 0,
    umuMP: 0,
    hasMechanicalJumpBoosters: false,
    armorType: BAArmorType.STANDARD,
    armorPointsPerTrooper: 6,
    leftManipulator: BAManipulator.BASIC_CLAW,
    rightManipulator: BAManipulator.BASIC_CLAW,
    weapons: [],
    equipment: [
      {
        equipmentId: 'mission-storage',
        name: 'Mission Storage',
        location: BALocation.BODY,
        massKg: equipmentMassKg,
        slotsUsed: 1,
      },
    ],
    hasMagneticClamp: false,
    hasMechanicalJumpBooster: false,
    hasPartialWing: false,
    hasDetachableWeaponPack: false,
    ...overrides,
  };
}

function makeLightBlk(
  targetTrooperKg: number,
  trooperCount = 4,
  extraTrooper1Kg = 0,
) {
  // IS Light biped Leg cruiseMP=1 -> structure 100 kg, 6 pts IS Standard armor -> 300 kg.
  const storageKg = targetTrooperKg - 400;
  const lines = [
    '<UnitType>\nBattleArmor\n</UnitType>',
    '<Name>\nSuit Precision Fixture\n</Name>',
    '<year>\n3064\n</year>',
    '<type>\nIS Level 2\n</type>',
    '<motion_type>\nLeg\n</motion_type>',
    '<cruiseMP>\n1\n</cruiseMP>',
    '<jumpingMP>\n0\n</jumpingMP>',
    '<armor_type>\n28\n</armor_type>',
    '<armor_tech>\n1\n</armor_tech>',
    '<armor>\n6\n</armor>',
    `<Trooper Count>\n${trooperCount}\n</Trooper Count>`,
    '<weightclass>\n1\n</weightclass>',
    '<chassis>\nbiped\n</chassis>',
    `<Squad Equipment>\nMission Equipment Storage:Body:SIZE:${storageKg}\n</Squad Equipment>`,
  ];
  if (extraTrooper1Kg > 0) {
    lines.push(
      `<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:${extraTrooper1Kg}\n</Trooper 1 Equipment>`,
    );
  }
  const parsed = parser.parse(lines.join('\n'));
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

describe('Section 1: validateBattleArmorConstruction delegates to validateTrooperMass', () => {
  it('accepts 750 kg and 750.49 kg on Light (750 kg cap) and rejects 751 kg and 754 kg with measured kg', () => {
    const pass750 = validateBattleArmorConstruction(
      makeLightConstructionUnit(450),
    );
    expect(pass750.trooperMassKg).toBe(750);
    expect(pass750.isValid).toBe(true);
    expect(pass750.errors).toEqual([]);

    const pass750Point49 = validateBattleArmorConstruction(
      makeLightConstructionUnit(450.49),
    );
    expect(pass750Point49.trooperMassKg).toBe(750.49);
    expect(pass750Point49.isValid).toBe(true);

    const fail751 = validateBattleArmorConstruction(
      makeLightConstructionUnit(451),
    );
    expect(fail751.trooperMassKg).toBe(751);
    expect(fail751.isValid).toBe(false);
    expect(fail751.errors).toEqual([
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 751 kg exceeds maximum 750 kg`,
    ]);

    const fail754 = validateBattleArmorConstruction(
      makeLightConstructionUnit(454),
    );
    expect(fail754.trooperMassKg).toBe(754);
    expect(fail754.isValid).toBe(false);
    expect(fail754.errors).toEqual([
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 754 kg exceeds maximum 750 kg`,
    ]);
  });

  it('enforces strict per-trooper cap without 0.25 t squad allowance', () => {
    const over200 = validateBattleArmorConstruction(
      makeLightConstructionUnit(650), // 300 + 650 = 950 kg (+200 kg < +250 kg squad allowance)
    );
    expect(over200.trooperMassKg).toBe(950);
    expect(over200.isValid).toBe(false);
    expect(over200.errors).toContain(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 950 kg exceeds maximum 750 kg`,
    );
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -500,
    Number.MAX_VALUE,
  ])(
    'fails closed on non-finite, negative, or overflow trooper mass (%s)',
    (badEquipmentKg) => {
      const result = validateBattleArmorConstruction(
        makeLightConstructionUnit(badEquipmentKg),
      );
      expect(result.isValid).toBe(false);
      expect(
        result.errors.some((e) =>
          e.startsWith(`${BA_VALIDATION_RULES.VAL_BA_CLASS}:`),
        ),
      ).toBe(true);
    },
  );
});

describe('Section 2: BattleArmorUnitHandler upper cap, raw minimum band, and fail-closed unknown', () => {
  const handler = createBattleArmorHandler();

  function parseUnitForWeightClass(weightClassCode: number) {
    const parsed = handler.parse(
      createMockBlkDocument({
        weightClass: weightClassCode,
        trooperCount: 4,
        armor: [2],
      }),
    );
    if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
    return parsed.data.unit;
  }

  it('uses strict whole-kg policy for upper cap (750 passes silently, 751, 754, and 950 fail as errors with measured kg)', () => {
    const light = parseUnitForWeightClass(1);

    const at750 = handler.validate({ ...light, weightPerTrooper: 750 });
    expect(at750.isValid).toBe(true);
    expect(at750.warnings).toEqual([]);

    const at751 = handler.validate({ ...light, weightPerTrooper: 751 });
    expect(at751.isValid).toBe(false);
    expect(at751.errors).toContain(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 751 kg exceeds maximum 750 kg`,
    );

    const at754 = handler.validate({ ...light, weightPerTrooper: 754 });
    expect(at754.isValid).toBe(false);
    expect(at754.errors).toContain(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 754 kg exceeds maximum 750 kg`,
    );

    // Squad +250 kg allowance must never apply to individual trooper upper cap.
    const at950 = handler.validate({ ...light, weightPerTrooper: 950 });
    expect(at950.isValid).toBe(false);
    expect(at950.errors).toContain(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: Light class trooper mass 950 kg exceeds maximum 750 kg`,
    );
  });

  it('keeps raw minimum class band separated as a warning (400 vs 401 Light; 750 vs 751 Medium)', () => {
    const light = parseUnitForWeightClass(1);
    const belowLight = handler.validate({ ...light, weightPerTrooper: 400 });
    expect(belowLight.isValid).toBe(true);
    expect(belowLight.warnings).toContain(
      'Weight per trooper (400kg) is below minimum 401kg for weight class Light',
    );
    expect(
      handler.validate({ ...light, weightPerTrooper: 401 }).warnings,
    ).toEqual([]);

    const medium = parseUnitForWeightClass(2);
    // 750 kg vs 751 kg both round to 0.75 t at 0.01 t — minimum band MUST stay raw kg.
    const belowMedium = handler.validate({ ...medium, weightPerTrooper: 750 });
    expect(belowMedium.isValid).toBe(true);
    expect(belowMedium.warnings).toContain(
      'Weight per trooper (750kg) is below minimum 751kg for weight class Medium',
    );
    expect(
      handler.validate({ ...medium, weightPerTrooper: 751 }).warnings,
    ).toEqual([]);
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    Number.MAX_VALUE,
  ])(
    'fails closed as an error on non-finite, negative, or overflow weightPerTrooper (%s)',
    (badWeight) => {
      const light = parseUnitForWeightClass(1);
      const result = handler.validate({
        ...light,
        weightPerTrooper: badWeight,
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    },
  );

  it('fails closed as an error on unknown baWeightClass without throwing', () => {
    const light = parseUnitForWeightClass(1);
    const result = handler.validate({
      ...light,
      baWeightClass: 'Unknown' as unknown as BattleArmorWeightClass,
    });
    expect(result.isValid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('checks strict whole-kg upper cap across every BA weight class without squad allowance', () => {
    const codes = [
      [0, BAWeightClass.PA_L],
      [1, BAWeightClass.LIGHT],
      [2, BAWeightClass.MEDIUM],
      [3, BAWeightClass.HEAVY],
      [4, BAWeightClass.ASSAULT],
    ] as const;
    for (const [code, wc] of codes) {
      const unit = parseUnitForWeightClass(code);
      const cap = BA_WEIGHT_CLASS_LIMITS[wc].maxMassKg;
      expect(
        handler.validate({ ...unit, weightPerTrooper: cap }).errors,
      ).toEqual([]);
      for (const delta of [1, 4]) {
        const over = handler.validate({
          ...unit,
          weightPerTrooper: cap + delta,
        });
        expect(over.isValid).toBe(false);
        expect(
          over.errors.some(
            (e) => e.includes(`${cap + delta} kg`) && e.includes(`${cap} kg`),
          ),
        ).toBe(true);
      }
    }
  });
});

describe('Section 3: nativeConstructionMass measured kg diagnostics, trooperIndex>0, and fail-closed unknown', () => {
  it('passes at 750 kg and reports actual measured 0.751 and 0.754 when overweight at 750 kg cap', () => {
    const mass750 = measureBlkSourceMass(makeLightBlk(750))!;
    expect(constructionWeightErrors(mass750, 'BattleArmor')).toEqual([]);

    const mass751 = measureBlkSourceMass(makeLightBlk(751))!;
    expect(constructionWeightErrors(mass751, 'BattleArmor')).toEqual([
      'Trooper 1 Weight: 0.751 is greater than 0.75',
      'Trooper 2 Weight: 0.751 is greater than 0.75',
      'Trooper 3 Weight: 0.751 is greater than 0.75',
    ]);

    const mass754 = measureBlkSourceMass(makeLightBlk(754))!;
    expect(constructionWeightErrors(mass754, 'BattleArmor')).toEqual([
      'Trooper 1 Weight: 0.754 is greater than 0.75',
      'Trooper 2 Weight: 0.754 is greater than 0.75',
      'Trooper 3 Weight: 0.754 is greater than 0.75',
    ]);
  });

  it('keeps strict per-trooper cap without squad 0.25 t allowance and preserves trooperIndex>0 semantics', () => {
    // 4-trooper squad: base 600 kg/trooper + 350 kg on Trooper 1 -> Trooper 1 is 950 kg (+200 kg),
    // squad total is 2.75 t <= 3.0 t. Trooper 1 must fail strictly without squad allowance.
    const overloadedSingle = measureBlkSourceMass(makeLightBlk(600, 4, 350))!;
    const singleErrors = constructionWeightErrors(
      overloadedSingle,
      'BattleArmor',
    );
    expect(singleErrors).toEqual([
      'Trooper 1 Weight: 0.95 is greater than 0.75',
    ]);

    // Pinned MegaMek TestBattleArmor.java:1050-1062: for (int t = 1; t < squadSize; t++).
    // A 1-trooper BLK has only trooperIndex 0, so the per-trooper loop does not fire;
    // the squad check alone runs (with its 0.25 t allowance).
    const singleTrooperWithinAllowance = measureBlkSourceMass(
      makeLightBlk(800, 1),
    )!;
    expect(
      constructionWeightErrors(singleTrooperWithinAllowance, 'BattleArmor'),
    ).toEqual([]);

    const singleTrooperOverSquadAllowance = measureBlkSourceMass(
      makeLightBlk(1010, 1),
    )!;
    expect(
      constructionWeightErrors(singleTrooperOverSquadAllowance, 'BattleArmor'),
    ).toEqual(['Squad Weight: 1.01 is greater than 0.75']);
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -0.01,
    Number.MAX_VALUE,
  ])(
    'fails closed on invalid trooper mass (%s) without rendering an em-dash placeholder',
    (badTotal) => {
      const source = measureBlkSourceMass(makeLightBlk(600, 4))!;
      const synthetic: IBlkSourceMass = {
        ...source,
        troopers: source.troopers!.map((trooper) =>
          trooper.trooperIndex === 1
            ? { ...trooper, total: badTotal }
            : trooper,
        ),
      };
      const errors = constructionWeightErrors(synthetic, 'BattleArmor');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/Trooper 1/);
      expect(errors[0]).toMatch(/unavailable|invalid/i);
      expect(errors[0]).not.toContain('—');
    },
  );

  it('fails closed on invalid squad mass without rendering an em-dash placeholder', () => {
    const synthetic: IBlkSourceMass = {
      family: 'battleArmor',
      terms: {},
      weightDesign: 3,
      weightRounded: Number.NaN,
      troopers: [],
    };
    const errors = constructionWeightErrors(synthetic, 'BattleArmor');
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain('—');
  });
});

describe('Section 4: useBattleArmorStore prevents invalid calls from corrupting good state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('ignores zero, non-finite, negative, and overflow setWeightPerTrooper calls without corrupting good state or masquerading as zero', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    // IS Light biped Jump 3 (100 + 75) + 5 pts IS Standard armor (250) + 2 Battle Claws (30) = 455 kg
    expect(store.getState().weightPerTrooper).toBe(455);
    expect(store.getState().isModified).toBe(false);

    for (const badMass of [
      0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -50,
      Number.MAX_VALUE,
    ]) {
      store.getState().setWeightPerTrooper(badMass);
      expect(store.getState().weightPerTrooper).toBe(455);
      expect(store.getState().isModified).toBe(false);
    }

    // Valid edits continue to preserve exact measured kg.
    store.getState().setWeightPerTrooper(754);
    expect(store.getState().weightPerTrooper).toBe(754);
    expect(store.getState().isModified).toBe(true);

    store.getState().setWeightPerTrooper(755);
    expect(store.getState().weightPerTrooper).toBe(755);
  });

  it('ignores unknown setWeightClass calls without throwing or corrupting good state', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    expect(() =>
      store
        .getState()
        .setWeightClass('Unknown' as unknown as BattleArmorWeightClass),
    ).not.toThrow();
    expect(store.getState().weightClass).toBe(BattleArmorWeightClass.LIGHT);
    expect(store.getState().weightPerTrooper).toBe(455);
    expect(store.getState().isModified).toBe(false);
  });

  it('ignores non-finite numeric calls across movement, armor, squad size, and turret setters', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.MEDIUM,
      squadSize: 4,
    });
    const before = {
      squadSize: store.getState().squadSize,
      armorPerTrooper: store.getState().armorPerTrooper,
      groundMP: store.getState().groundMP,
      jumpMP: store.getState().jumpMP,
      umuMP: store.getState().umuMP,
      turretSize: store.getState().turretSize,
      bvFinal: store.getState().bvBreakdown?.final,
    };

    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      store.getState().setSquadSize(bad);
      store.getState().setArmorPerTrooper(bad);
      store.getState().setGroundMP(bad);
      store.getState().setJumpMP(bad);
      store.getState().setUmuMP(bad);
      store.getState().setTurretSize(bad);
    }

    const after = store.getState();
    expect(after.squadSize).toBe(before.squadSize);
    expect(after.armorPerTrooper).toBe(before.armorPerTrooper);
    expect(after.groundMP).toBe(before.groundMP);
    expect(after.jumpMP).toBe(before.jumpMP);
    expect(after.umuMP).toBe(before.umuMP);
    expect(after.turretSize).toBe(before.turretSize);
    expect(after.bvBreakdown?.final).toBe(before.bvFinal);
    expect(after.isModified).toBe(false);
  });
});
