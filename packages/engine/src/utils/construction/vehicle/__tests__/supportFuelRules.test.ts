/**
 * Focused Support Vehicle ground/VTOL fuel requirement tests
 * (`TestSupportVehicle.java:1020-1025`, `Tank.java:3068-3088`) through the
 * single shared rule owner (`validateVehicleSourceRules`) across native BLK
 * parsing (`SupportVehicleUnitHandler`), live editor projections
 * (`projectEditorVehicleSourceRuleInput`), and `validateStatusBarState`.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1020-1025` (Tank support vehicle fuel check)
 *   - `Tank.java:3068-3088` (`fuelTonnagePer100km`: STEAM, COMBUSTION_ENGINE, BATTERY, FUEL_CELL)
 *   - `Engine.java:109-190,238-253,396-404,452-475,563-584` (`SV_ENGINE_RATINGS`, `getWeightEngine`)
 *   - `RoundWeight.java:50-52,70-76` (`SV_ENGINE`: `NEAREST_KG` < 5 t, `NEAREST_HALF_TON` >= 5 t)
 *   - `SupportTank.java:59,329-399`, `SupportVTOL.java:56,123-152`, `LargeSupportTank.java:74,453-460`
 *   - `BLKSupportTankFile.java:96-98`, `BLKSupportVTOLFile.java:96-98`, `BLKLargeSupportTankFile.java:96-98`
 *   - `BuildingBlock.java:342-372` (`getDataAsDouble`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `SVStructureTab.java:915-922` (`refreshFuel` delegates to `Tank.fuelTonnagePer100km()`)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import supportLocationFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import supportValidityFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';
import { createMockBlkDocument } from '@/services/units/handlers/__tests__/SupportVehicleUnitHandler.test-helpers';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import vehicleSources from '@/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  EngineType,
  VehicleOnlyEngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import {
  projectEditorVehicleSourceRuleInput,
  type EditorVehicleSourceFacts,
} from '../editorSourceRules';
import {
  validateVehicleSourceRules,
  VehicleSourceField,
  type VehicleSourceRuleInput,
} from '../sourceRules';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

const blkParser = new BlkParserService();
const supportHandler = new SupportVehicleUnitHandler();

function parseSupportBlk(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const res = supportHandler.parse(parsed.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

function loadCanonicalVehicleJson(file: string) {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', file),
      'utf8',
    ),
  );
}

type SupportSourceInput = Extract<
  VehicleSourceRuleInput,
  { readonly unitType: UnitType.SUPPORT_VEHICLE }
> & {
  readonly engineTechRating?: number;
  readonly fuelTonnage?: number;
};

function supportSourceInput(
  overrides: Partial<SupportSourceInput> = {},
): SupportSourceInput {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    sizeClass: SupportVehicleSizeClass.MEDIUM,
    barRating: 7,
    armorTechRating: 3,
    engineTechRating: 3,
    tonnage: 40,
    motionType: GroundMotionType.WHEELED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: blkEngineCode('ICE'),
    engineRating: 160,
    armorType: 48,
    equipment: [],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 3050 },
    totalArmorPoints: 20,
    maxArmorPoints: 88,
    armorByLocation: { Front: 8, Left: 4, Right: 4, Rear: 4 },
    ...overrides,
  };
}

function supportEditorFacts(
  overrides: Partial<
    EditorVehicleSourceFacts & {
      readonly engineTechRating?: number;
      readonly fuelTonnage?: number;
    }
  > = {},
): EditorVehicleSourceFacts & {
  readonly engineTechRating?: number;
  readonly fuelTonnage?: number;
} {
  return {
    ...createDefaultVehicleState({
      name: 'Fuel Probe SV',
      tonnage: 40,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.WHEELED,
      unitType: UnitType.SUPPORT_VEHICLE,
    }),
    year: 3050,
    engineType: EngineType.ICE,
    engineTechRating: 3,
    usesBarArmor: true,
    barRating: 7,
    armorTechRating: 3,
    armorAllocation: {
      Front: 8,
      Left: 4,
      Right: 4,
      Rear: 4,
      Turret: 0,
      'Turret 2': 0,
      Body: 0,
    },
    ...overrides,
  };
}

function makeNativeSupportBlk(opts: {
  unitType?: 'SupportTank' | 'LargeSupportTank' | 'SupportVTOL';
  motionType?: string;
  tonnage?: number;
  cruiseMP?: number;
  engineType: number;
  engineTechRating?: number;
  fuelTag?: string | null;
}): string {
  const unitType = opts.unitType ?? 'SupportTank';
  const motionType = opts.motionType ?? 'Wheeled';
  const tonnage = opts.tonnage ?? 40;
  const cruiseMP = opts.cruiseMP ?? 4;
  const etr = opts.engineTechRating ?? 3;
  const armorLines =
    unitType === 'LargeSupportTank'
      ? '4\n4\n4\n4\n4\n4'
      : unitType === 'SupportVTOL'
        ? '4\n4\n4\n4\n2'
        : '4\n4\n4\n4';
  const fuelBlock =
    opts.fuelTag === null ? '' : `\n<fuel>\n${opts.fuelTag ?? '0.0'}\n</fuel>`;
  return `<BlockVersion>
1
</BlockVersion>
<Version>
MAM0
</Version>
<UnitType>
${unitType}
</UnitType>
<Name>
Fuel Probe
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
${motionType}
</motion_type>
<cruiseMP>
${cruiseMP}
</cruiseMP>
<engine_type>
${opts.engineType}
</engine_type>
<armor_type>
48
</armor_type>
<barrating>
7
</barrating>
<armor_tech_rating>
3
</armor_tech_rating>
<structural_tech_rating>
3
</structural_tech_rating>
<engine_tech_rating>
${etr}
</engine_tech_rating>
<armor>
${armorLines}
</armor>
<tonnage>
${tonnage}
</tonnage>${fuelBlock}`;
}

describe('Pinned Air Car fuel requirement parity (native BLK + live editor + status bar)', () => {
  const airCarBlk =
    supportLocationFixtures.rows.find((r) => r.path.endsWith('/Air Car.blk'))
      ?.content ?? '';

  it('emits the proven ICE fuel diagnostic on Air Car across native BLK, editor projection, and status bar', () => {
    expect(airCarBlk).not.toBe('');
    const expectedFuel =
      'Support vehicles with ICE engine must allocate some weight for fuel.';

    const nativeUnit = parseSupportBlk(airCarBlk);
    expect(nativeUnit.fuelTonnage).toBe(0);
    expect(validateVehicleSourceRules(nativeUnit).errors).toContain(
      expectedFuel,
    );
    expect(supportHandler.validate(nativeUnit).errors).toContain(expectedFuel);

    const editorState = mapToVehicleState(
      loadCanonicalVehicleJson('Air Car.json'),
    );
    expect(editorState.fuelTonnage).toBe(0);
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors,
    ).toContain(expectedFuel);

    const status = validateStatusBarState(
      editorState,
      calculateWeightBreakdown(editorState, true),
    );
    expect(status.isComplete).toBe(true);
    expect(status.isValid).toBe(false);
    expect(status.errors).toContainEqual({
      ruleId: 'VAL-VEHICLE-SOURCE',
      sourceField: VehicleSourceField.FUEL,
      message: expectedFuel,
    });
  });

  it('clears the fuel diagnostic when Air Car allocates positive fuel in both native and live editor paths', () => {
    const withFuelBlk = airCarBlk.replace(
      /<fuel>\s*0\.0\s*<\/fuel>/i,
      '<fuel>\n1.0\n</fuel>',
    );
    const nativeUnit = parseSupportBlk(withFuelBlk);
    expect(
      validateVehicleSourceRules(nativeUnit).errors.filter((e) =>
        e.includes('weight for fuel'),
      ),
    ).toEqual([]);

    const editorState = {
      ...mapToVehicleState(loadCanonicalVehicleJson('Air Car.json')),
      fuelTonnage: 1.0,
    };
    expect(
      validateStatusBarState(
        editorState,
        calculateWeightBreakdown(editorState, true),
      ).errors.filter((e) => e.message.includes('weight for fuel')),
    ).toEqual([]);
  });
});

describe('Fuel-requiring engines vs non-fuel engines (Tank.java:3068-3088)', () => {
  const FUEL_ENGINES: ReadonlyArray<
    readonly [string, VehicleEngineType, string]
  > = [
    ['ICE', EngineType.ICE, 'ICE'],
    ['FUEL_CELL', EngineType.FUEL_CELL, 'Fuel Cell'],
    ['STEAM', VehicleOnlyEngineType.STEAM, 'Steam'],
    ['BATTERY', VehicleOnlyEngineType.BATTERY, 'Battery'],
  ];

  it.each(FUEL_ENGINES)(
    'requires fuel for %s at authoritative 0 across SupportTank, LargeSupportTank, SupportVTOL, and live editor',
    (blkName, editorEngine, label) => {
      const expected = `Support vehicles with ${label} engine must allocate some weight for fuel.`;
      const code = blkEngineCode(blkName);

      // Direct shared rule owner
      expect(
        validateVehicleSourceRules(
          supportSourceInput({ engineType: code, fuelTonnage: 0 }),
        ).errors,
      ).toEqual([expected]);
      expect(
        validateVehicleSourceRules(
          supportSourceInput({ engineType: code, fuelTonnage: 0.001 }),
        ).errors,
      ).toEqual([]);

      // Native SupportTank, LargeSupportTank, SupportVTOL
      const cases: ReadonlyArray<Parameters<typeof makeNativeSupportBlk>[0]> = [
        {
          unitType: 'SupportTank',
          motionType: 'Wheeled',
          tonnage: 40,
          engineType: code,
          fuelTag: '0.0',
        },
        {
          unitType: 'LargeSupportTank',
          motionType: 'Tracked',
          tonnage: 120,
          engineType: code,
          fuelTag: '0.0',
        },
        {
          unitType: 'SupportVTOL',
          motionType: 'VTOL',
          tonnage: 20,
          engineType: code,
          fuelTag: '0.0',
        },
      ];
      for (const spec of cases) {
        const zeroUnit = parseSupportBlk(makeNativeSupportBlk(spec));
        expect(supportHandler.validate(zeroUnit).errors).toContain(expected);

        const fueledUnit = parseSupportBlk(
          makeNativeSupportBlk({ ...spec, fuelTag: '0.5' }),
        );
        expect(
          supportHandler
            .validate(fueledUnit)
            .errors.filter((e) => e.includes('weight for fuel')),
        ).toEqual([]);
      }

      // Live editor projection + status bar
      const zeroEditor = supportEditorFacts({
        engineType: editorEngine,
        fuelTonnage: 0,
      });
      expect(
        validateVehicleSourceRules(
          projectEditorVehicleSourceRuleInput(zeroEditor),
        ).errors,
      ).toEqual([expected]);

      const fueledEditor = supportEditorFacts({
        engineType: editorEngine,
        fuelTonnage: 0.5,
      });
      expect(
        validateVehicleSourceRules(
          projectEditorVehicleSourceRuleInput(fueledEditor),
        ).errors,
      ).toEqual([]);
    },
  );

  it.each([
    ['FUSION', EngineType.STANDARD],
    ['FISSION', EngineType.FISSION],
    ['NONE', VehicleOnlyEngineType.NONE],
  ] as const)(
    'does not require fuel for %s at authoritative 0 in native or live editor',
    (blkName, editorEngine) => {
      const code = blkEngineCode(blkName);
      expect(
        validateVehicleSourceRules(
          supportSourceInput({
            engineType: code,
            fuelTonnage: 0,
            movement: { cruiseMP: blkName === 'NONE' ? 0 : 4, jumpMP: 0 },
          }),
        ).errors,
      ).toEqual([]);

      const zeroEditor = supportEditorFacts({
        engineType: editorEngine,
        cruiseMP: blkName === 'NONE' ? 0 : 4,
        fuelTonnage: 0,
      });
      expect(
        validateVehicleSourceRules(
          projectEditorVehicleSourceRuleInput(zeroEditor),
        ).errors,
      ).toEqual([]);
    },
  );

  it.each(['MAGLEV', 'SOLAR', 'EXTERNAL', 'XL', 'XXL', 'LIGHT', 'COMPACT'])(
    'does not emit fuel error for %s at authoritative 0',
    (blkName) => {
      const code = blkEngineCode(blkName);
      expect(
        validateVehicleSourceRules(
          supportSourceInput({
            engineType: code,
            fuelTonnage: 0,
            motionType:
              blkName === 'MAGLEV'
                ? GroundMotionType.MAGLEV
                : blkName === 'EXTERNAL'
                  ? GroundMotionType.RAIL
                  : GroundMotionType.WHEELED,
          }),
        ).errors.filter((e) => e.includes('weight for fuel')),
      ).toEqual([]);
    },
  );

  it('never applies support fuel rules to combat Vehicles or combat VTOLs', () => {
    const combatTank = projectEditorVehicleSourceRuleInput({
      ...createDefaultVehicleState({
        name: 'Combat ICE Tank',
        tonnage: 40,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      engineType: EngineType.ICE,
      fuelTonnage: 0,
    });
    expect(
      validateVehicleSourceRules(combatTank).errors.filter((e) =>
        e.includes('weight for fuel'),
      ),
    ).toEqual([]);

    const combatVtol = projectEditorVehicleSourceRuleInput({
      ...createDefaultVehicleState({
        name: 'Combat ICE VTOL',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.VTOL,
        unitType: UnitType.VTOL,
      }),
      engineType: EngineType.ICE,
      fuelTonnage: 0,
    });
    expect(
      validateVehicleSourceRules(combatVtol).errors.filter((e) =>
        e.includes('weight for fuel'),
      ),
    ).toEqual([]);
  });
});

describe('Proven zero-engine-weight exceptions (Tank.java:3068-3088, Engine.java:121-175,452-475, RoundWeight.java:70-76)', () => {
  it.each([
    ['ICE at Tech A (non-Hover)', 'ICE', 0, GroundMotionType.WHEELED],
    [
      'FUEL_CELL at Tech A (non-Hover)',
      'FUEL_CELL',
      0,
      GroundMotionType.WHEELED,
    ],
    [
      'FUEL_CELL at Tech B (non-Hover)',
      'FUEL_CELL',
      1,
      GroundMotionType.TRACKED,
    ],
    ['BATTERY at Tech A (non-Hover)', 'BATTERY', 0, GroundMotionType.WHEELED],
    ['BATTERY at Tech B (non-Hover)', 'BATTERY', 1, GroundMotionType.VTOL],
  ] as const)(
    'exempts %s when SV_ENGINE_RATINGS multiplier is 0 (engine weight = 0)',
    (_label, blkName, engineTechRating, motionType) => {
      expect(
        validateVehicleSourceRules(
          supportSourceInput({
            engineType: blkEngineCode(blkName),
            engineTechRating,
            motionType,
            fuelTonnage: 0,
          }),
        ).errors,
      ).toEqual([]);
    },
  );

  it('still requires fuel for Hover ICE at Tech A because Hover enforces 20% minimum engine weight', () => {
    expect(
      validateVehicleSourceRules(
        supportSourceInput({
          engineType: blkEngineCode('ICE'),
          engineTechRating: 0,
          motionType: GroundMotionType.HOVER,
          tonnage: 40,
          fuelTonnage: 0,
        }),
      ).errors,
    ).toEqual([
      'Support vehicles with ICE engine must allocate some weight for fuel.',
    ]);
  });

  it('exempts >= 5 t medium SV whose SV_ENGINE nearest-half-ton weight rounds to 0, but still flags < 5 t kg-standard SV', () => {
    // 5 t Wheeled Medium SV, Fuel Cell Tech F (0.7), cruiseMP 0 -> 0.0075 * 4 * 0.7 * 5 = 0.105 t -> NEAREST_HALF_TON = 0.0 t.
    expect(
      validateVehicleSourceRules(
        supportSourceInput({
          tonnage: 5,
          motionType: GroundMotionType.WHEELED,
          movement: { cruiseMP: 0, jumpMP: 0 },
          engineType: blkEngineCode('FUEL_CELL'),
          engineTechRating: 5,
          fuelTonnage: 0,
        }),
      ).errors,
    ).toEqual([]);

    // 4.999 t Wheeled Small SV, Fuel Cell Tech F (0.7), cruiseMP 0 -> 0.0025 * 4 * 0.7 * 4.999 = 0.035 t (35 kg) > 0.
    expect(
      validateVehicleSourceRules(
        supportSourceInput({
          tonnage: 4.999,
          sizeClass: SupportVehicleSizeClass.SMALL,
          motionType: GroundMotionType.WHEELED,
          movement: { cruiseMP: 0, jumpMP: 0 },
          engineType: blkEngineCode('FUEL_CELL'),
          engineTechRating: 5,
          totalArmorPoints: 4,
          maxArmorPoints: 10,
          fuelTonnage: 0,
        }),
      ).errors,
    ).toEqual([
      'Support vehicles with Fuel Cell engine must allocate some weight for fuel.',
    ]);
  });

  it('still requires fuel for stationary (0 MP) ICE SV whose engine weight is positive (4 + 0^2 = 4)', () => {
    expect(
      validateVehicleSourceRules(
        supportSourceInput({
          tonnage: 40,
          motionType: GroundMotionType.WHEELED,
          movement: { cruiseMP: 0, jumpMP: 0 },
          engineType: blkEngineCode('ICE'),
          engineTechRating: 3,
          fuelTonnage: 0,
        }),
      ).errors,
    ).toEqual([
      'Support vehicles with ICE engine must allocate some weight for fuel.',
    ]);
  });
});

describe('Absent partial inputs vs authoritative zero vs malformed inputs', () => {
  it('abstains on absent partial inputs without fabricating zero fuel', () => {
    // Direct sparse validateVehicleSourceRules input (fuelTonnage omitted)
    expect(
      validateVehicleSourceRules(
        supportSourceInput({
          engineType: blkEngineCode('ICE'),
          fuelTonnage: undefined,
        }),
      ).errors,
    ).toEqual([]);

    // Partial editor facts (fuelTonnage omitted)
    const partialEditor = supportEditorFacts({
      engineType: EngineType.ICE,
      fuelTonnage: undefined,
    });
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(partialEditor),
      ).errors,
    ).toEqual([]);

    // Legacy synthetic partial mock IBlkDocument (no <UnitType> rawTag, fuel undefined)
    const partialMockDoc = createMockBlkDocument({
      engineType: blkEngineCode('ICE'),
      fuel: undefined,
      rawTags: { bar: '7' },
    });
    const parsed = supportHandler.parse(partialMockDoc);
    expect(parsed.success).toBe(true);
    expect(parsed.data!.unit.fuelTonnage).toBeUndefined();
    expect(supportHandler.validate(parsed.data!.unit).errors).toEqual([]);
  });

  it('treats native BLK omitting <fuel> as authoritative zero (SupportTank.java:59)', () => {
    const iceOmittedFuel = parseSupportBlk(
      makeNativeSupportBlk({
        engineType: blkEngineCode('ICE'),
        fuelTag: null,
      }),
    );
    expect(iceOmittedFuel.fuelTonnage).toBe(0);
    expect(supportHandler.validate(iceOmittedFuel).errors).toEqual([
      'Support vehicles with ICE engine must allocate some weight for fuel.',
    ]);

    const fusionOmittedFuel = parseSupportBlk(
      makeNativeSupportBlk({
        engineType: blkEngineCode('FUSION'),
        fuelTag: null,
      }),
    );
    expect(fusionOmittedFuel.fuelTonnage).toBe(0);
    expect(supportHandler.validate(fusionOmittedFuel).errors).toEqual([]);
  });

  it.each([
    -1,
    -0.001,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])(
    'does not conflate malformed fuelTonnage (%s) with authoritative zero in source rules or status bar',
    (badFuel) => {
      // Source rule abstains instead of falsely claiming zero-fuel requirement
      expect(
        validateVehicleSourceRules(
          supportSourceInput({
            engineType: blkEngineCode('ICE'),
            fuelTonnage: badFuel,
          }),
        ).errors,
      ).toEqual([]);

      // Live editor status bar fails closed (incomplete & invalid) without bogus fuel-required error
      const editorState = {
        ...createDefaultVehicleState({
          name: 'Malformed Fuel SV',
          tonnage: 40,
          techBase: TechBase.INNER_SPHERE,
          motionType: GroundMotionType.WHEELED,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
        year: 3050,
        engineType: EngineType.ICE,
        engineTechRating: 3,
        structuralTechRating: 3,
        usesBarArmor: true,
        barRating: 7,
        armorTechRating: 3,
        armorTonnage: 1,
        fuelTonnage: badFuel,
      };
      const status = validateStatusBarState(
        editorState,
        calculateWeightBreakdown(editorState, true),
      );
      expect(status.isComplete).toBe(false);
      expect(status.isValid).toBe(false);
      expect(status.errors).toEqual([]);
    },
  );

  it.each(['abc', '', '1.5x', '-1', 'NaN', 'Infinity'])(
    'fails closed on malformed native BLK <fuel>%s</fuel> without coercing to 0 or permissive prefix',
    (rawFuel) => {
      const unit = parseSupportBlk(
        makeNativeSupportBlk({
          engineType: blkEngineCode('ICE'),
          fuelTag: rawFuel,
        }),
      );
      const validation = supportHandler.validate(unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Construction weight unavailable: invalid fuel tonnage',
      );
      expect(
        validation.errors.filter((e) => e.includes('weight for fuel')),
      ).toEqual([]);
    },
  );
});

describe('Full canonical ground/VTOL Support Vehicle corpus check (227 JSONs + pinned valid BLKs)', () => {
  it('introduces zero false positives across pinned Java-valid native BLK controls', () => {
    const validControls = [
      ...supportValidityFixtures.rows.filter((r) => r.javaValid),
      ...vehicleSources.rows.filter((r) =>
        /Boreas|Small Steamer|Oppie O-65/.test(r.path),
      ),
    ];
    expect(validControls.length).toBeGreaterThanOrEqual(7);
    for (const row of validControls) {
      const unit = parseSupportBlk(row.content);
      expect(
        supportHandler
          .validate(unit)
          .errors.filter((e) => e.includes('weight for fuel')),
      ).toEqual([]);
    }
  });

  it('flags fuel on exactly Air Car.json across all 227 canonical ground/VTOL Support Vehicles', () => {
    const dir = path.join(process.cwd(), 'public/data/units/vehicles');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));

    let supportCount = 0;
    const fuelErrors: Array<[string, string[]]> = [];

    for (const file of files) {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (
        raw.unitType !== 'Support Vehicle' &&
        raw.unitType !== 'SupportVehicle' &&
        raw.unitType !== 'SUPPORT_VEHICLE'
      ) {
        continue;
      }
      supportCount += 1;
      const state = mapToVehicleState(raw);
      const errors = validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(state),
      ).errors.filter((e) => e.includes('weight for fuel'));
      if (errors.length > 0) {
        fuelErrors.push([file, errors]);
      }
    }

    expect(supportCount).toBe(227);
    expect(fuelErrors).toEqual([
      [
        'Air Car.json',
        [
          'Support vehicles with ICE engine must allocate some weight for fuel.',
        ],
      ],
    ]);
  });
});
