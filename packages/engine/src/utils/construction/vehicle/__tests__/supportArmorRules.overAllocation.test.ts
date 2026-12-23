/**
 * Focused Support Vehicle non-BAR uniform `correctArmorOverAllocation` tests.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:630-639,1055` (`armorWeightPerPoint`, unconditional `correctArmorOverAllocation`)
 *   - `TestEntity.java:355-357,1106-1135,1148-1168` (`round(..., Ceil.KILO)`, `correctArmorOverAllocation`, `getRawArmorPoints`, `getArmorPoints`)
 *   - `Entity.java:13145-13164` (`getArmorWeight`), `RoundWeight.java:56-68,92-96,119-121`
 *   - `BLKSupportTankFile.java:172`, `BLKSupportVTOLFile.java:168`, `BLKLargeSupportTankFile.java:174` (`setArmorTonnage(getArmorWeight())`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `SVArmorTab.java:229-236,298` (`TestSupportVehicle.armorWeightPerPoint`, `TestEntity.getArmorPoints`)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */
import fs from 'node:fs';
import path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import supportLocationFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import supportValidityFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
import {
  validateVehicleSourceRules,
  type VehicleSourceRuleInput,
} from '../sourceRules';
import {
  validateSupportVehicleArmorRules,
  type SupportArmorRuleInput,
} from '../supportArmorRules';
import { computeSupportVehicleWeight } from '../supportWeight';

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

function armoredNonBarInput(
  overrides: Partial<SupportArmorRuleInput> = {},
): SupportArmorRuleInput {
  return {
    armorType: 0,
    techBase: TechBase.INNER_SPHERE,
    equipment: [{ equipmentId: 'Armored Chassis' }],
    totalArmorPoints: 0,
    maxArmorPoints: 200,
    tonnage: 40,
    ...overrides,
  };
}

function armoredNonBarSourceInput(
  overrides: Partial<
    Extract<
      VehicleSourceRuleInput,
      { readonly unitType: UnitType.SUPPORT_VEHICLE }
    >
  > = {},
): Extract<
  VehicleSourceRuleInput,
  { readonly unitType: UnitType.SUPPORT_VEHICLE }
> {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    sizeClass: SupportVehicleSizeClass.MEDIUM,
    tonnage: 40,
    motionType: GroundMotionType.WHEELED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: 1,
    engineRating: 160,
    armorType: 0,
    equipment: [{ equipmentId: 'Armored Chassis', location: 'Body' }],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 3145 },
    totalArmorPoints: 0,
    maxArmorPoints: 200,
    armorByLocation: { Front: 0, Left: 0, Right: 0, Rear: 0 },
    ...overrides,
  };
}

const BRUNEL_LRM_BLK = `<UnitType>
LargeSupportTank
</UnitType>
<Name>
Brunel Dump Truck
</Name>
<Model>
(LRM)
</Model>
<year>
2801
</year>
<type>
IS Level 3
</type>
<motion_type>
Wheeled
</motion_type>
<cruiseMP>
3
</cruiseMP>
<engine_type>
1
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_rating>
2
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
21
21
21
28
28
33
</armor>
<Body Equipment>
Basic Fire Control
ISOffRoadChassis
IS Ammo MG - Full
IS Ammo LRM-20
IS Ammo LRM-20
IS Ammo LRM-20
IS Ammo LRM-20
IS Ammo LRM-20
</Body Equipment>
<Front Equipment>
Machine Gun
Machine Gun
</Front Equipment>
<Rear Equipment>
LRM 20
LRM 20
LRM 20
LRM 20
</Rear Equipment>
<structural_tech_rating>
3
</structural_tech_rating>
<engine_tech_rating>
3
</engine_tech_rating>
<tonnage>
150.0
</tonnage>
<fuel>
4.0
</fuel>`;

