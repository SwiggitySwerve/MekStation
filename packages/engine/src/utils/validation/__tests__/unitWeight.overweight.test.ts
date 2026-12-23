/**
 * Pinned MegaMek (48fcb2f64a1b3f2d575707ce5653dad64927b587) & mm-data
 * (50f7efef0c9f775b0258f8283525ed4f906e1985) getMaxOverweight parity tests.
 *
 * Citations (megamek/src/megamek/common/... at 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - verifier/TestXMLOption.java:54-55,148-150     maxOverweight Java default = 0.25 t
 * - verifier/EntityVerifier.java:79-95            six JAXB TestXMLOption fields defaulted
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:34-36,84-86,135-137
 *   (byte-identical to mm-data data/mekfiles/UnitVerifierOptions.xml, blob 1c4633f146b5afc1ef516c7159bdb3199ae96918):
 *   defines <mek>, <protomek>, <tank> maxOverweight = 0; omits <aero> -> aeroOption keeps 0.25 t
 * - unittests/megamek/common/verifier/EntityVerifierTest.java:72 asserts aeroOption.getMaxOverweight() == 0.25
 * - verifier/TestEntity.java:137-163              getEntityVerifier dispatch order:
 *     unit.isSupportVehicle() -> TestSupportVehicle(tankOption -> 0) [before aero types]
 *     ETYPE_SMALL_CRAFT       -> TestSmallCraft(aeroOption -> 0.25)
 *     ETYPE_JUMPSHIP          -> TestAdvancedAerospace(aeroOption -> 0.25)
 *     ETYPE_AERO              -> TestAero(aeroOption -> 0.25)
 * - units/FixedWingSupport.java:57,131-133        extends ConvFighter, overrides isSupportVehicle() -> true
 * - verifier/TestEntity.java:246-248,1063-1094    correctWeight rejects iff (weight + getMaxOverweight()) < weightSum
 * - verifier/TestAero.java:793, TestSmallCraft.java:560,
 *   TestAdvancedAerospace.java:661, TestSupportVehicle.java:1006
 */

