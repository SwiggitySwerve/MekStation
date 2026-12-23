import fs from 'node:fs';
import path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import supportLocationFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import supportValidityFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import vehicleSources from '@/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
/**
 * Focused Support Vehicle armor validation tests (`TestSupportVehicle.java:1057-1075,1291-1297`)
 * through the single shared owner (`validateVehicleSourceRules`) across both
 * native BLK parsing (`SupportVehicleUnitHandler`) and live editor projections
 * (`projectEditorVehicleSourceRuleInput`).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1055-1075` (over-allocation, BAR 2..10, tech-rating max)
 *   - `TestSupportVehicle.java:260,1284-1297` (Armored Chassis Mod for non-BAR armor)
 *   - `SupportTank.java:84-91`, `SupportVTOL.java:81-88` (`hasBARArmor`, `hasArmoredChassis`)
 *   - `ArmorType.java:96-102,347-349,1837-2084` (`forEntity`, `getSVWeightPerPoint`, `F_SUPPORT_VEE_BAR_ARMOR`)
 *   - `BLKFile.java:484-532` (`loadSVArmor` uniform + patchwork)
 *   - `MiscType.java:10324-10336` (`createArmoredChassis` names/aliases)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */
import { isSmallSupportVehicle } from '../engine';
import {
  validateVehicleSourceRules,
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

function sparseSupportInput(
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
    barRating: 7,
    armorTechRating: 3,
    tonnage: 40,
    motionType: GroundMotionType.WHEELED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: 1,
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

/**
 * Mechanical BLK sections verbatim from pinned `mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985`
 * for all seven canonical non-BAR Support Vehicles.
 */
const PINNED_NON_BAR_NATIVE_BLKS: ReadonlyArray<{
  readonly label: string;
  readonly jsonFile: string;
  readonly blk: string;
  readonly expectedSourceErrors: readonly string[];
  readonly expectedNativeErrors: readonly string[];
}> = [
  {
    label: 'Air Car (no Armored Chassis)',
    jsonFile: 'Air Car.json',
    blk:
      supportLocationFixtures.rows.find((r) => r.path.endsWith('/Air Car.blk'))
        ?.content ?? '',
    expectedSourceErrors: [
      'Support vehicles with ICE engine must allocate some weight for fuel.',
      'Armor allocated (32) exceeds the 31 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
    expectedNativeErrors: [
      'Total weight (42.00t) exceeds tonnage (40t)',
      'Support vehicles with ICE engine must allocate some weight for fuel.',
      'Armor allocated (32) exceeds the 31 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
  },
  {
    label: 'Brunel Dump Truck (LRM) (no Armored Chassis)',
    jsonFile: 'Brunel Dump Truck (LRM).json',
    blk: `<UnitType>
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
</fuel>`,
    expectedSourceErrors: [
      'Not enough item slots available! Using 4 slot(s) too many.',
      'Armor allocated (152) exceeds the 150 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
    expectedNativeErrors: [
      'Not enough item slots available! Using 4 slot(s) too many.',
      'Armor allocated (152) exceeds the 150 points its armor tonnage provides',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
  },
  {
    label: 'Buffalo BFFL Drone Bomb (no Armored Chassis)',
    jsonFile: 'Buffalo BFFL Drone Bomb.json',
    blk: `<UnitType>
LargeSupportTank
</UnitType>
<Name>
Buffalo
</Name>
<Model>
BFFL Drone Bomb
</Model>
<year>
2300
</year>
<type>
IS Level 4
</type>
<motion_type>
Hover
</motion_type>
<cruiseMP>
5
</cruiseMP>
<engine_type>
6
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_rating>
3
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
18
15
15
15
15
15
</armor>
<Body Equipment>
ISBoobyTrap
Supercharger
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
IS Machine Gun Ammo - Half
</Body Equipment>
<Front Equipment>
ISDroneOperatingSystem
</Front Equipment>
<Rear Equipment>
Cargo Container (10 tons)
</Rear Equipment>
<structural_tech_rating>
3
</structural_tech_rating>
<engine_tech_rating>
3
</engine_tech_rating>
<tonnage>
100.0
</tonnage>
<fuel>
6.0
</fuel>`,
    // MiscType.java:8284-8290 at 48fcb2f64 gives the prototype DATE_PS.
    expectedSourceErrors: ['Advanced armor requires the Armored Chassis Mod.'],
    expectedNativeErrors: [
      'Total weight (102.50t) exceeds tonnage (100t)',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
  },
  {
    label: 'Estevez MBT (has Armored Chassis)',
    jsonFile: 'Estevez MBT.json',
    blk: `<UnitType>
SupportTank
</UnitType>
<Name>
Estevez MBT
</Name>
<Model>
</Model>
<year>
2310
</year>
<type>
IS Level 4
</type>
<motion_type>
Tracked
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
35
32
32
30
35
</armor>
<Body Equipment>
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo Heavy Rifle
IS Ammo MG - Full
Armored Chassis
Basic Fire Control
</Body Equipment>
<Right Equipment>
ISVehicularGrenadeLauncher
</Right Equipment>
<Left Equipment>
ISVehicularGrenadeLauncher
</Left Equipment>
<Turret Equipment>
Rifle (Cannon, Heavy)
Machine Gun
Machine Gun
</Turret Equipment>
<structural_tech_rating>
2
</structural_tech_rating>
<engine_tech_rating>
2
</engine_tech_rating>
<tonnage>
80.0
</tonnage>
<fuel>
2.5
</fuel>`,
    expectedSourceErrors: [],
    expectedNativeErrors: ['Total weight (80.50t) exceeds tonnage (80t)'],
  },
  {
    label: 'Estevez MBT (Anti-Aircraft) (has Armored Chassis)',
    jsonFile: 'Estevez MBT (Anti-Aircraft).json',
    blk: `<UnitType>
SupportTank
</UnitType>
<Name>
Estevez MBT
</Name>
<Model>
(Anti-Aircraft)
</Model>
<year>
2360
</year>
<type>
IS Level 4
</type>
<motion_type>
Tracked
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
35
32
32
30
35
</armor>
<Body Equipment>
IS Ammo AC/2
IS Ammo AC/2
IS Ammo AC/2
IS Machine Gun Ammo - Half
Armored Chassis
Basic Fire Control
</Body Equipment>
<Right Equipment>
ISVehicularGrenadeLauncher
</Right Equipment>
<Left Equipment>
ISVehicularGrenadeLauncher
</Left Equipment>
<Turret Equipment>
Autocannon/2
Autocannon/2
Machine Gun
</Turret Equipment>
<structural_tech_rating>
2
</structural_tech_rating>
<engine_tech_rating>
2
</engine_tech_rating>
<tonnage>
80.0
</tonnage>
<fuel>
2.5
</fuel>`,
    expectedSourceErrors: [],
    expectedNativeErrors: ['Total weight (80.50t) exceeds tonnage (80t)'],
  },
  {
    label: 'HMRV Salvage Bed (Trailer, no Armored Chassis)',
    jsonFile: 'HMRV (Hazardous Materials Recovery Vehicle) Salvage Bed.json',
    blk: `<UnitType>
LargeSupportTank
</UnitType>
<Name>
HMRV (Hazardous Materials Recovery Vehicle)
</Name>
<Model>
Salvage Bed
</Model>
<year>
2822
</year>
<type>
IS Level 3
</type>
<motion_type>
Tracked
</motion_type>
<transporters>
cargobay:100.0:1:1::-1:0
</transporters>
<cruiseMP>
0
</cruiseMP>
<engine_type>
8
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_rating>
4
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
30
40
40
40
40
54
</armor>
<Body Equipment>
SV Chassis Mod [Trailer]
</Body Equipment>
<Front Equipment>
Searchlight
</Front Equipment>
<Front Right Equipment>
Lift Hoist/Arresting Hoist
Searchlight
</Front Right Equipment>
<Front Left Equipment>
Lift Hoist/Arresting Hoist
Searchlight
</Front Left Equipment>
<Rear Equipment>
Backhoe
Searchlight
Searchlight
</Rear Equipment>
<structural_tech_rating>
4
</structural_tech_rating>
<engine_tech_rating>
4
</engine_tech_rating>
<tonnage>
150.0
</tonnage>
<fuel>
0.0
</fuel>`,
    expectedSourceErrors: ['Advanced armor requires the Armored Chassis Mod.'],
    expectedNativeErrors: [
      'Total weight (154.50t) exceeds tonnage (150t)',
      'Advanced armor requires the Armored Chassis Mod.',
    ],
  },
  {
    label: 'J-37 Ordnance Transport (has Armored Chassis)',
    jsonFile: 'J-37 Ordnance Transport.json',
    blk: `<UnitType>
SupportTank
</UnitType>
<Name>
J-37 Ordnance Transport
</Name>
<Model>
</Model>
<year>
3079
</year>
<type>
IS Level 2
</type>
<motion_type>
Wheeled
</motion_type>
<transporters>
troopspace:1.0
cargobay:17.0:1:1::-1:0
</transporters>
<cruiseMP>
5
</cruiseMP>
<engine_type>
0
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_rating>
4
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
25
25
25
11
12
</armor>
<Body Equipment>
Advanced Fire Control
Armored Chassis
ISOffRoadChassis
</Body Equipment>
<Turret Equipment>
ISERSmallLaser
</Turret Equipment>
<structural_tech_rating>
4
</structural_tech_rating>
<engine_tech_rating>
4
</engine_tech_rating>
<tonnage>
50.0
</tonnage>
<fuel>
0.0
</fuel>`,
    expectedSourceErrors: [],
    expectedNativeErrors: ['Total weight (50.50t) exceeds tonnage (50t)'],
  },
];

describe('Seven canonical non-BAR Support Vehicles (native + live editor parity)', () => {
  it.each(PINNED_NON_BAR_NATIVE_BLKS)(
    '$label agrees between native BLK handler and live editor projection',
    ({ blk, jsonFile, expectedSourceErrors, expectedNativeErrors }) => {
      const nativeUnit = parseSupportBlk(blk);
      expect(validateVehicleSourceRules(nativeUnit).errors).toEqual(
        expectedSourceErrors,
      );
      expect(supportHandler.validate(nativeUnit).errors).toEqual(
        expectedNativeErrors,
      );

      const editorState = mapToVehicleState(loadCanonicalVehicleJson(jsonFile));
      const projected = projectEditorVehicleSourceRuleInput(editorState);
      expect(validateVehicleSourceRules(projected).errors).toEqual(
        expectedSourceErrors,
      );
    },
  );
});

describe('BAR range (2..10) and armor tech-rating maximum (TestSupportVehicle.java:1057-1075)', () => {
  it.each([-1, 0, 1, 11])(
    'rejects out-of-range BAR %d on BAR armor in both native and live editor projections',
    (bar) => {
      // Native BAR armor code with out-of-range BAR rating
      const nativeLike = sparseSupportInput({
        armorType: 46,
        barRating: bar,
        armorTechRating: 3,
      });
      expect(validateVehicleSourceRules(nativeLike).errors).toEqual([
        'Armor must have a BAR between 2 and 10.',
      ]);

      // Live editor BAR mode with out-of-range BAR rating does NOT misclassify as advanced armor
      const state = {
        ...createDefaultVehicleState({
          name: 'Bad BAR Editor Probe',
          tonnage: 40,
          techBase: TechBase.INNER_SPHERE,
          motionType: GroundMotionType.WHEELED,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
        usesBarArmor: true,
        barRating: bar,
        armorTechRating: 3,
      };
      const projected = projectEditorVehicleSourceRuleInput(state);
      expect(validateVehicleSourceRules(projected).errors).toEqual([
        'Armor must have a BAR between 2 and 10.',
      ]);
    },
  );

  it('rejects null BAR rating when editor usesBarArmor is true without emitting Armored Chassis error', () => {
    const state = {
      ...createDefaultVehicleState({
        name: 'Null BAR Editor Probe',
        tonnage: 40,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      usesBarArmor: true,
      barRating: null,
      armorTechRating: 3,
    };
    const projected = projectEditorVehicleSourceRuleInput(state);
    expect(validateVehicleSourceRules(projected).errors).toEqual([
      'Armor must have a BAR between 2 and 10.',
    ]);
  });

  it.each([
    [2, 0, false], // BAR 2 Tech A (0.040 t/pt <= 0.05)
    [4, 1, false], // BAR 4 Tech B (0.050 t/pt <= 0.05)
    [7, 3, false], // BAR 7 Tech D (0.045 t/pt <= 0.05)
    [10, 3, true], // BAR 10 Tech D (0.063 t/pt > 0.05: requires Armored Chassis Mod)
    [10, 5, true], // BAR 10 Tech F (0.052 t/pt > 0.05: requires Armored Chassis Mod)
  ])(
    'accepts legal BAR %d at armor tech rating %d (requiresArmoredChassis=%s)',
    (bar, armorTechRating, requiresArmoredChassis) => {
      const unit = sparseSupportInput({
        armorType: 41 + bar,
        barRating: bar,
        armorTechRating,
        totalArmorPoints: 10,
        equipment: requiresArmoredChassis
          ? [{ equipmentId: 'Armored Chassis', location: 'Body' }]
          : [],
      });
      expect(validateVehicleSourceRules(unit).errors).toEqual([]);
    },
  );

  it.each([
    [4, 0, 'BAR 4 exceeds maximum for armor tech rating A.'],
    [6, 1, 'BAR 6 exceeds maximum for armor tech rating B.'],
    [8, 2, 'BAR 8 exceeds maximum for armor tech rating C.'],
    [10, 2, 'BAR 10 exceeds maximum for armor tech rating C.'],
  ])(
    'rejects BAR %d when unavailable at armor tech rating %d',
    (bar, armorTechRating, expectedMessage) => {
      const zeroArmor = sparseSupportInput({
        armorType: 41 + bar,
        barRating: bar,
        armorTechRating,
        totalArmorPoints: 0,
      });
      expect(validateVehicleSourceRules(zeroArmor).errors).toEqual([
        expectedMessage,
      ]);
    },
  );

  it('matches pinned Java on Trireme Infantry Transport (CS) (over-allocation + BAR 10 exceeds tech C)', () => {
    const triremeRow = supportValidityFixtures.rows.find((r) =>
      r.path.endsWith('/Trireme Infantry Transport (CS).blk'),
    );
    if (!triremeRow) throw new Error('Missing Trireme fixture');

    const nativeUnit = parseSupportBlk(triremeRow.content);
    const expected = [
      'Armor allocated (64) exceeds the 0 points its armor tonnage provides',
      'BAR 10 exceeds maximum for armor tech rating C.',
    ];
    expect(validateVehicleSourceRules(nativeUnit).errors).toEqual(expected);

    const editorState = mapToVehicleState(
      loadCanonicalVehicleJson('Trireme Infantry Transport (CS).json'),
    );
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors,
    ).toEqual(expected);
  });

  it('keeps Outrider reporting only armor over-allocation (BAR 2 Tech B is legal)', () => {
    const outriderRow = supportValidityFixtures.rows.find((r) =>
      r.path.endsWith('/Outrider.blk'),
    );
    if (!outriderRow) throw new Error('Missing Outrider fixture');

    const nativeUnit = parseSupportBlk(outriderRow.content);
    expect(validateVehicleSourceRules(nativeUnit).errors).toEqual([
      'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
    ]);
  });
});

describe('Advanced armor Armored Chassis requirement, aliases, sparse projections, and patchwork', () => {
  it.each([
    'Armored Chassis',
    'ArmoredChassisMod',
    'SV Chassis Mod [Armored Chassis]',
    'armored-chassis',
  ])(
    'accepts non-BAR armor when %s is mounted without emitting a BAR error',
    (equipId) => {
      const unit = sparseSupportInput({
        armorType: 0,
        barRating: 0,
        equipment: [{ equipmentId: equipId, location: 'Body' }],
      });
      expect(validateVehicleSourceRules(unit).errors).toEqual([]);
    },
  );

  it('does not treat Armored Motive System or Off-Road Chassis as Armored Chassis Mod', () => {
    const unit = sparseSupportInput({
      armorType: 0,
      barRating: 5,
      metadata: { year: 3145 },
      equipment: [
        { equipmentId: 'ISArmoredMotiveSystem', location: 'Body' },
        { equipmentId: 'ISOffRoadChassis', location: 'Body' },
      ],
    });
    expect(validateVehicleSourceRules(unit).errors).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);
  });

  it('handles editor switching away from BAR (usesBarArmor: false with stale barRating)', () => {
    const base = {
      ...createDefaultVehicleState({
        name: 'Custom SV',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
      usesBarArmor: false,
      barRating: 1, // stale invalid BAR rating must be ignored for non-BAR armor
    };

    expect(
      validateVehicleSourceRules(projectEditorVehicleSourceRuleInput(base))
        .errors,
    ).toEqual(['Advanced armor requires the Armored Chassis Mod.']);

    const withArmored = {
      ...base,
      equipment: [
        {
          id: 'mod-1',
          equipmentId: 'armored-chassis',
          name: 'SV Chassis Mod [Armored Chassis]',
          location: VehicleLocation.BODY,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
    };
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(withArmored),
      ).errors,
    ).toEqual([]);
  });

  it('handles sparse projections cleanly (omitted barRating/armorTechRating and default editor state)', () => {
    // Sparse native BAR code without barRating or armorTechRating derives BAR from code and abstains on tech-rating max
    const sparseBar = sparseSupportInput({
      armorType: 48,
      barRating: undefined,
      armorTechRating: undefined,
    });
    expect(validateVehicleSourceRules(sparseBar).errors).toEqual([]);

    // Out-of-range mock armorTechRating (e.g. 6) abstains rather than printing "undefined"
    const outOfRangeTechRating = sparseSupportInput({
      armorType: 48,
      barRating: 7,
      armorTechRating: 6,
      totalArmorPoints: 0,
    });
    expect(validateVehicleSourceRules(outOfRangeTechRating).errors).toEqual([]);

    // Fresh default editor state (usesBarArmor undefined, armorType STANDARD) has Standard armor -> requires Armored Chassis, never BAR error
    const freshDefault = createDefaultVehicleState({
      name: 'Fresh SV',
      tonnage: 30,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(freshDefault),
      ).errors,
    ).toEqual(['Advanced armor requires the Armored Chassis Mod.']);
  });

  it('matches pinned Java patchwork firstArmorIndex() semantics (TestSupportVehicle.java:1057,1291-1297)', () => {
    // Front = APA (23, non-BAR) -> requires Armored Chassis Mod; adding Armored Chassis clears it
    const frontNonBar = sparseSupportInput({
      armorType: 7,
      barRating: 5,
      metadata: { year: 3145 },
      patchworkArmors: [
        { armorCode: 23, armorTechLevel: 1 },
        { armorCode: 0, armorTechLevel: 1 },
        { armorCode: 0, armorTechLevel: 1 },
        { armorCode: 0, armorTechLevel: 1 },
      ],
    });
    expect(validateVehicleSourceRules(frontNonBar).errors).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);
    expect(
      validateVehicleSourceRules({
        ...frontNonBar,
        equipment: [{ equipmentId: 'Armored Chassis', location: 'Body' }],
      }).errors,
    ).toEqual([]);

    // Front = BAR 2 (43) + Right = Hardened (4): Java checks firstArmorIndex() (Front = BAR 2)
    const frontBar = sparseSupportInput({
      armorType: 7,
      barRating: 5,
      armorTechRating: 3,
      metadata: { year: 3145 },
      patchworkArmors: [
        { armorCode: 43 },
        { armorCode: 4 },
        { armorCode: 0 },
        { armorCode: 0 },
      ],
    });
    expect(validateVehicleSourceRules(frontBar).errors).toEqual([]);

    // Front = BAR 10 (51) at Tech C -> BAR tech-rating max error via firstArmorIndex()
    const frontBar10TechC = sparseSupportInput({
      armorType: 7,
      barRating: 5,
      armorTechRating: 2,
      metadata: { year: 3145 },
      patchworkArmors: [{ armorCode: 51 }, { armorCode: 0 }],
    });
    expect(validateVehicleSourceRules(frontBar10TechC).errors).toEqual([
      'BAR 10 exceeds maximum for armor tech rating C.',
    ]);

    // Incomplete patchwork (armorType 7 with no patchworkArmors) is non-BAR -> requires Armored Chassis
    const emptyPatchwork = sparseSupportInput({
      armorType: 7,
      barRating: 5,
      metadata: { year: 3145 },
      patchworkArmors: undefined,
    });
    expect(validateVehicleSourceRules(emptyPatchwork).errors).toEqual([
      'Advanced armor requires the Armored Chassis Mod.',
    ]);
  });
});

it.each([0, -1, NaN, Infinity, -Infinity])(
  'rejects invalid design mass %s at the source and size boundaries',
  (tonnage) => {
    const result = validateVehicleSourceRules(sparseSupportInput({ tonnage }));
    expect(result.errors).toContain('Tonnage must be greater than 0');
    expect(isSmallSupportVehicle(tonnage)).toBe(false);
  },
);

describe('Whole ground Support Vehicle corpus control check (227 canonical JSONs + pinned BAR BLKs)', () => {
  it('introduces zero false positives across pinned Java-valid BAR native BLK controls', () => {
    const validControls = [
      ...supportValidityFixtures.rows.filter((r) => r.javaValid),
      ...vehicleSources.rows.filter((r) =>
        /Boreas|Small Steamer|Oppie O-65/.test(r.path),
      ),
    ];
    expect(validControls.length).toBeGreaterThanOrEqual(7);
    for (const row of validControls) {
      const unit = parseSupportBlk(row.content);
      expect(validateVehicleSourceRules(unit).errors).toEqual([]);
    }
  });

  it('matches pinned Java armor/BAR error sets across all 227 canonical ground Support Vehicles', () => {
    const dir = path.join(process.cwd(), 'public/data/units/vehicles');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));

    let supportCount = 0;
    const legacyBarErrors: string[] = [];
    const barRangeErrors: string[] = [];
    const barTechErrors: string[] = [];
    const armoredChassisErrors: string[] = [];
    const heavyArmorErrors: string[] = [];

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
      ).errors;

      if (errors.some((e) => e.includes('BAR rating must be between 1 and 10')))
        legacyBarErrors.push(file);
      if (errors.some((e) => e.includes('Armor must have a BAR between')))
        barRangeErrors.push(file);
      if (
        errors.some((e) => e.includes('exceeds maximum for armor tech rating'))
      )
        barTechErrors.push(file);
      if (
        errors.some((e) =>
          e.includes('Advanced armor requires the Armored Chassis Mod.'),
        )
      )
        armoredChassisErrors.push(file);
      if (
        errors.some((e) =>
          e.includes(
            'Armor heavier than 50kg/point requires the Armored Chassis Mod.',
          ),
        )
      )
        heavyArmorErrors.push(file);
    }

    expect(supportCount).toBe(227);
    expect(legacyBarErrors).toEqual([]);
    expect(barRangeErrors).toEqual([]);
    expect(barTechErrors).toEqual(['Trireme Infantry Transport (CS).json']);
    expect(armoredChassisErrors.sort()).toEqual([
      'Air Car.json',
      'Brunel Dump Truck (LRM).json',
      'Buffalo BFFL Drone Bomb.json',
      'HMRV (Hazardous Materials Recovery Vehicle) Salvage Bed.json',
    ]);
    expect(heavyArmorErrors).toEqual([]);
  });
});