describe('Pinned canonical non-BAR Support Vehicles (native BLK + live editor)', () => {
  it('flags Air Car (32 pts Standard -> 2.0 t / 0.063 = 31 pts) matching pinned Java oracle', () => {
    const airCarBlk =
      supportLocationFixtures.rows.find((r) => r.path.endsWith('/Air Car.blk'))
        ?.content ?? '';
    expect(airCarBlk).not.toBe('');

    const nativeUnit = parseSupportBlk(airCarBlk);
    const expectedSource = [
      'Support vehicles with ICE engine must allocate some weight for fuel.',
      'Armor allocated (32) exceeds the 31 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ];
    expect(validateVehicleSourceRules(nativeUnit).errors).toEqual(
      expectedSource,
    );
    expect(supportHandler.validate(nativeUnit).errors).toEqual([
      'Total weight (42.00t) exceeds tonnage (40t)',
      ...expectedSource,
    ]);

    const editorState = mapToVehicleState(
      loadCanonicalVehicleJson('Air Car.json'),
    );
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors,
    ).toEqual(expectedSource);
  });

  it('flags Brunel Dump Truck (LRM) (152 pts Standard -> 9.5 t / 0.063 = 150 pts) matching pinned Java oracle', () => {
    const nativeUnit = parseSupportBlk(BRUNEL_LRM_BLK);
    const expectedSource = [
      'Not enough item slots available! Using 4 slot(s) too many.',
      'Armor allocated (152) exceeds the 150 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ];
    expect(validateVehicleSourceRules(nativeUnit).errors).toEqual(
      expectedSource,
    );
    expect(supportHandler.validate(nativeUnit).errors).toEqual(expectedSource);

    const editorState = mapToVehicleState(
      loadCanonicalVehicleJson('Brunel Dump Truck (LRM).json'),
    );
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors,
    ).toEqual(expectedSource);
  });

  it.each([
    'Buffalo BFFL Drone Bomb.json',
    'Estevez MBT.json',
    'Estevez MBT (Anti-Aircraft).json',
    'HMRV (Hazardous Materials Recovery Vehicle) Salvage Bed.json',
    'J-37 Ordnance Transport.json',
  ])(
    'does not emit over-allocation on canonical non-BAR %s (points fit floor(armorTons / 0.063))',
    (jsonFile) => {
      const editorState = mapToVehicleState(loadCanonicalVehicleJson(jsonFile));
      const errors = validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors;
      expect(
        errors.filter((e) => e.includes('points its armor tonnage provides')),
      ).toEqual([]);
    },
  );
});