import type { IUnitTypeHandler } from '@/types/unit/UnitTypeHandler';
import type { IUnitValidationContext } from '@/types/validation/UnitValidationInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createAerospaceHandler } from '@/services/units/handlers/AerospaceUnitHandler';
import { createConventionalFighterHandler } from '@/services/units/handlers/ConventionalFighterUnitHandler';
import { createDropShipHandler } from '@/services/units/handlers/DropShipUnitHandler';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { createJumpShipHandler } from '@/services/units/handlers/JumpShipUnitHandler';
import { createSmallCraftHandler } from '@/services/units/handlers/SmallCraftUnitHandler';
import { createSpaceStationHandler } from '@/services/units/handlers/SpaceStationUnitHandler';
import { createSupportVehicleHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { createVehicleHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { createVTOLHandler } from '@/services/units/handlers/VTOLUnitHandler';
import { createWarShipHandler } from '@/services/units/handlers/WarShipUnitHandler';
import { WeightOverflowValidation } from '@/services/validation/rules/universal/WeightOverflowValidation';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { validateAerospaceSource } from '@/utils/construction/aerospace/sourceValidation';
import {
  aerospaceSourceWeight,
  type Source,
} from '@/utils/construction/aerospace/sourceWeight';
import { checkWeightConsistency } from '@/utils/serialization/DataIntegrityValidator';
import {
  TotalWeightRule,
  WeightRoundingRule,
} from '@/utils/validation/rules/StandardValidationRules.weight';
import { getCategoryForUnitType } from '@/utils/validation/UnitCategoryMapper';
import {
  AERO_MAX_OVERWEIGHT_TONS,
  STRICT_MAX_OVERWEIGHT_TONS,
  getMaxOverweight,
  assessUnitWeight,
  assessWeightCap,
  assessWeightWithAllowance,
  isOverWeightCap,
  isUnitOverweight,
  unitOverweightErrors,
  type IUnitOverweightContext,
} from '@/utils/validation/unitWeight';

const OVERWEIGHT_GRID = [0, 0.1, 0.25, 0.3] as const;

function measureTolerance(accepts: (overweight: number) => boolean): number {
  expect(accepts(0)).toBe(true);
  let tolerance = 0;
  for (const over of OVERWEIGHT_GRID) {
    if (!accepts(over)) break;
    tolerance = over;
  }
  return tolerance;
}

const parser = new BlkParserService();

function parseBlk(content: string) {
  const result = parser.parse(content);
  if (!result.success) throw new Error(JSON.stringify(result.error));
  return result.data.document;
}

function makeBlk(unitType: string, tonnage: number, extraTags = ''): string {
  return [
    '<BlockVersion>',
    '1',
    '</BlockVersion>',
    '<Version>',
    'MAM0',
    '</Version>',
    '<UnitType>',
    unitType,
    '</UnitType>',
    '<Name>',
    `Test ${unitType}`,
    '</Name>',
    '<Model>',
    'MK-1',
    '</Model>',
    '<year>',
    '3050',
    '</year>',
    '<type>',
    'IS Level 2',
    '</type>',
    '<tonnage>',
    String(tonnage),
    '</tonnage>',
    extraTags,
  ].join('\n');
}

describe('getMaxOverweight — pinned MegaMek 48fcb2f64 / mm-data 50f7efef0 rule', () => {
  it('exposes the proven 0.25 t aero default and 0 t strict constant', () => {
    expect(AERO_MAX_OVERWEIGHT_TONS).toBe(0.25);
    expect(STRICT_MAX_OVERWEIGHT_TONS).toBe(0);
  });

  it.each<[string, IUnitOverweightContext]>([
    [
      'UnitType.BATTLE_ARMOR (whole squad)',
      { unitType: UnitType.BATTLE_ARMOR },
    ],
    ['BLK BattleArmor (whole squad)', { unitType: 'BattleArmor' }],
    ['UnitType.AEROSPACE', { unitType: UnitType.AEROSPACE }],
    [
      'UnitType.CONVENTIONAL_FIGHTER',
      { unitType: UnitType.CONVENTIONAL_FIGHTER },
    ],
    ['UnitType.SMALL_CRAFT', { unitType: UnitType.SMALL_CRAFT }],
    ['UnitType.DROPSHIP', { unitType: UnitType.DROPSHIP }],
    ['UnitType.JUMPSHIP', { unitType: UnitType.JUMPSHIP }],
    ['UnitType.WARSHIP', { unitType: UnitType.WARSHIP }],
    ['UnitType.SPACE_STATION', { unitType: UnitType.SPACE_STATION }],
    ['BLK Aero', { unitType: 'Aero' }],
    ['BLK AeroSpaceFighter', { unitType: 'AeroSpaceFighter' }],
    ['BLK ConvFighter', { unitType: 'ConvFighter' }],
    ['BLK SmallCraft', { unitType: 'SmallCraft' }],
    ['BLK Dropship', { unitType: 'Dropship' }],
    ['BLK Jumpship', { unitType: 'Jumpship' }],
    ['BLK Warship', { unitType: 'Warship' }],
    ['BLK SpaceStation', { unitType: 'SpaceStation' }],
    [
      'ConvFighter with matching sourceUnitType',
      {
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        sourceUnitType: 'ConvFighter',
        isFixedWingSupport: false,
        isSupportVehicle: false,
      },
    ],
  ])(
    'returns 0.25 t for the default verifier allowance: %s',
    (_label, context) => {
      expect(getMaxOverweight(context)).toBe(0.25);
    },
  );

  it.each<[string, IUnitOverweightContext | undefined]>([
    ['omitted context (fail closed)', undefined],
    ['empty context', {}],
    ['blank unitType', { unitType: '   ' }],
    ['unknown unitType', { unitType: 'UnknownMechLikeThing' }],
    ['numeric-only unitType', { unitType: '12345' }],
    ['unrecognized suffix', { unitType: 'Aero123' }],
    [
      'malformed source alias',
      { unitType: UnitType.DROPSHIP, sourceUnitType: 'Drop-Ship.' },
    ],
    [
      'contradictory verifier family',
      { unitType: 'WarShip', sourceUnitType: 'Aero' },
    ],
    ['conflicting subtype', { unitType: 'SmallCraft', subType: 'JumpShip' }],
    ['UnitType.BATTLEMECH (mekOption = 0)', { unitType: UnitType.BATTLEMECH }],
    ['UnitType.OMNIMECH (mekOption = 0)', { unitType: UnitType.OMNIMECH }],
    [
      'UnitType.INDUSTRIALMECH (mekOption = 0)',
      { unitType: UnitType.INDUSTRIALMECH },
    ],
    [
      'UnitType.PROTOMECH (protomekOption = 0)',
      { unitType: UnitType.PROTOMECH },
    ],
    ['UnitType.VEHICLE (tankOption = 0)', { unitType: UnitType.VEHICLE }],
    ['UnitType.VTOL (tankOption = 0)', { unitType: UnitType.VTOL }],
    [
      'UnitType.SUPPORT_VEHICLE (tankOption = 0)',
      { unitType: UnitType.SUPPORT_VEHICLE },
    ],

    ['UnitType.INFANTRY (inapplicable)', { unitType: UnitType.INFANTRY }],
    ['BLK FixedWingSupport', { unitType: 'FixedWingSupport' }],
    ['BLK Fixed-Wing Support', { unitType: 'Fixed-Wing Support' }],
    [
      'Conventional Fighter with isFixedWingSupport: true',
      { unitType: UnitType.CONVENTIONAL_FIGHTER, isFixedWingSupport: true },
    ],
    [
      'Conventional Fighter with isSupportVehicle: true',
      { unitType: UnitType.CONVENTIONAL_FIGHTER, isSupportVehicle: true },
    ],
    [
      'Conventional Fighter with sourceUnitType: FixedWingSupport',
      {
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        sourceUnitType: 'FixedWingSupport',
      },
    ],
    [
      'Conventional Fighter with subType: FixedWingSupport',
      {
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        subType: 'FixedWingSupport',
      },
    ],
    [
      'Aerospace with isSupportVehicle: true (TestEntity:147 precedes ETYPE_AERO)',
      { unitType: UnitType.AEROSPACE, isSupportVehicle: true },
    ],
    [
      'Aerospace with conflicting sourceUnitType: Tank',
      { unitType: UnitType.AEROSPACE, sourceUnitType: 'Tank' },
    ],
    [
      'Aerospace with unrecognized sourceUnitType: 123',
      { unitType: UnitType.AEROSPACE, sourceUnitType: '123' },
    ],
    [
      'Vehicle with conflicting sourceUnitType: AeroSpaceFighter',
      { unitType: UnitType.VEHICLE, sourceUnitType: 'AeroSpaceFighter' },
    ],
  ])('returns 0 t (strict) for %s', (_label, context) => {
    expect(getMaxOverweight(context)).toBe(0);
  });
});

describe('isUnitOverweight and unitOverweightErrors — thresholds and invalid inputs', () => {
  it('rejects impossible inputs before a display boundary can obscure them', () => {
    for (const [total, design] of [
      [-0.001, 50],
      [0, -0.001],
      [-5, -5],
    ]) {
      expect(isUnitOverweight(total, design)).toBe(true);
      expect(unitOverweightErrors(total, design)).toEqual([
        expect.stringContaining('Invalid weight'),
      ]);
    }
    for (const allowance of [-0.001, Number.NaN, Infinity]) {
      expect(assessWeightWithAllowance(0, 50, allowance).overweight).toBe(true);
    }
  });
  it('rejects non-positive chassis capacity in unitOverweightErrors while allowing 0 t installed on a positive chassis (F6c)', () => {
    const aero: IUnitOverweightContext = { unitType: UnitType.AEROSPACE };
    expect(unitOverweightErrors(0, 0)).toEqual([
      expect.stringContaining('Invalid weight'),
    ]);
    expect(unitOverweightErrors(0, 0, aero)).toEqual([
      expect.stringContaining('Invalid weight'),
    ]);
    expect(unitOverweightErrors(0.1, 0, aero)).toEqual([
      expect.stringContaining('Invalid weight'),
    ]);
    expect(unitOverweightErrors(0, 50)).toEqual([]);
    expect(unitOverweightErrors(0, 50, aero)).toEqual([]);
  });
  it('enforces exact 0.25 t inclusive threshold for aeroOption families (TestEntity.java:1083)', () => {
    const ctx: IUnitOverweightContext = { unitType: UnitType.AEROSPACE };
    expect(isUnitOverweight(50, 50, ctx)).toBe(false);
    expect(isUnitOverweight(50.1, 50, ctx)).toBe(false);
    expect(isUnitOverweight(50.249999, 50, ctx)).toBe(false);
    expect(isUnitOverweight(50.25, 50, ctx)).toBe(false);
    expect(unitOverweightErrors(50.25, 50, ctx)).toEqual([]);

    expect(isUnitOverweight(50.250001, 50, ctx)).toBe(false);
    expect(isUnitOverweight(50.25499, 50, ctx)).toBe(false);
    expect(isUnitOverweight(50.255, 50, ctx)).toBe(true);
    expect(isUnitOverweight(50.26, 50, ctx)).toBe(true);
    expect(isUnitOverweight(50.3, 50, ctx)).toBe(true);
    expect(unitOverweightErrors(50.3, 50, ctx)).toEqual([
      'Total weight (50.30t) exceeds tonnage (50t)',
    ]);
  });

  it('enforces exact 0.25 t threshold at large capital tonnages', () => {
    const ctx: IUnitOverweightContext = { unitType: UnitType.WARSHIP };
    expect(isUnitOverweight(250000.25, 250000, ctx)).toBe(false);
    expect(unitOverweightErrors(250000.25, 250000, ctx)).toEqual([]);
    expect(isUnitOverweight(250000.26, 250000, ctx)).toBe(true);
    expect(unitOverweightErrors(250000.3, 250000, ctx)).toEqual([
      'Total weight (250000.30t) exceeds tonnage (250000t)',
    ]);
  });

  it('enforces strict 0 t threshold for FixedWingSupport and strict ground families', () => {
    for (const ctx of [
      undefined,
      { unitType: UnitType.VEHICLE },
      { unitType: UnitType.SUPPORT_VEHICLE },
      { unitType: UnitType.CONVENTIONAL_FIGHTER, isFixedWingSupport: true },
      { unitType: 'FixedWingSupport' },
    ] as Array<IUnitOverweightContext | undefined>) {
      expect(isUnitOverweight(50, 50, ctx)).toBe(false);
      expect(unitOverweightErrors(50, 50, ctx)).toEqual([]);

      expect(isUnitOverweight(50.001, 50, ctx)).toBe(false);
      expect(isUnitOverweight(50.00499, 50, ctx)).toBe(false);
      expect(isUnitOverweight(50.005, 50, ctx)).toBe(true);
      expect(isUnitOverweight(50.01, 50, ctx)).toBe(true);
      expect(isUnitOverweight(50.1, 50, ctx)).toBe(true);
      expect(isUnitOverweight(50.25, 50, ctx)).toBe(true);
      expect(unitOverweightErrors(50.1, 50, ctx)).toEqual([
        'Total weight (50.10t) exceeds tonnage (50t)',
      ]);
    }
  });

  it('fails closed on non-finite numbers and refuses tolerance when tonnage <= 0', () => {
    const aero: IUnitOverweightContext = { unitType: UnitType.AEROSPACE };
    for (const [weight, tonnage] of [
      [Number.NaN, 50],
      [50, Number.NaN],
      [Number.POSITIVE_INFINITY, 50],
      [50, Number.POSITIVE_INFINITY],
      [Number.NEGATIVE_INFINITY, 50],
      [50, Number.NEGATIVE_INFINITY],
    ] as const) {
      expect(isUnitOverweight(weight, tonnage, aero)).toBe(true);
      expect(unitOverweightErrors(weight, tonnage, aero)).toHaveLength(1);
    }

    // Whole-unit predicates and assessments reject nonpositive, nonfinite, overflow,
    // and runtime-malformed design tonnage (both strict and with aero +0.25 t tolerance).
    for (const badDesign of [
      0,
      -0,
      -0.001,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_VALUE,
      undefined as unknown as number,
      null as unknown as number,
      '50' as unknown as number,
      {} as unknown as number,
    ]) {
      const strict = assessUnitWeight(0, badDesign);
      expect(strict.design).toBeNaN();
      expect(strict.limit).toBeNaN();
      expect(strict.remaining).toBeNaN();
      expect(strict.excess).toBeNaN();
      expect(strict.overweight).toBe(true);
      expect(isUnitOverweight(0, badDesign)).toBe(true);
      expect(isUnitOverweight(0, badDesign, aero)).toBe(true);
      expect(assessWeightWithAllowance(0, badDesign, 0.25).overweight).toBe(
        true,
      );
      expect(assessWeightWithAllowance(0.1, badDesign, 0.25).limit).toBeNaN();
      expect(unitOverweightErrors(0, badDesign, aero)).toEqual([
        expect.stringContaining('Invalid weight'),
      ]);
    }

    // Whole-unit predicates reject negative, nonfinite, overflow, and malformed used mass
    // before 0.01 t rounding can hide sub-hundredth negatives like -0.001.
    for (const badUsed of [
      -0.001,
      -5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_VALUE,
      undefined as unknown as number,
      null as unknown as number,
      '10' as unknown as number,
    ]) {
      const assessment = assessUnitWeight(badUsed, 50, aero);
      expect(assessment.allocated).toBeNaN();
      expect(assessment.remaining).toBeNaN();
      expect(assessment.excess).toBeNaN();
      expect(assessment.overweight).toBe(true);
      expect(isUnitOverweight(badUsed, 50, aero)).toBe(true);
      expect(unitOverweightErrors(badUsed, 50, aero)).toEqual([
        expect.stringContaining('Invalid weight'),
      ]);
    }

    // Valid zero (including -0) used mass on positive chassis passes and normalizes -0 -> +0.
    const negZeroUsed = assessUnitWeight(-0, 50);
    expect(negZeroUsed.allocated).toBe(0);
    expect(Object.is(negZeroUsed.allocated, -0)).toBe(false);
    expect(negZeroUsed.remaining).toBe(50);
    expect(negZeroUsed.overweight).toBe(false);

    // Tiny positive authored design values (< 0.005 t) remain valid whole-unit tonnages
    // and retain family allowance rather than failing as nonpositive.
    for (const tinyDesign of [Number.MIN_VALUE, 0.001, 0.004]) {
      const zeroUsed = assessUnitWeight(0, tinyDesign);
      expect(zeroUsed).toEqual({
        allocated: 0,
        design: 0,
        limit: 0,
        remaining: 0,
        excess: 0,
        overweight: false,
      });
      expect(isUnitOverweight(tinyDesign, tinyDesign)).toBe(false);
      expect(unitOverweightErrors(tinyDesign, tinyDesign)).toEqual([]);
      expect(isUnitOverweight(0.005, tinyDesign)).toBe(true);

      const withAero = assessUnitWeight(0.25, tinyDesign, aero);
      expect(withAero.design).toBe(0);
      expect(withAero.limit).toBe(0.25);
      expect(withAero.excess).toBe(0);
      expect(withAero.overweight).toBe(false);
      expect(isUnitOverweight(0.26, tinyDesign, aero)).toBe(true);
    }

    // Overflow when adding allowance to a safe-hundredths design reports invalid, not overweight.
    const maxSafeHundredths = Number.MAX_SAFE_INTEGER / 100;
    expect(unitOverweightErrors(50, maxSafeHundredths, aero)).toEqual([
      expect.stringContaining('Invalid weight'),
    ]);
  });

  it('separates non-negative component capacity caps (assessWeightCap / isOverWeightCap) from whole-unit tonnage', () => {
    // Legitimate 0 t and -0 t component caps allow 0 t load with strict 0 t tolerance.
    for (const zeroCap of [0, -0]) {
      const zeroLoad = assessWeightCap(0, zeroCap);
      expect(zeroLoad).toEqual({
        allocated: 0,
        design: 0,
        limit: 0,
        remaining: 0,
        excess: 0,
        overweight: false,
      });
      expect(Object.is(zeroLoad.design, -0)).toBe(false);
      expect(isOverWeightCap(0, zeroCap)).toBe(false);
      expect(isOverWeightCap(0.004, zeroCap)).toBe(false);
      expect(isOverWeightCap(0.005, zeroCap)).toBe(true);
      expect(isOverWeightCap(0.1, zeroCap)).toBe(true);
    }

    // Positive caps enforce strict 0.01 t boundary without whole-unit aero allowance.
    expect(isOverWeightCap(0.504, 0.5)).toBe(false);
    expect(isOverWeightCap(0.505, 0.5)).toBe(true);

    // Negative, nonfinite, overflow, or malformed cap/used fail closed before rounding.
    for (const invalid of [
      -0.001,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_VALUE,
      undefined as unknown as number,
      null as unknown as number,
      '0' as unknown as number,
    ]) {
      expect(assessWeightCap(0, invalid).design).toBeNaN();
      expect(isOverWeightCap(0, invalid)).toBe(true);
      expect(assessWeightCap(invalid, 0).allocated).toBeNaN();
      expect(isOverWeightCap(invalid, 0)).toBe(true);
    }
  });
});

describe('AbstractUnitTypeHandler overweight probe parity (4 differing cells + strict controls)', () => {
  it('matches Java getMaxOverweight = 0.25 on TestAero, TestSmallCraft, and TestAdvancedAerospace handlers', () => {
    const cases = [
      {
        label: 'aerospace/TestAero (AeroSpaceFighter)',
        handler: createAerospaceHandler(),
        doc: parseBlk(
          makeBlk(
            'AeroSpaceFighter',
            50,
            '<SafeThrust>\n5\n</SafeThrust>\n<heatsinks>\n10\n</heatsinks>\n<fuel>\n400\n</fuel>\n<armor>\n10\n10\n10\n10\n</armor>',
          ),
        ),
      },
      {
        label: 'aerospace/TestAero (ConvFighter)',
        handler: createConventionalFighterHandler(),
        doc: parseBlk(
          makeBlk(
            'ConvFighter',
            50,
            '<SafeThrust>\n5\n</SafeThrust>\n<heatsinks>\n0\n</heatsinks>\n<fuel>\n160\n</fuel>\n<engine_type>\n1\n</engine_type>\n<armor>\n10\n10\n10\n10\n</armor>',
          ),
        ),
      },
      {
        label: 'aerospace/TestSmallCraft (SmallCraft)',
        handler: createSmallCraftHandler(),
        doc: parseBlk(
          makeBlk(
            'SmallCraft',
            100,
            '<SafeThrust>\n4\n</SafeThrust>\n<structural_integrity>\n6\n</structural_integrity>\n<heatsinks>\n10\n</heatsinks>\n<fuel>\n400\n</fuel>\n<armor>\n10\n10\n10\n10\n</armor>',
          ),
        ),
      },
      {
        label: 'capital/TestSmallCraft (DropShip)',
        handler: createDropShipHandler(),
        doc: parseBlk(
          makeBlk(
            'Dropship',
            3500,
            '<motion_type>\nSpheroid\n</motion_type>\n<SafeThrust>\n4\n</SafeThrust>\n<structural_integrity>\n10\n</structural_integrity>\n<heatsinks>\n50\n</heatsinks>\n<fuel>\n3000\n</fuel>\n<armor>\n10\n10\n10\n10\n</armor>\n<crew>\n6\n</crew>\n<officers>\n1\n</officers>\n<transporters>\ncrewquarters:42:0:1\n</transporters>',
          ),
        ),
      },
      {
        label: 'capital/TestAdvancedAerospace (JumpShip)',
        handler: createJumpShipHandler(),
        doc: parseBlk(
          makeBlk(
            'Jumpship',
            150000,
            '<SafeThrust>\n1\n</SafeThrust>\n<structural_integrity>\n10\n</structural_integrity>\n<heatsinks>\n50\n</heatsinks>\n<fuel>\n500\n</fuel>\n<armor>\n10\n10\n10\n10\n10\n10\n</armor>\n<crew>\n6\n</crew>\n<officers>\n1\n</officers>\n<transporters>\ncrewquarters:42:0:1\n</transporters>',
          ),
        ),
      },
      {
        label: 'capital/TestAdvancedAerospace (WarShip)',
        handler: createWarShipHandler(),
        doc: parseBlk(
          makeBlk(
            'Warship',
            200000,
            '<SafeThrust>\n2\n</SafeThrust>\n<structural_integrity>\n20\n</structural_integrity>\n<heatsinks>\n100\n</heatsinks>\n<fuel>\n1000\n</fuel>\n<armor>\n10\n10\n10\n10\n10\n10\n</armor>\n<crew>\n6\n</crew>\n<officers>\n1\n</officers>\n<transporters>\ncrewquarters:42:0:1\n</transporters>',
          ),
        ),
      },
      {
        label: 'capital/TestAdvancedAerospace (SpaceStation)',
        handler: createSpaceStationHandler(),
        doc: parseBlk(
          makeBlk(
            'SpaceStation',
            50000,
            '<SafeThrust>\n0\n</SafeThrust>\n<structural_integrity>\n10\n</structural_integrity>\n<heatsinks>\n50\n</heatsinks>\n<fuel>\n500\n</fuel>\n<armor>\n10\n10\n10\n10\n10\n10\n</armor>\n<crew>\n6\n</crew>\n<officers>\n1\n</officers>\n<transporters>\ncrewquarters:42:0:1\n</transporters>',
          ),
        ),
      },
    ];

    for (const { label, handler, doc } of cases) {
      const parsed = handler.parse(doc);
      expect({ label, success: parsed.success }).toEqual({
        label,
        success: true,
      });
      if (!parsed.success) continue;
      const sample = parsed.data.unit;
      const observed = measureTolerance(
        (over) =>
          !handler
            .validate({
              ...sample,
              totalWeight: sample.tonnage + over,
            } as never)
            .errors.some((msg) =>
              /^Total weight \(.*\) exceeds tonnage/.test(msg),
            ),
      );
      expect({ label, observed }).toEqual({ label, observed: 0.25 });

      // The same displayed mass must produce the same verdict for every handler.
      const epsilonErrors = handler
        .validate({
          ...sample,
          totalWeight: sample.tonnage + 0.250001,
        } as never)
        .errors.filter((msg) =>
          /^Total weight \(.*\) exceeds tonnage/.test(msg),
        );
      expect({ label, epsilonErrors: epsilonErrors.length }).toEqual({
        label,
        epsilonErrors: 0,
      });
    }
  });

  it('keeps FixedWingSupport strictly at 0 t across small, medium, large, synthetic, and ConvFighter dispatch', () => {
    const fwsHandler = new FixedWingSupportUnitHandler();
    const convHandler = createConventionalFighterHandler();

    for (const tonnage of [4.999, 50, 180]) {
      const doc = parseBlk(
        makeBlk(
          'FixedWingSupport',
          tonnage,
          '<motion_type>\nAerodyne\n</motion_type>\n<SafeThrust>\n4\n</SafeThrust>\n<heatsinks>\n0\n</heatsinks>\n<fuel>\n160\n</fuel>\n<engine_type>\n1\n</engine_type>\n<armor>\n0\n0\n0\n0\n</armor>',
        ),
      );
      const parsed = fwsHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) continue;
      const sample = parsed.data.unit;

      // 1. Direct FixedWingSupportUnitHandler
      const observedFws = measureTolerance(
        (over) =>
          !fwsHandler
            .validate({ ...sample, totalWeight: sample.tonnage + over })
            .errors.some((msg) =>
              /^Total weight \(.*\) exceeds tonnage/.test(msg),
            ),
      );
      expect({ tonnage, observedFws }).toEqual({ tonnage, observedFws: 0 });

      // 2. Same parsed FWS unit validated via ConventionalFighterUnitHandler stays strict
      const observedConvOnFws = measureTolerance(
        (over) =>
          !convHandler
            .validate({ ...sample, totalWeight: sample.tonnage + over })
            .errors.some((msg) =>
              /^Total weight \(.*\) exceeds tonnage/.test(msg),
            ),
      );
      expect({ tonnage, observedConvOnFws }).toEqual({
        tonnage,
        observedConvOnFws: 0,
      });

      // 3. Synthetic unit with FWS flags stripped, still validated by FixedWingSupportUnitHandler
      const stripped = {
        ...sample,
        isFixedWingSupport: undefined,
        isSupportVehicle: undefined,
        nativeAerospaceConstruction: undefined,
        totalWeight: sample.tonnage + 0.1,
      };
      expect(
        fwsHandler
          .validate(stripped)
          .errors.some((msg) =>
            /^Total weight \(.*\) exceeds tonnage/.test(msg),
          ),
      ).toBe(true);
    }
  });

  it('keeps Vehicle, VTOL, and SupportVehicle handlers strictly at 0 t', () => {
    const strictCases: {
      label: string;
      handler: Pick<IUnitTypeHandler, 'parse' | 'validate'>;
      doc: ReturnType<typeof parseBlk>;
    }[] = [
      {
        label: 'vehicles/TestTank (Vehicle)',
        handler: createVehicleHandler(),
        doc: parseBlk(
          makeBlk(
            'Tank',
            50,
            '<motion_type>\nTracked\n</motion_type>\n<cruiseMP>\n4\n</cruiseMP>\n<engine_type>\n0\n</engine_type>\n<armor>\n10\n10\n10\n10\n</armor>',
          ),
        ),
      },
      {
        label: 'vehicles/TestTank (VTOL)',
        handler: createVTOLHandler(),
        doc: parseBlk(
          makeBlk(
            'VTOL',
            25,
            '<motion_type>\nVTOL\n</motion_type>\n<cruiseMP>\n8\n</cruiseMP>\n<engine_type>\n0\n</engine_type>\n<armor>\n10\n10\n10\n10\n2\n</armor>',
          ),
        ),
      },
      {
        label: 'vehicles/TestSupportVehicle (SupportTank)',
        handler: createSupportVehicleHandler(),
        doc: parseBlk(
          makeBlk(
            'SupportTank',
            30,
            '<motion_type>\nWheeled\n</motion_type>\n<cruiseMP>\n4\n</cruiseMP>\n<engine_type>\n1\n</engine_type>\n<barrating>\n6\n</barrating>\n<armor>\n10\n10\n10\n10\n</armor>',
          ),
        ),
      },
    ];

    for (const { label, handler, doc } of strictCases) {
      const parsed = handler.parse(doc);
      expect({ label, success: parsed.success }).toEqual({
        label,
        success: true,
      });
      if (!parsed.success) continue;
      const sample = parsed.data.unit;
      expect(handler.validate(sample).errors).not.toEqual(
        expect.arrayContaining([
          expect.stringContaining('Construction weight unavailable'),
        ]),
      );
      const observed = measureTolerance(
        (over) =>
          !handler
            .validate({
              ...sample,
              totalWeight: sample.tonnage + over,
            })
            .errors.some((msg) =>
              /^Total weight \(.*\) exceeds tonnage/.test(msg),
            ),
      );
      expect({ label, observed }).toEqual({ label, observed: 0 });
    }
  });
});

describe('validateAerospaceSource — shared 0.25 t rule without altering mass derivation', () => {
  const baseFighter: Source = {
    unitType: 'AeroSpaceFighter',
    tonnage: 50,
    safeThrust: 5,
    year: 3050,
    type: 'IS Level 2',
    heatsinks: 10,
    fuel: 400,
    armor: [0, 0, 0, 0],
    rawTags: {},
  };

  it('applies the aerospace allowance at hundredths of a ton', () => {
    const mass = aerospaceSourceWeight(baseFighter);
    expect(mass).toBeDefined();
    // Exact +0.25 over tonnage is valid under aeroOption (TestAero.java:793 -> TestEntity.java:1083)
    const atLimit: Source = { ...baseFighter, tonnage: mass! - 0.25 };
    const atLimitMass = aerospaceSourceWeight(atLimit);
    expect(atLimitMass).toBeDefined();
    // Adjust tonnage so derived mass - tonnage is exactly 0.25
    const exactSource: Source = {
      ...baseFighter,
      safeThrust: 0,
      tonnage: 50,
      fuel: 800,
      heatsinks: 10,
    };
    const exactMass = aerospaceSourceWeight(exactSource)!;
    // engine=0, cockpit=3, fuel=10, sinks=0 => exactMass = 13.0 independent of tonnage
    expect(exactMass).toBe(13);

    expect(
      validateAerospaceSource({ ...exactSource, tonnage: exactMass - 0.25 }),
    ).toEqual([]);
    expect(
      validateAerospaceSource({ ...exactSource, tonnage: exactMass - 0.251 }),
    ).toEqual([]);
    expect(
      validateAerospaceSource({ ...exactSource, tonnage: exactMass - 0.26 }),
    ).toContain('Weight: 13.0 is greater than 12.74');
    expect(
      validateAerospaceSource({ ...exactSource, tonnage: exactMass - 0.3 }),
    ).toContain(
      `Weight: ${exactMass.toFixed(1)} is greater than ${(exactMass - 0.3).toFixed(1)}`,
    );
  });

  it('applies the exact same 0.25 t threshold to SmallCraft, Dropship, and Warship sources', () => {
    const cases: Array<{
      readonly source: Source;
      readonly targetMass: number;
    }> = [
      {
        // SmallCraft at 100.25 t -> target derived mass 100.5 t (+0.25 t exact)
        source: {
          unitType: 'SmallCraft',
          tonnage: 100.25,
          safeThrust: 0,
          structuralIntegrity: 1,
          year: 3050,
          type: 'IS Level 2',
          heatsinks: 0,
          fuel: 0,
          armor: [0, 0, 0, 0],
          rawTags: {},
          crew: 6,
          transporters: ['crewquarters:42:0:1'],
        },
        targetMass: 100.5,
      },
      {
        // Dropship at 1000.25 t -> target derived mass 1000.5 t (+0.25 t exact)
        source: {
          unitType: 'Dropship',
          tonnage: 1000.25,
          safeThrust: 0,
          structuralIntegrity: 1,
          year: 3050,
          type: 'IS Level 2',
          heatsinks: 0,
          fuel: 0,
          armor: [0, 0, 0, 0],
          rawTags: {},
          crew: 6,
          transporters: ['crewquarters:42:0:1'],
        },
        targetMass: 1000.5,
      },
      {
        // Warship at 1000.25 t -> target derived mass 1000.5 t (+0.25 t exact)
        source: {
          unitType: 'Warship',
          tonnage: 1000.25,
          safeThrust: 0,
          structuralIntegrity: 1,
          year: 3050,
          type: 'IS Level 2',
          armorType: 41,
          heatsinks: 0,
          fuel: 0,
          armor: [0, 0, 0, 0, 0, 0],
          rawTags: { kf_core: '0', sail: '0' },
          crew: 6,
          officers: 1,
          transporters: ['crewquarters:42:0:1'],
        },
        targetMass: 1000.5,
      },
    ];

    for (const { source, targetMass } of cases) {
      const baseMass = aerospaceSourceWeight(source);
      expect(baseMass).toBeDefined();
      const cargoNeeded = targetMass - baseMass!;
      expect(cargoNeeded).toBeGreaterThan(0);

      const atLimit: Source = {
        ...source,
        transporters: [
          ...(source.transporters ?? []),
          `cargobay:${cargoNeeded}:1:1`,
        ],
      };
      const atLimitMass = aerospaceSourceWeight(atLimit)!;
      expect(atLimitMass).toBe(targetMass);
      expect(atLimitMass - atLimit.tonnage).toBeCloseTo(0.25, 9);
      expect(
        validateAerospaceSource(atLimit).filter((e) => e.startsWith('Weight:')),
      ).toEqual([]);

      // A sub-hundredth difference at the allowance cannot create an error.
      const justOver: Source = {
        ...atLimit,
        tonnage: source.tonnage - 0.001,
      };
      const justOverMass = aerospaceSourceWeight(justOver)!;
      expect(justOverMass).toBe(targetMass);
      expect(justOverMass - justOver.tonnage).toBeCloseTo(0.251, 9);
      expect(
        validateAerospaceSource(justOver).filter((e) =>
          e.startsWith('Weight:'),
        ),
      ).toEqual([]);
      const heavier = { ...atLimit, tonnage: source.tonnage - 0.01 };
      expect(aerospaceSourceWeight(heavier)).toBe(targetMass);
      expect(validateAerospaceSource(heavier)).toContain(
        `Weight: ${targetMass.toFixed(1)} is greater than ${heavier.tonnage.toFixed(2)}`,
      );
    }
  });

  it('preserves undefined mass-bound semantics for ConvFighter and FixedWingSupport', () => {
    for (const unitType of ['ConvFighter', 'FixedWingSupport']) {
      const s: Source = { ...baseFighter, unitType };
      expect(aerospaceSourceWeight(s)).toBeUndefined();
      expect(
        validateAerospaceSource(s).filter((e) => e.startsWith('Weight:')),
      ).toEqual([]);
    }
  });
});

describe('Cross-caller agreement across all local overweight consumers', () => {
  function makeValidatableContext(
    unitType: UnitType,
    tonnage: number,
    allocatedWeight: number,
    extra: Record<string, unknown> = {},
  ): IUnitValidationContext {
    const unitCategory = getCategoryForUnitType(unitType);
    if (unitCategory === undefined)
      throw new Error(`Unknown unit type ${unitType}`);
    return {
      unitType,
      unitCategory,
      techBase: TechBase.INNER_SPHERE,
      cache: new Map(),
      unit: {
        id: 'test-unit',
        name: 'Test Unit',
        unitType,
        techBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.STANDARD,
        introductionYear: 3050,
        era: Era.CLAN_INVASION,
        weight: tonnage,
        cost: 1000,
        battleValue: 100,
        allocatedWeight,
        maxWeight: tonnage,
        ...extra,
      },
      options: { strictMode: true, includeWarnings: true, includeInfos: true },
    };
  }

  it.each<[string, UnitType, Record<string, unknown>, number]>([
    ['Aerospace Fighter', UnitType.AEROSPACE, {}, 0.25],
    ['Conventional Fighter', UnitType.CONVENTIONAL_FIGHTER, {}, 0.25],
    [
      'Fixed-Wing Support',
      UnitType.CONVENTIONAL_FIGHTER,
      { isFixedWingSupport: true },
      0,
    ],
    ['Small Craft', UnitType.SMALL_CRAFT, {}, 0.25],
    ['DropShip', UnitType.DROPSHIP, {}, 0.25],
    ['JumpShip', UnitType.JUMPSHIP, {}, 0.25],
    ['WarShip', UnitType.WARSHIP, {}, 0.25],
    ['Space Station', UnitType.SPACE_STATION, {}, 0.25],
    ['BattleMech', UnitType.BATTLEMECH, {}, 0],
    ['ProtoMech', UnitType.PROTOMECH, {}, 0],
    ['Vehicle', UnitType.VEHICLE, {}, 0],
    ['VTOL', UnitType.VTOL, {}, 0],
    ['Support Vehicle', UnitType.SUPPORT_VEHICLE, {}, 0],
  ])(
    'all callers agree on threshold for %s (%s)',
    (_label, unitType, extra, expectedTolerance) => {
      const tonnage = 50;
      const pureTol = measureTolerance(
        (over) =>
          unitOverweightErrors(tonnage + over, tonnage, {
            unitType,
            ...extra,
          }).length === 0,
      );
      const univTol = measureTolerance(
        (over) =>
          WeightOverflowValidation.validate(
            makeValidatableContext(unitType, tonnage, tonnage + over, extra),
          ).errors.length === 0,
      );
      const stdTol = measureTolerance(
        (over) =>
          TotalWeightRule.validate({
            unit: {
              unitType,
              tonnage,
              totalWeight: tonnage + over,
              ...extra,
            },
          } as never).errors.length === 0,
      );
      const integrityTol = measureTolerance(
        (over) =>
          checkWeightConsistency({
            unitType,
            tonnage,
            totalWeight: tonnage + over,
            ...extra,
          }).length === 0,
      );

      expect(pureTol).toBe(expectedTolerance);
      expect(univTol).toBe(expectedTolerance);
      expect(stdTol).toBe(expectedTolerance);
      expect(integrityTol).toBe(expectedTolerance);
    },
  );

  it.each([
    [UnitType.BATTLEMECH, 50, 0],
    [UnitType.VEHICLE, 0.3, 0],
    [UnitType.AEROSPACE, 50, 0.25],
    [UnitType.WARSHIP, 250000, 0.25],
    [UnitType.BATTLE_ARMOR, 3, 0.25],
  ] as const)(
    'uses one precision for %s across save, validation and warnings',
    (unitType, tonnage, allowance) => {
      for (const over of [0, 1e-10, 0.001, 0.004999, 0.005, 0.01]) {
        const totalWeight = tonnage + allowance + over;
        const unit = { unitType, tonnage, totalWeight };
        const midpoint = unitType === UnitType.BATTLE_ARMOR ? 0.0005 : 0.005;
        const errorCount = over >= midpoint ? 1 : 0;
        expect(
          unitOverweightErrors(totalWeight, tonnage, { unitType }),
        ).toHaveLength(errorCount);
        expect(checkWeightConsistency(unit)).toHaveLength(errorCount);
        expect(TotalWeightRule.validate({ unit } as never).errors).toHaveLength(
          errorCount,
        );
        expect(
          WeightOverflowValidation.validate(
            makeValidatableContext(unitType, tonnage, totalWeight),
          ).errors,
        ).toHaveLength(errorCount);
      }
    },
  );

  it('reports the visible hundredth for a real excess and never warns about an invisible remainder', () => {
    const data = {
      unitType: UnitType.BATTLEMECH,
      tonnage: 50,
      totalWeight: 50.005,
    };
    expect(checkWeightConsistency(data)[0]).toMatchObject({ actual: '50.01' });
    expect(
      TotalWeightRule.validate({ unit: data } as never).errors[0],
    ).toMatchObject({
      actual: '50.01',
      suggestion: 'Remove 0.01 tons of equipment',
    });
    expect(
      WeightOverflowValidation.validate(
        makeValidatableContext(data.unitType, 50, 50.005),
      ).errors[0]?.message,
    ).toContain('by 0.01 tons (50.01/50 tons)');
    const almostFull = { unit: { ...data, totalWeight: 49.999 } } as never;
    expect(TotalWeightRule.validate(almostFull).warnings).toHaveLength(0);
    expect(
      WeightRoundingRule.validate({ unit: { totalWeight: 49.996 } } as never)
        .warnings,
    ).toHaveLength(0);
    expect(
      WeightRoundingRule.validate({ unit: { totalWeight: 49.75 } } as never)
        .warnings,
    ).toHaveLength(0);
    expect(
      WeightRoundingRule.validate({ unit: { totalWeight: 49.99 } } as never)
        .warnings,
    ).toHaveLength(0);
  });

  it('rejects a zero-ton aerospace record as invalid capacity across all validators', () => {
    const data = { unitType: UnitType.AEROSPACE, tonnage: 0, totalWeight: 0.1 };
    expect(checkWeightConsistency(data)[0]).toMatchObject({
      path: 'tonnage',
      expected: '> 0',
      actual: '0',
    });
    expect(
      TotalWeightRule.validate({ unit: data } as never).errors[0],
    ).toMatchObject({
      path: 'tonnage',
      expected: '> 0',
      actual: '0',
    });
    expect(
      WeightOverflowValidation.validate(
        makeValidatableContext(UnitType.AEROSPACE, 0, 0.1, {}),
      ).errors[0],
    ).toMatchObject({
      field: 'maxWeight',
      expected: '> 0 tons',
      actual: '0 tons',
    });
  });

  it('keeps WeightOverflowValidation strict (0 t) when unitType is omitted (probeMechOverweightTolerance compatibility)', () => {
    const observed = measureTolerance(
      (over) =>
        WeightOverflowValidation.validate({
          unit: { allocatedWeight: 50 + over, maxWeight: 50 },
        } as never).errors.length === 0,
    );
    expect(observed).toBe(0);
  });
});
