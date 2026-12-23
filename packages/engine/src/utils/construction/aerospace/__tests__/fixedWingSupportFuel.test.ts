/**
 * Focused FixedWingSupport fuel requirement tests (`TestSupportVehicle.java:1025-1030`,
 * `FixedWingSupport.java:150-197`) covering:
 * 1. Exact `KG_PER_FUEL_POINT` table, Prop/Airship `ceil(kg * 0.75)` discount,
 *    Airship 300 t Medium boundary (`EntityWeightClass.java:90-93,256-261`), and
 *    `requiresFuel()` across every support engine code.
 * 2. Strict distinction between native missing `<fuel>`, authoritative zero `<fuel>0</fuel>`,
 *    malformed/negative `<fuel>`, and partial non-native / editor inputs.
 * 3. Direct `validateFixedWingSupport`, `FixedWingSupportUnitHandler` (native parse/validate,
 *    edited parsed unit, in-memory unit without native doc), editor helper
 *    `validateFixedWingSupportEditorFuel`, and `projectAerospaceEditorMassDocument` reachability.
 * 4. Canonical parity across all 33 pinned `mm-data` FixedWingSupport BLKs.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1025-1030` (`FixedWingSupport` fuel allocation check)
 *   - `FixedWingSupport.java:150-197` (`hasPropChassisMod`, `KG_PER_FUEL_POINT`, `kgPerFuelPoint`, `requiresFuel`)
 *   - `BLKFixedWingSupportFile.java:83-107,154-175` (hardcoded `AERODYNE`, required `<fuel>`, default `FUSION`)
 *   - `EntityWeightClass.java:90-93,256-261` (FWS `100/200 t` vs Airship `300/1000 t`)
 *   - `Engine.java:214-219,245-253,352-374` (`SUPPORT_VEE_ENGINE`, `isFusion`, `isFission`, `isSolar`)
 *   - `MiscType.java:10576-10583` (`PropChassisMod` / `F_PROP`)
 *   - `Aero.java:232,1026-1028,1056-1059` (`getOriginalFuel`, `setFuel`)
 *   - `BuildingBlock.java:245-291` (`getDataAsInt`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `SVStructureTab.java:915-922` (`refreshFuel` zeroes FWS fuel iff `kgPerFuelPoint() == 0`)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import fwsFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { EngineType } from '@/types/construction/EngineType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import { projectAerospaceEditorMassDocument } from '../editorMassDocument';
import {
  computeFixedWingSupportKgPerFuelPoint,
  computeFixedWingSupportFuelTonnage,
  computeFixedWingSupportWeight,
  fixedWingSupportRequiresFuel,
  FWS_FUEL_REQUIRED_ERROR,
  resolveFwsBlkFuelPoints,
  validateFixedWingSupport,
  validateFixedWingSupportEditorFuel,
  validateFixedWingSupportFuel,
  validateFixedWingSupportSourceFuel,
} from '../fixedWingSupport';
import { assessAerospaceSource } from '../sourceValidation';

const parser = new BlkParserService();
const fwsHandler = new FixedWingSupportUnitHandler();

const BASE_FWS_TAGS: Readonly<Record<string, string | undefined>> = {
  BlockVersion: '1',
  Version: 'MAM0',
  UnitType: 'FixedWingSupport',
  Name: 'Fuel Probe FWS',
  Model: 'FP-1',
  year: '3060',
  type: 'IS Level 2',
  motion_type: 'Aerodyne',
  SafeThrust: '4',
  fuel: '100',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  engine_tech_rating: '3',
  tonnage: '50',
  armor_type: '47',
  barrating: '6',
  armor: '10\n10\n10\n10',
};

function parseBlk(
  tags: Readonly<Record<string, string | undefined>>,
): IBlkDocument {
  const content = Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function importAndValidate(doc: IBlkDocument) {
  const parsed = fwsHandler.parse(doc);
  if (!parsed.success) {
    throw new Error(
      `FWS handler parse failed: ${JSON.stringify(parsed.error)}`,
    );
  }
  return {
    unit: parsed.data.unit,
    validation: fwsHandler.validate(parsed.data.unit),
  };
}

beforeAll(() => {
  initializeUnitTypeHandlers();
});

describe('FixedWingSupport requiresFuel and kgPerFuelPoint (FixedWingSupport.java:157-197)', () => {
  it('matches the pinned 3x6 KG_PER_FUEL_POINT table across Small, Medium, and Large', () => {
    const expected: readonly (readonly number[])[] = [
      [50, 30, 23, 15, 13, 10], // small (< 5 t)
      [63, 38, 25, 20, 18, 15], // medium (<= 100 t)
      [83, 50, 35, 28, 23, 20], // large (> 100 t)
    ];
    const tonnages = [4.999, 5, 100, 100.5, 200] as const;
    const sizeIndices = [0, 1, 1, 2, 2] as const;

    tonnages.forEach((tonnage, idx) => {
      const sizeIndex = sizeIndices[idx];
      for (let tech = 0; tech <= 5; tech++) {
        expect(
          computeFixedWingSupportKgPerFuelPoint({
            tonnage,
            engineTechRating: tech,
            engineCode: blkEngineCode('ICE'),
            hasPropChassisMod: false,
          }),
        ).toBe(expected[sizeIndex][tech]);
      }
    });
  });

  it('exempts ONLY Prop/Airship + Fusion/Fission/Solar and requires fuel for every other combination', () => {
    const exemptEngines = [
      blkEngineCode('FUSION'),
      blkEngineCode('FISSION'),
      blkEngineCode('SOLAR'),
    ];
    const alwaysFuelEngines = [
      blkEngineCode('ICE'),
      blkEngineCode('FUEL_CELL'),
      blkEngineCode('NONE'),
      blkEngineCode('MAGLEV'),
      blkEngineCode('STEAM'),
      blkEngineCode('BATTERY'),
      blkEngineCode('EXTERNAL'),
    ];

    for (const engineCode of exemptEngines) {
      // Non-prop Aerodyne still requires fuel.
      expect(
        fixedWingSupportRequiresFuel({
          engineCode,
          hasPropChassisMod: false,
          isAirship: false,
        }),
      ).toBe(true);
      expect(
        computeFixedWingSupportKgPerFuelPoint({
          tonnage: 50,
          engineTechRating: 3,
          engineCode,
          hasPropChassisMod: false,
          isAirship: false,
        }),
      ).toBe(20);

      // Prop Aerodyne exempt.
      expect(
        fixedWingSupportRequiresFuel({
          engineCode,
          hasPropChassisMod: true,
          isAirship: false,
        }),
      ).toBe(false);
      expect(
        computeFixedWingSupportKgPerFuelPoint({
          tonnage: 50,
          engineTechRating: 3,
          engineCode,
          hasPropChassisMod: true,
          isAirship: false,
        }),
      ).toBe(0);

      // Airship (without Prop) exempt.
      expect(
        fixedWingSupportRequiresFuel({
          engineCode,
          hasPropChassisMod: false,
          isAirship: true,
        }),
      ).toBe(false);
      expect(
        computeFixedWingSupportKgPerFuelPoint({
          tonnage: 200,
          engineTechRating: 3,
          engineCode,
          hasPropChassisMod: false,
          isAirship: true,
        }),
      ).toBe(0);

      // FixedWingSupport.java:195: hasEngine() === false still requires fuel.
      expect(
        fixedWingSupportRequiresFuel({
          engineCode,
          hasPropChassisMod: true,
          isAirship: true,
          hasEngine: false,
        }),
      ).toBe(true);
    }

    for (const engineCode of alwaysFuelEngines) {
      for (const [hasPropChassisMod, isAirship, expectedKg] of [
        [false, false, 20],
        [true, false, 15], // ceil(20 * 0.75) = 15
        [false, true, 15], // ceil(20 * 0.75) = 15
        [true, true, 15], // applied ONCE, never twice (would be 12 if doubled)
      ] as const) {
        expect(
          fixedWingSupportRequiresFuel({
            engineCode,
            hasPropChassisMod,
            isAirship,
          }),
        ).toBe(true);
        expect(
          computeFixedWingSupportKgPerFuelPoint({
            tonnage: 50,
            engineTechRating: 3,
            engineCode,
            hasPropChassisMod,
            isAirship,
          }),
        ).toBe(expectedKg);
      }
    }
  });

  it('applies Math.ceil(kg * 0.75) and distinct Airship 300 t Medium boundary (EntityWeightClass.java:90-93,256-261)', () => {
    // Small Tech D (15) -> ceil(11.25) = 12 (Boomerang Spotter Plane)
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 4.999,
        engineTechRating: 3,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: true,
      }),
    ).toBe(12);
    // Small Tech F (10) -> ceil(7.5) = 8
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 4.999,
        engineTechRating: 5,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: true,
      }),
    ).toBe(8);
    // Medium Tech A (63) -> ceil(47.25) = 48
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 50,
        engineTechRating: 0,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: true,
      }),
    ).toBe(48);
    // 200 t Aerodyne is Large (Tech D 28 -> ceil(21) = 21); 200 t Airship is Medium (<= 300 t, Tech D 20 -> 15).
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 200,
        engineTechRating: 3,
        engineCode: blkEngineCode('FUEL_CELL'),
        hasPropChassisMod: true,
        isAirship: false,
      }),
    ).toBe(21);
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 200,
        engineTechRating: 3,
        engineCode: blkEngineCode('FUEL_CELL'),
        hasPropChassisMod: false,
        isAirship: true,
      }),
    ).toBe(15);
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 300,
        engineTechRating: 3,
        engineCode: blkEngineCode('FUEL_CELL'),
        hasPropChassisMod: false,
        isAirship: true,
      }),
    ).toBe(15);
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 300.5,
        engineTechRating: 3,
        engineCode: blkEngineCode('FUEL_CELL'),
        hasPropChassisMod: false,
        isAirship: true,
      }),
    ).toBe(21);
  });

  it('returns undefined on non-SV combat engines, unknown codes, or invalid tonnage/tech rating', () => {
    for (const badCode of [
      blkEngineCode('XL'),
      blkEngineCode('XXL'),
      blkEngineCode('LIGHT'),
      blkEngineCode('COMPACT'),
      99,
      -1,
      Number.NaN,
    ]) {
      expect(
        fixedWingSupportRequiresFuel({
          engineCode: badCode,
          hasPropChassisMod: false,
        }),
      ).toBeUndefined();
      expect(
        computeFixedWingSupportKgPerFuelPoint({
          tonnage: 50,
          engineTechRating: 3,
          engineCode: badCode,
          hasPropChassisMod: false,
        }),
      ).toBeUndefined();
    }

    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 0,
        engineTechRating: 3,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: false,
      }),
    ).toBeUndefined();
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 50,
        engineTechRating: 6,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: false,
      }),
    ).toBeUndefined();
    expect(
      computeFixedWingSupportKgPerFuelPoint({
        tonnage: 50,
        engineTechRating: 1.5,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: false,
      }),
    ).toBeUndefined();
  });
});

describe('resolveFwsBlkFuelPoints 4-way boundary (BLKFixedWingSupportFile.java:89-93, BuildingBlock.java:245-291)', () => {
  it('distinguishes present positive/zero/comma ints, native missing, malformed/negative, and partial docs', () => {
    expect(
      resolveFwsBlkFuelPoints(parseBlk({ ...BASE_FWS_TAGS, fuel: '250' })),
    ).toEqual({
      status: 'present',
      fuelPoints: 250,
    });
    expect(
      resolveFwsBlkFuelPoints(parseBlk({ ...BASE_FWS_TAGS, fuel: '0' })),
    ).toEqual({
      status: 'present',
      fuelPoints: 0,
    });
    expect(
      resolveFwsBlkFuelPoints(parseBlk({ ...BASE_FWS_TAGS, fuel: '1,200' })),
    ).toEqual({
      status: 'present',
      fuelPoints: 1200,
    });

    // Native BLK omitting <fuel> is missing (BLKFixedWingSupportFile.java:90-92), never 0.
    expect(
      resolveFwsBlkFuelPoints(parseBlk({ ...BASE_FWS_TAGS, fuel: undefined })),
    ).toEqual({ status: 'missing' });

    // Malformed and negative <fuel> tags are invalid, never 0 and never permissive parseFloat prefixes.
    for (const badToken of ['', 'abc', '1.5', '10x', '-5', 'NaN', 'Infinity']) {
      const resolved = resolveFwsBlkFuelPoints(
        parseBlk({ ...BASE_FWS_TAGS, fuel: badToken }),
      );
      expect(resolved.status).toBe('invalid');
    }

    // Partial non-native mock without UnitType header and without fuel abstains.
    const partialDoc: IBlkDocument = {
      ...parseBlk(BASE_FWS_TAGS),
      fuel: undefined,
      rawTags: { Tonnage: '50' },
    };
    expect(resolveFwsBlkFuelPoints(partialDoc)).toEqual({
      status: 'absent-partial',
    });

    // Projected non-native editor document with explicit typed fuel=0 resolves as present 0.
    const projectedZero: IBlkDocument = {
      ...parseBlk(BASE_FWS_TAGS),
      fuel: 0,
      rawTags: {},
    };
    expect(resolveFwsBlkFuelPoints(projectedZero)).toEqual({
      status: 'present',
      fuelPoints: 0,
    });
  });
});

describe('One fuel input for source validity, measured mass and edits', () => {
  // BLKFixedWingSupportFile.java:89-106,154-158 and FixedWingSupport.java:169-196,
  // pinned 48fcb2f64. Medium class D uses 20 kg per point.
  it.each([
    ['1,200', 1200, 24],
    ['+25', 25, 0.5],
    ['26', 26, 1],
  ])(
    'measures the same fuel points as the handler for %s',
    (fuel, points, weight) => {
      const doc = parseBlk({ ...BASE_FWS_TAGS, fuel: String(fuel) });
      const { unit } = importAndValidate(doc);
      expect(unit.fuel).toBe(points);
      expect(computeFixedWingSupportWeight(doc)).toMatchObject({
        available: true,
        terms: { getFuelTonnage: weight },
      });
      expect(assessAerospaceSource(doc).measuredWeight).toBe(
        fwsHandler.calculateWeight(unit),
      );
    },
  );

  it('rejects a zero-fuel source once at each public boundary', () => {
    const doc = parseBlk({ ...BASE_FWS_TAGS, fuel: '0' });
    const { validation } = importAndValidate(doc);
    expect(validateFixedWingSupport(doc)).toEqual([FWS_FUEL_REQUIRED_ERROR]);
    expect(assessAerospaceSource(doc).errors).toEqual([
      FWS_FUEL_REQUIRED_ERROR,
    ]);
    expect(validation.errors).toEqual([FWS_FUEL_REQUIRED_ERROR]);
  });

  it.each(['Hull Equipment', 'slotless_equipment', 'Unrecognized Equipment'])(
    'does not count an uninstalled Prop mod in %s as a fuel exemption',
    (tag) => {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        fuel: '0',
        [tag]: 'PropChassisMod',
      });
      expect(validateFixedWingSupportSourceFuel(doc)).toEqual([
        FWS_FUEL_REQUIRED_ERROR,
      ]);
      expect(importAndValidate(doc).validation.errors).toContain(
        FWS_FUEL_REQUIRED_ERROR,
      );
    },
  );

  it('honors the authored numeric engine code and rejects a malformed numeric prefix', () => {
    const native = parseBlk(BASE_FWS_TAGS);
    const doc = {
      ...native,
      rawTags: { ...native.rawTags, engine_type: '1x' },
    };
    expect(computeFixedWingSupportWeight(doc)).toMatchObject({
      available: false,
      reason: expect.stringMatching(/engine_type/),
    });
  });

  it('rejects nonintegral fuel and unsupported engine codes at the fuel mass boundary', () => {
    const base = {
      tonnage: 50,
      engineTechRating: 3,
      engineCode: 1,
      hasPropChassisMod: false,
      fuelPoints: 25,
    };
    expect(
      computeFixedWingSupportFuelTonnage({ ...base, fuelPoints: 1.5 }),
    ).toBeUndefined();
    expect(
      computeFixedWingSupportFuelTonnage({
        ...base,
        engineCode: blkEngineCode('XL'),
      }),
    ).toBeUndefined();
  });

  it('remeasures an edited fuel quantity and clears stale native errors without mutating the source', () => {
    const doc = parseBlk({ ...BASE_FWS_TAGS, fuel: '0' });
    const { unit } = importAndValidate(doc);
    const base = fwsHandler.calculateWeight(unit);
    const repaired = { ...unit, fuel: 25 };
    expect(fwsHandler.calculateWeight(repaired)).toBeCloseTo(base + 0.5, 6);
    expect(fwsHandler.validate(repaired).errors).toEqual([]);
    const overloaded = { ...unit, fuel: 3000 };
    expect(fwsHandler.validate(overloaded).errors).toEqual([
      expect.stringMatching(/weight|tonnage/i),
    ]);
    expect(fwsHandler.calculateWeight(overloaded)).toBeCloseTo(base + 60, 6);
    expect(fwsHandler.validate(unit).errors).toEqual([FWS_FUEL_REQUIRED_ERROR]);
    expect(doc.rawTags.fuel).toBe('0');
  });

  it('can repair excess fuel and a malformed source without accepting other supplied overweight totals', () => {
    for (const fuel of ['3000', '5x']) {
      const { unit } = importAndValidate(parseBlk({ ...BASE_FWS_TAGS, fuel }));
      const repaired = { ...unit, fuel: 25 };
      expect(fwsHandler.validate(repaired).errors).toEqual([]);
      expect(
        fwsHandler.validate({ ...repaired, totalWeight: 75 }).isValid,
      ).toBe(false);
    }
  });
});

describe('Direct validateFixedWingSupport and FixedWingSupportUnitHandler fuel enforcement (TestSupportVehicle.java:1025-1030)', () => {
  it('rejects authoritative <fuel>0</fuel> on non-prop FWS across engines, Tech A ICE, and 0 SafeThrust', () => {
    for (const [label, overrides] of [
      ['Fusion (0)', { engine_type: '0' }],
      ['Omitted engine_type (defaults Fusion)', { engine_type: undefined }],
      ['ICE (1)', { engine_type: '1' }],
      ['Fuel Cell (6)', { engine_type: '6' }],
      ['Fission (7)', { engine_type: '7' }],
      ['Solar (12)', { engine_type: '12' }],
      ['Battery (11)', { engine_type: '11' }],
      ['Steam (10)', { engine_type: '10' }],
      ['None (8)', { engine_type: '8' }],
      ['Maglev (9)', { engine_type: '9' }],
      ['External (13)', { engine_type: '13' }],
      [
        'Tech A ICE (0-weight ground exception does NOT apply to FWS)',
        {
          engine_type: '1',
          engine_tech_rating: '0',
          structural_tech_rating: '0',
        },
      ],
      ['Stationary SafeThrust 0 ICE', { engine_type: '1', SafeThrust: '0' }],
      [
        'Non-prop chassis mod (STOL) + Fusion',
        { engine_type: '0', 'Body Equipment': 'STOLChassisMod' },
      ],
      [
        'Native BLK motion_type=Airship is ignored by BLKFixedWingSupportFile.java:84-85',
        { engine_type: '0', motion_type: 'Airship' },
      ],
    ] as const) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        fuel: '0',
        ...overrides,
      });
      expect({
        label,
        errors: validateFixedWingSupportSourceFuel(doc),
      }).toEqual({
        label,
        errors: [FWS_FUEL_REQUIRED_ERROR],
      });
      expect(validateFixedWingSupport(doc)).toContain(FWS_FUEL_REQUIRED_ERROR);
    }

    // Verify handler end-to-end on loadable engines (Fusion, ICE, Fuel Cell, Fission, Battery).
    for (const engineCode of ['0', '1', '6', '7', '11']) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        engine_type: engineCode,
        fuel: '0',
      });
      const { unit, validation } = importAndValidate(doc);
      expect(unit.fuel).toBe(0);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(FWS_FUEL_REQUIRED_ERROR);
      expect(
        validation.errors.filter((e) => e === FWS_FUEL_REQUIRED_ERROR),
      ).toHaveLength(1);
    }
  });

  it('allows <fuel>0</fuel> for Prop-driven Fusion/Fission/Solar (all aliases) and rejects Prop-driven ICE/FuelCell/Battery', () => {
    for (const propAlias of [
      'PropChassisMod',
      'Propeller-Driven',
      'SV Chassis Mod [Propeller-Driven]',
      'PropChassisMod:OMNI',
    ]) {
      for (const engineType of ['0', '7', '12', undefined]) {
        const doc = parseBlk({
          ...BASE_FWS_TAGS,
          engine_type: engineType,
          fuel: '0',
          'Body Equipment': propAlias,
        });
        expect(validateFixedWingSupportSourceFuel(doc)).toEqual([]);
        expect(validateFixedWingSupport(doc)).not.toContain(
          FWS_FUEL_REQUIRED_ERROR,
        );
      }
    }

    // Handler end-to-end: Prop + Fusion and Prop + Fission with <fuel>0</fuel> are valid!
    for (const engineType of ['0', '7']) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        engine_type: engineType,
        fuel: '0',
        'Body Equipment': 'PropChassisMod',
      });
      const { unit, validation } = importAndValidate(doc);
      expect(unit.fuel).toBe(0);
      expect(validation.isValid).toBe(true);
      expect(validation.errors).toEqual([]);
    }

    // Prop + ICE / Fuel Cell / Battery still require fuel!
    for (const engineType of ['1', '6', '11']) {
      const doc = parseBlk({
        ...BASE_FWS_TAGS,
        engine_type: engineType,
        fuel: '0',
        'Body Equipment': 'PropChassisMod',
      });
      expect(validateFixedWingSupport(doc)).toContain(FWS_FUEL_REQUIRED_ERROR);
      const { validation } = importAndValidate(doc);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(FWS_FUEL_REQUIRED_ERROR);
    }
  });

  it('accepts minimal positive <fuel>1</fuel> on every engine', () => {
    const doc = parseBlk({
      ...BASE_FWS_TAGS,
      engine_type: '1',
      fuel: '1',
    });
    expect(validateFixedWingSupport(doc)).toEqual([]);
    const { unit, validation } = importAndValidate(doc);
    expect(unit.fuel).toBe(1);
    expect(validation.isValid).toBe(true);
  });

  it('fails closed on native missing or malformed <fuel> without conflating with authoritative zero', () => {
    for (const badFuel of [undefined, '', 'abc', '1.5', '10x', '-5']) {
      const doc = parseBlk({ ...BASE_FWS_TAGS, fuel: badFuel });
      expect(validateFixedWingSupportSourceFuel(doc)).toEqual([]);
      expect(validateFixedWingSupport(doc)).not.toContain(
        FWS_FUEL_REQUIRED_ERROR,
      );

      const { unit, validation } = importAndValidate(doc);
      expect(Number.isNaN(unit.fuel)).toBe(true);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).not.toContain(FWS_FUEL_REQUIRED_ERROR);
      expect(validation.errors.join('\n')).toMatch(/fuel tag/i);
    }
  });

  it('enforces fuel on edited parsed units and in-memory FWS units without nativeAerospaceConstruction', () => {
    const validDoc = parseBlk({
      ...BASE_FWS_TAGS,
      engine_type: '0',
      fuel: '100',
    });
    const { unit: parsedValid } = importAndValidate(validDoc);
    expect(fwsHandler.validate(parsedValid).isValid).toBe(true);

    // Mutating fuel -> 0 on a parsed non-prop FWS catches the violation.
    const editedZero = { ...parsedValid, fuel: 0 };
    const editedZeroVal = fwsHandler.validate(editedZero);
    expect(editedZeroVal.isValid).toBe(false);
    expect(editedZeroVal.errors).toContain(FWS_FUEL_REQUIRED_ERROR);

    // Mutating fuel -> 100 on a parsed zero-fuel FWS clears the fuel error.
    const zeroDoc = parseBlk({ ...BASE_FWS_TAGS, engine_type: '0', fuel: '0' });
    const { unit: parsedZero } = importAndValidate(zeroDoc);
    expect(fwsHandler.validate(parsedZero).errors).toContain(
      FWS_FUEL_REQUIRED_ERROR,
    );
    expect(
      fwsHandler.validate({ ...parsedZero, fuel: 100 }).errors,
    ).not.toContain(FWS_FUEL_REQUIRED_ERROR);

    // In-memory FWS unit without nativeAerospaceConstruction.
    const inMemoryBase = {
      ...parsedValid,
      nativeAerospaceConstruction: undefined,
    };
    expect(fwsHandler.validate({ ...inMemoryBase, fuel: 0 }).errors).toContain(
      FWS_FUEL_REQUIRED_ERROR,
    );
    expect(
      fwsHandler.validate({
        ...inMemoryBase,
        fuel: 0,
        equipment: [
          {
            id: 'prop-1',
            equipmentId: 'PropChassisMod',
            name: 'PropChassisMod',
            location: AerospaceLocation.FUSELAGE,
          },
        ],
      }).errors,
    ).not.toContain(FWS_FUEL_REQUIRED_ERROR);
    // Malformed / absent fuel on in-memory unit abstains from zero-fuel diagnostic.
    expect(
      fwsHandler.validate({ ...inMemoryBase, fuel: Number.NaN }).errors,
    ).not.toContain(FWS_FUEL_REQUIRED_ERROR);
    expect(
      fwsHandler.validate({ ...inMemoryBase, fuel: -5 }).errors,
    ).not.toContain(FWS_FUEL_REQUIRED_ERROR);
  });

  it('abstains on partial non-native BLK mocks lacking fuel or engine_type', () => {
    const partialNoFuel: IBlkDocument = {
      ...parseBlk(BASE_FWS_TAGS),
      fuel: undefined,
      rawTags: { Tonnage: '50' },
    };
    expect(validateFixedWingSupportSourceFuel(partialNoFuel)).toEqual([]);
    expect(validateFixedWingSupport(partialNoFuel)).toEqual([]);

    const partialNoEngine: IBlkDocument = {
      ...parseBlk(BASE_FWS_TAGS),
      fuel: 0,
      engineType: undefined,
      rawTags: { Tonnage: '50' },
    };
    expect(validateFixedWingSupportSourceFuel(partialNoEngine)).toEqual([]);
  });
});

describe('Live editor FWS fuel adapter and editor projection reachability', () => {
  it('enforces TestSupportVehicle.java:1025-1030 on live editor states and respects partial inputs', () => {
    // Small FWS with < 2 t fuel (0.5 t / 40 pts) is valid (unlike ConvFighter 2 t floor).
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0.5,
        fuelPoints: 40,
        engineType: AerospaceEngineType.ICE,
        equipment: [],
      }),
    ).toEqual([]);

    // Non-prop Fusion/ICE/FuelCell at 0 fuel -> VAL-AERO-FUEL with exact pinned message.
    for (const engineType of [
      AerospaceEngineType.FUSION,
      AerospaceEngineType.ICE,
      AerospaceEngineType.FUEL_CELL,
    ]) {
      expect(
        validateFixedWingSupportEditorFuel({
          fuelTons: 0,
          fuelPoints: 0,
          engineType,
          equipment: [],
        }),
      ).toEqual([
        {
          ruleId: 'VAL-AERO-FUEL',
          message: FWS_FUEL_REQUIRED_ERROR,
        },
      ]);
    }

    // Prop-driven Fusion at 0 fuel is valid; Prop-driven ICE/FuelCell still fails.
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        fuelPoints: 0,
        engineType: AerospaceEngineType.FUSION,
        equipment: [{ equipmentId: 'PropChassisMod' }],
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        fuelPoints: 0,
        engineType: AerospaceEngineType.ICE,
        equipment: [{ equipmentId: 'PropChassisMod' }],
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-FUEL',
        message: FWS_FUEL_REQUIRED_ERROR,
      },
    ]);

    // Airship + Fusion at 0 fuel is valid; Airship + ICE fails.
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        fuelPoints: 0,
        engineType: AerospaceEngineType.FUSION,
        motionType: 'Airship',
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        fuelPoints: 0,
        engineType: AerospaceEngineType.ICE,
        motionType: 'Airship',
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-FUEL',
        message: FWS_FUEL_REQUIRED_ERROR,
      },
    ]);

    // Partial editor input: omitted fuel abstains; Fusion at 0 fuel without equipment/hasPropChassisMod abstains;
    // ICE at 0 fuel without equipment still fails because Prop/Airship never exempt ICE.
    expect(
      validateFixedWingSupportEditorFuel({
        engineType: AerospaceEngineType.ICE,
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        engineType: AerospaceEngineType.FUSION,
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportEditorFuel({
        fuelTons: 0,
        engineType: AerospaceEngineType.ICE,
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-FUEL',
        message: FWS_FUEL_REQUIRED_ERROR,
      },
    ]);

    // Malformed / negative editor fuel reports distinct invalid-fuel error, never zero-fuel error.
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const errs = validateFixedWingSupportEditorFuel({
        fuelTons: bad,
        engineType: AerospaceEngineType.ICE,
        equipment: [],
      });
      expect(errs).toHaveLength(1);
      expect(errs[0].ruleId).toBe('VAL-AERO-FUEL');
      expect(errs[0].message).not.toBe(FWS_FUEL_REQUIRED_ERROR);
    }

    // Pure string-returning validateFixedWingSupportFuel abstains on negative/NaN fuelPoints.
    expect(
      validateFixedWingSupportFuel({
        fuelPoints: -1,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: false,
      }),
    ).toEqual([]);
    expect(
      validateFixedWingSupportFuel({
        fuelPoints: Number.NaN,
        engineCode: blkEngineCode('ICE'),
        hasPropChassisMod: false,
      }),
    ).toEqual([]);
  });

  it('reaches live FWS editor state projected through projectAerospaceEditorMassDocument', () => {
    const baseState = {
      ...createDefaultAerospaceState({
        name: 'Fuel Probe FWS',
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
        tonnage: 50,
      }),
      isFixedWingSupport: true,
      motionType: AerospaceMotionType.AERODYNE,
      engineType: EngineType.STANDARD,
      aerospaceEngineType: AerospaceEngineType.FUSION,
      structuralTechRating: 3,
      engineTechRating: 3,
      armorTechRating: 3,
      barRating: 6,
      usesBarArmor: true,
      fuelTons: 0,
      fuelPoints: 0,
      equipment: [],
    };

    const nonPropProjected = projectAerospaceEditorMassDocument(baseState);
    expect(nonPropProjected.document).toBeDefined();
    expect(validateFixedWingSupport(nonPropProjected.document!)).toContain(
      FWS_FUEL_REQUIRED_ERROR,
    );

    const propProjected = projectAerospaceEditorMassDocument({
      ...baseState,
      equipment: [
        {
          id: 'prop-1',
          equipmentId: 'PropChassisMod',
          name: 'PropChassisMod',
          location: AerospaceLocation.FUSELAGE,
        },
      ],
    });
    expect(propProjected.document).toBeDefined();
    expect(validateFixedWingSupport(propProjected.document!)).not.toContain(
      FWS_FUEL_REQUIRED_ERROR,
    );
  });
});

describe('Canonical 33-unit mm-data FixedWingSupport parity', () => {
  it('emits 0 fuel diagnostics across all 33 canonical mm-data FWS BLKs and preserves pinned validity', () => {
    const allCanonical = [...fwsFixtures.rows, ...fwsFixtures.legacyRows];
    expect(allCanonical).toHaveLength(33);

    for (const row of allCanonical) {
      const parsedBlk = parser.parse(row.content);
      if (!parsedBlk.success) throw new Error(row.path);
      const doc = parsedBlk.data.document;

      expect({
        path: row.path,
        fuelErrors: validateFixedWingSupportSourceFuel(doc),
      }).toEqual({ path: row.path, fuelErrors: [] });

      const { validation } = importAndValidate(doc);
      expect({ path: row.path, isValid: validation.isValid }).toEqual({
        path: row.path,
        isValid: row.valid,
      });
      expect(validation.errors).not.toContain(FWS_FUEL_REQUIRED_ERROR);
    }
  });
});