describe('Non-BAR uniform over-allocation boundaries (TestSupportVehicle.java:630-639,1055)', () => {
  it.each([
    // Standard (0, 16 pts/t -> round(1/16, KILO) = 0.063)
    [
      'Standard >=5t: 0 pts fits',
      { armorType: 0, tonnage: 40, totalArmorPoints: 0 },
      undefined,
    ],
    [
      'Standard >=5t: 7 pts (0.5 t -> 7) fits',
      { armorType: 0, tonnage: 40, totalArmorPoints: 7 },
      undefined,
    ],
    [
      'Standard >=5t: 8 pts (0.5 t -> 7) over-allocates',
      { armorType: 0, tonnage: 40, totalArmorPoints: 8 },
      7,
    ],
    [
      'Standard >=5t: 9 pts (1.0 t -> 15) fits',
      { armorType: 0, tonnage: 40, totalArmorPoints: 9 },
      undefined,
    ],
    [
      'Standard >=5t: 15 pts (1.0 t -> 15) fits',
      { armorType: 0, tonnage: 40, totalArmorPoints: 15 },
      undefined,
    ],
    [
      'Standard >=5t: 16 pts (1.0 t -> 15) over-allocates',
      { armorType: 0, tonnage: 40, totalArmorPoints: 16 },
      15,
    ],
    // Small-support (< 5 t) vs >= 5 t threshold (4.999 t uses kg; 5.0 t uses half-ton)
    [
      'Standard 4.999 t (small kg): 1 pt (0.063 t -> 1) fits',
      { armorType: 0, tonnage: 4.999, totalArmorPoints: 1 },
      undefined,
    ],
    [
      'Standard 4.999 t (small kg): 2 pts (0.125 t -> 1) over-allocates',
      { armorType: 0, tonnage: 4.999, totalArmorPoints: 2 },
      1,
    ],
    [
      'Standard 5.0 t (half-ton): 2 pts (0.5 t -> 7) fits',
      { armorType: 0, tonnage: 5.0, totalArmorPoints: 2 },
      undefined,
    ],
    // Commercial (10, 24 pts/t -> round(1/24, KILO) = 0.042)
    [
      'Commercial >=5t: 11 pts (0.5 t -> 11) fits',
      { armorType: 10, tonnage: 40, totalArmorPoints: 11 },
      undefined,
    ],
    [
      'Commercial >=5t: 12 pts (0.5 t -> 11) over-allocates',
      { armorType: 10, tonnage: 40, totalArmorPoints: 12 },
      11,
    ],
    [
      'Commercial >=5t: 24 pts (1.0 t -> 23) over-allocates',
      { armorType: 10, tonnage: 40, totalArmorPoints: 24 },
      23,
    ],
    [
      'Commercial >=5t: 25 pts (1.5 t -> 35) fits',
      { armorType: 10, tonnage: 40, totalArmorPoints: 25 },
      undefined,
    ],
    [
      'Commercial 4.999 t: 2 pts (0.084 t -> 2) fits',
      { armorType: 10, tonnage: 4.999, totalArmorPoints: 2 },
      undefined,
    ],
    [
      'Commercial 4.999 t: 3 pts (0.125 t -> 2) over-allocates',
      { armorType: 10, tonnage: 4.999, totalArmorPoints: 3 },
      2,
    ],
    // Light Ferro (5, 16.96 pts/t -> round(1/16.96, KILO) = 0.059)
    [
      'Light FF 4.999 t: 26 pts (1.534 t -> 26) fits',
      { armorType: 5, tonnage: 4.999, totalArmorPoints: 26 },
      undefined,
    ],
    [
      'Light FF 4.999 t: 27 pts (1.592 t -> 26) over-allocates',
      { armorType: 5, tonnage: 4.999, totalArmorPoints: 27 },
      26,
    ],
    // Heavy Ferro (6, 19.84 pts/t -> round(1/19.84, KILO) = 0.050 <= 1/19.84)
    [
      'Heavy FF 1.5 t: 6 pts (0.303 t -> 6) fits',
      { armorType: 6, tonnage: 1.5, totalArmorPoints: 6 },
      undefined,
    ],
    // Hardened (4, 8 pts/t -> 0.125 exact)
    [
      'Hardened 4.999 t: 3 pts (0.375 t -> 3) fits',
      { armorType: 4, tonnage: 4.999, totalArmorPoints: 3 },
      undefined,
    ],
    [
      'Hardened 40 t: 4 pts (0.5 t -> 4) fits',
      { armorType: 4, tonnage: 40, totalArmorPoints: 4 },
      undefined,
    ],
    // Heat-Dissipating (24, 10 pts/t -> 0.100; IEEE-754 double 0.3 / 0.1 === 2.9999999999999996 -> floor 2)
    [
      'Heat-Dissipating 4.999 t: 2 pts (0.2 t -> 2) fits',
      { armorType: 24, tonnage: 4.999, totalArmorPoints: 2 },
      undefined,
    ],
    [
      'Heat-Dissipating 4.999 t: 3 pts (0.3 t / 0.1 = 2.999... -> 2) over-allocates',
      { armorType: 24, tonnage: 4.999, totalArmorPoints: 3 },
      2,
    ],
    [
      'Heat-Dissipating 10 t: 5 pts (0.5 t -> 5) fits',
      { armorType: 24, tonnage: 10, totalArmorPoints: 5 },
      undefined,
    ],
    // Heavy Ferro-Aluminum fighter code (20, 19.84 pts/t -> 0.050)
    [
      'Heavy FA (20) 1.5 t: 6 pts (0.303 t -> 6) fits',
      { armorType: 20, tonnage: 1.5, totalArmorPoints: 6 },
      undefined,
    ],
  ] as const)('%s', (_label, overrides, expectedAvailable) => {
    const errors = validateSupportVehicleArmorRules(
      armoredNonBarInput(overrides),
    );
    if (expectedAvailable === undefined) {
      expect(errors).toEqual([]);
    } else {
      expect(errors).toEqual([
        `Armor allocated (${overrides.totalArmorPoints}) exceeds the ${expectedAvailable} points its armor tonnage provides`,
      ]);
    }
  });

  it('honors IS vs Clan side, authored armorTechLevel, Mixed chassis, and lossless sourceTechnology on FF (1) and FA (19)', () => {
    // IS FF (17.92 -> 0.056) at 4.999 t: 5 pts fits (0.280 t -> 5), 6 pts fails (0.335 t -> 5)
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          tonnage: 4.999,
          totalArmorPoints: 5,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([
      'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
    ]);

    // IS FF >= 5 t boundary: 133 pts (7.5 t -> 133) fits; 134 pts (7.5 t -> 133) fails
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          tonnage: 100,
          totalArmorPoints: 133,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          tonnage: 100,
          totalArmorPoints: 134,
        }),
      ),
    ).toEqual([
      'Armor allocated (134) exceeds the 133 points its armor tonnage provides',
    ]);

    // Clan FF (19.2 -> 0.052) fits at 4.999 t / 6 pts and 100 t / 134 pts
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.CLAN,
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.CLAN,
          tonnage: 100,
          totalArmorPoints: 134,
        }),
      ),
    ).toEqual([]);

    // Authored armorTechLevel overrides chassis techBase in both directions
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          armorTechLevel: 2, // Clan armor on IS chassis
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.CLAN,
          armorTechLevel: 1, // IS armor on Clan chassis
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([
      'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
    ]);

    // Mixed (Clan Chassis) text and lossless sourceTechnology resolve Clan chassis
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: 'Mixed (Clan Chassis)',
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 1,
          techBase: TechBase.INNER_SPHERE,
          sourceTechnology: {
            chassisTechBase: TechBase.CLAN,
            isMixedTech: true,
          },
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([]);

    // Fighter Ferro-Aluminum (19) respects authored armorTechLevel
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 19,
          techBase: TechBase.CLAN,
          armorTechLevel: 1, // IS FA -> 17.92 -> 0.056
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([
      'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
    ]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({
          armorType: 19,
          techBase: TechBase.INNER_SPHERE,
          armorTechLevel: 2, // Clan FA -> 19.2 -> 0.052
          tonnage: 4.999,
          totalArmorPoints: 6,
        }),
      ),
    ).toEqual([]);
  });
});

describe('Genuine distinctions preserved (patchwork, editor BAR mode, caps, invalid codes, native validity, 0.01 t local charge)', () => {
  it('skips correctArmorOverAllocation for patchwork armor (TestEntity.java:1107)', () => {
    const errors = validateSupportVehicleArmorRules(
      armoredNonBarInput({
        armorType: 7,
        tonnage: 40,
        totalArmorPoints: 32,
        patchworkArmors: [
          { location: 'Front', armorCode: 0, armorTechLevel: 1 },
          { location: 'Right', armorCode: 0, armorTechLevel: 1 },
          { location: 'Left', armorCode: 0, armorTechLevel: 1 },
          { location: 'Rear', armorCode: 0, armorTechLevel: 1 },
        ],
      }),
    );
    expect(errors).toEqual([]);
  });

  it('does not misclassify editor BAR mode with invalid/null barRating (placeholder armorType=0) as non-BAR Standard armor', () => {
    for (const barRating of [null, -1, 0, 1, 11]) {
      const state = {
        ...createDefaultVehicleState({
          name: 'Invalid BAR Editor 32pt Probe',
          tonnage: 40,
          techBase: TechBase.INNER_SPHERE,
          motionType: GroundMotionType.WHEELED,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
        usesBarArmor: true,
        barRating,
        armorTechRating: 3,
        armorType: ArmorTypeEnum.STANDARD,
        armorAllocation: {
          Front: 8,
          Left: 8,
          Right: 8,
          Rear: 8,
          Turret: 0,
          'Turret 2': 0,
        },
      };
      expect(
        validateVehicleSourceRules(projectEditorVehicleSourceRuleInput(state))
          .errors,
      ).toEqual(['Armor must have a BAR between 2 and 10.']);
    }
  });

  it('suppresses duplicate over-allocation when totalArmorPoints exceeds maxArmorPoints', () => {
    const result = validateVehicleSourceRules(
      armoredNonBarSourceInput({
        armorType: 0,
        tonnage: 40,
        totalArmorPoints: 96,
        maxArmorPoints: 88,
      }),
    );
    expect(result.errors).toEqual(['Total armor (96) exceeds maximum (88)']);
  });

  it('abstains cleanly on unsupported armor codes, invalid armor points, and non-positive tonnage', () => {
    for (const armorType of [-1, 11, 99, Number.NaN]) {
      expect(
        validateSupportVehicleArmorRules(
          armoredNonBarInput({ armorType, totalArmorPoints: 32 }),
        ),
      ).toEqual([]);
    }
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({ armorType: 0, totalArmorPoints: -5 }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({ armorType: 0, totalArmorPoints: Number.NaN }),
      ),
    ).toEqual([]);
    expect(
      validateSupportVehicleArmorRules(
        armoredNonBarInput({ armorType: 0, tonnage: 0, totalArmorPoints: 32 }),
      ),
    ).toEqual([]);
  });

  it('preserves native validity on real pinned Java-valid BAR support vehicles and local 0.01 t completed charge', () => {
    const validRows = supportValidityFixtures.rows.filter((r) => r.javaValid);
    expect(validRows.length).toBeGreaterThanOrEqual(4);
    for (const row of validRows) {
      const unit = parseSupportBlk(row.content);
      expect(supportHandler.validate(unit).errors).toEqual([]);
    }

    // Completed local 0.01 t charge on >= 5 t support vehicles remains distinct from native half-ton total
    const commercial = computeSupportVehicleWeight({
      tonnage: 40,
      motionType: GroundMotionType.WHEELED,
      movement: { cruiseMP: 4 },
      structuralTechRating: 3,
      engineType: 1,
      engineRating: 160,
      engineTechRating: 3,
      armorType: 10, // Commercial (24 pts/t)
      totalArmorPoints: 12, // 0.5 t armor -> over-allocated (12 > 11), weight unchanged
      barRating: 5,
      armorTechRating: 3,
      fuelTonnage: 0.004,
      transporters: [],
      equipment: [],
      techBase: TechBase.INNER_SPHERE,
      metadata: { year: 3145 },
    });
    expect(commercial.armor).toBe(0.5);
    expect(commercial.charged).toBe(
      Math.round((commercial.exact - 0.004) * 100) / 100,
    );
    expect(commercial.total).toBeGreaterThanOrEqual(commercial.charged);
  });
});
