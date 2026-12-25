/**
 * Pinned MegaMek (48fcb2f64a1b3f2d575707ce5653dad64927b587) & mm-data
 * (50f7efef0c9f775b0258f8283525ed4f906e1985) failed-equipment identity & policy tests.
 *
 * Citations (megamek at 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,61-63,93-94,110-112,144-145
 * - verifier/TestXMLOption.java:66-68,79-80,168-175,193-195
 * - verifier/EntityVerifier.java:79-95
 * - verifier/TestEntity.java:137-163,276-283,1624-1638
 * - verifier/TestMek.java:763, TestProtoMek.java:265, TestTank.java:420,
 *   TestSupportVehicle.java:1213, TestAero.java:825, TestSmallCraft.java:575,
 *   TestAdvancedAerospace.java:676, TestBattleArmor.java:1084, TestInfantry.java:176-307
 * - loaders/MtfFile.java:544-552,939-1053,1189-1241,1735-1737,1883-1885
 * - loaders/BLKFile.java:248-395,404-482,670-742
 * - loaders/BLKTankFile.java:94-123,181-238,277; BLKVTOLFile.java:164-172,198;
 *   BLKSupportTankFile.java:157-167,201; BLKSupportVTOLFile.java:155-163,197;
 *   BLKLargeSupportTankFile.java:160-169,207; BLKAeroSpaceFighterFile.java:201-290,214;
 *   BLKConvFighterFile.java:157-246,176; BLKFixedWingSupportFile.java:154-246,175;
 *   BLKSmallCraftFile.java:191-269; BLKDropshipFile.java:207-312;
 *   BLKJumpshipFile.java:244-323; BLKSpaceStationFile.java:241-314;
 *   BLKWarshipFile.java:275-436; BLKBattleArmorFile.java:159-303;
 *   BLKProtoMekFile.java:143-247; BLKInfantryFile.java:229-230
 * - units/QuadVee.java:65-91; battleArmor/BattleArmor.java:79-91,314-319,348-373
 * - equipment/EquipmentType.java:860-911
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import {
  FAILED_EQUIPMENT_IGNORE_BY_PROFILE,
  blkLoaderSupportsSlotlessEquipment,
  deriveBlkFailedEquipmentProfile,
  evaluateBlkFailedEquipment,
  evaluateMtfFailedEquipment,
  failedEquipmentErrors,
  filterUnignoredFailedEquipment,
  findFailedBlkEquipment,
  findFailedMtfEquipment,
  isIgnoredFailedEquipment,
  type FailedEquipmentProfile,
} from '@/utils/validation/failedEquipment';

const blkParser = new BlkParserService();
const mtfParser = new MTFParserService();

function parseBlk(content: string): IBlkDocument {
  const result = blkParser.parse(content);
  if (!result.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(result.error)}`);
  }
  return result.data.document;
}

function parseMtf(content: string) {
  const result = mtfParser.parse(content);
  if (!result.success || !result.unit) {
    throw new Error(`MTF parse failed: ${JSON.stringify(result.errors)}`);
  }
  return result.unit;
}

function makeBlk(
  unitType: string,
  options: {
    readonly type?: string;
    readonly tonnage?: number;
    readonly motionType?: string;
    readonly armor?: readonly number[];
    readonly blocks?: Readonly<Record<string, readonly string[]>>;
    readonly slotless?: readonly string[];
    readonly trooperCount?: number;
    readonly extraTags?: string;
  } = {},
): IBlkDocument {
  const lines: string[] = [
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
    'Probe Unit',
    '</Name>',
    '<Model>',
    'P-1',
    '</Model>',
    '<year>',
    '3075',
    '</year>',
    '<type>',
    options.type ?? 'IS Level 2',
    '</type>',
  ];

  if (unitType !== 'BattleArmor' && unitType !== 'Infantry') {
    lines.push('<tonnage>', String(options.tonnage ?? 50), '</tonnage>');
  }
  if (options.motionType) {
    lines.push('<motion_type>', options.motionType, '</motion_type>');
  }
  if (options.trooperCount !== undefined) {
    lines.push(
      '<Trooper Count>',
      String(options.trooperCount),
      '</Trooper Count>',
    );
  }
  if (options.armor) {
    lines.push('<armor>', ...options.armor.map(String), '</armor>');
  }
  if (options.blocks) {
    for (const [blockName, items] of Object.entries(options.blocks)) {
      lines.push(`<${blockName}>`, ...items, `</${blockName}>`);
    }
  }
  if (options.slotless) {
    lines.push(
      '<slotless_equipment>',
      ...options.slotless,
      '</slotless_equipment>',
    );
  }
  if (options.extraTags) {
    lines.push(options.extraTags);
  }
  return parseBlk(lines.join('\n'));
}

function makeMinimalMtf(
  options: {
    readonly config?: string;
    readonly techBase?: string;
    readonly weapons?: readonly string[];
    readonly leftArm?: readonly string[];
    readonly rightArm?: readonly string[];
    readonly leftTorso?: readonly string[];
    readonly rightTorso?: readonly string[];
    readonly centerTorso?: readonly string[];
    readonly head?: readonly string[];
    readonly leftLeg?: readonly string[];
    readonly rightLeg?: readonly string[];
    readonly noCrit?: readonly string[];
  } = {},
) {
  const pad = (
    items: readonly string[] | undefined,
    size: number,
  ): string[] => {
    const out = [...(items ?? [])];
    while (out.length < size) out.push('-Empty-');
    return out;
  };
  const weapons = options.weapons ?? [];
  const lines: string[] = [
    'chassis:ProbeMek',
    'model:PM-1',
    `Config:${options.config ?? 'Biped'}`,
    `TechBase:${options.techBase ?? 'Inner Sphere'}`,
    'Era:3050',
    'Rules Level:2',
    'Mass:50',
    'Engine:250 Fusion Engine',
    'Structure:IS Standard',
    'Myomer:Standard',
    'Heat Sinks:10 Single',
    'Walk MP:5',
    'Jump MP:0',
    'Armor:Standard(Inner Sphere)',
    'LA Armor:10',
    'RA Armor:10',
    'LT Armor:10',
    'RT Armor:10',
    'CT Armor:10',
    'HD Armor:9',
    'LL Armor:10',
    'RL Armor:10',
    'RTL Armor:5',
    'RTR Armor:5',
    'RTC Armor:5',
    '',
    `Weapons:${weapons.length}`,
    ...weapons,
    '',
    'Left Arm:',
    ...pad(
      options.leftArm ?? [
        'Shoulder',
        'Upper Arm Actuator',
        'Lower Arm Actuator',
        'Hand Actuator',
      ],
      12,
    ),
    '',
    'Right Arm:',
    ...pad(
      options.rightArm ?? [
        'Shoulder',
        'Upper Arm Actuator',
        'Lower Arm Actuator',
        'Hand Actuator',
      ],
      12,
    ),
    '',
    'Left Torso:',
    ...pad(options.leftTorso, 12),
    '',
    'Right Torso:',
    ...pad(options.rightTorso, 12),
    '',
    'Center Torso:',
    ...pad(
      options.centerTorso ?? [
        'Fusion Engine',
        'Fusion Engine',
        'Fusion Engine',
        'Gyro',
        'Gyro',
        'Gyro',
        'Gyro',
        'Fusion Engine',
        'Fusion Engine',
        'Fusion Engine',
      ],
      12,
    ),
    '',
    'Head:',
    ...pad(
      options.head ?? [
        'Life Support',
        'Sensors',
        'Cockpit',
        '-Empty-',
        'Sensors',
        'Life Support',
      ],
      6,
    ),
    '',
    'Left Leg:',
    ...pad(
      options.leftLeg ?? [
        'Hip',
        'Upper Leg Actuator',
        'Lower Leg Actuator',
        'Foot Actuator',
      ],
      6,
    ),
    '',
    'Right Leg:',
    ...pad(
      options.rightLeg ?? [
        'Hip',
        'Upper Leg Actuator',
        'Lower Leg Actuator',
        'Foot Actuator',
      ],
      6,
    ),
    ...(options.noCrit ?? []).map((entry) => `nocrit:${entry}`),
  ];
  return parseMtf(lines.join('\n'));
}

describe('failedEquipment policy, profile derivation, and ignore lists', () => {
  it('matches pinned UnitVerifierOptions.xml ignore lists across all 5 active profiles', () => {
    expect(FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek).toEqual([
      'Claw (THB)',
      'CC Sensors',
      'Command Console',
      'Dual Cockpit',
    ]);
    expect(FAILED_EQUIPMENT_IGNORE_BY_PROFILE.tank).toEqual([]);
    expect(FAILED_EQUIPMENT_IGNORE_BY_PROFILE.protomek).toEqual([]);
    expect(FAILED_EQUIPMENT_IGNORE_BY_PROFILE.aero).toEqual([]);
    expect(FAILED_EQUIPMENT_IGNORE_BY_PROFILE.ba).toEqual([]);
  });

  it('enforces exact case-sensitive ignore matching on mek and rejects Mek ignore items on non-mek profiles', () => {
    const mekIgnored = [
      'Claw (THB)',
      'CC Sensors',
      'Command Console',
      'Dual Cockpit',
    ] as const;

    for (const item of mekIgnored) {
      expect(isIgnoredFailedEquipment(item, 'mek')).toBe(true);
      expect(isIgnoredFailedEquipment(item.toLowerCase(), 'mek')).toBe(false);
      expect(isIgnoredFailedEquipment(item.toUpperCase(), 'mek')).toBe(false);
      expect(isIgnoredFailedEquipment(`${item} `, 'mek')).toBe(false);
    }

    const nonMekProfiles: readonly FailedEquipmentProfile[] = [
      'tank',
      'protomek',
      'aero',
      'ba',
    ];
    for (const profile of nonMekProfiles) {
      for (const item of mekIgnored) {
        expect(isIgnoredFailedEquipment(item, profile)).toBe(false);
        expect(filterUnignoredFailedEquipment([item], { profile })).toEqual([
          item,
        ]);
        expect(failedEquipmentErrors([item], { profile })).toHaveLength(1);
      }
    }
  });

  it('respects showFailedEquip toggle and custom ignoreList overrides', () => {
    expect(
      filterUnignoredFailedEquipment(
        ['ISUnknownProbeEquipment9999', 'CC Sensors'],
        {
          profile: 'mek',
        },
      ),
    ).toEqual(['ISUnknownProbeEquipment9999']);
    expect(
      failedEquipmentErrors(['ISUnknownProbeEquipment9999', 'CC Sensors'], {
        profile: 'mek',
      }),
    ).toEqual(['Equipment that Failed to Load: ISUnknownProbeEquipment9999']);
    expect(
      failedEquipmentErrors(['ISUnknownProbeEquipment9999'], {
        profile: 'mek',
        showFailedEquip: false,
      }),
    ).toEqual([]);
    expect(
      filterUnignoredFailedEquipment(['CC Sensors'], {
        profile: 'mek',
        ignoreList: [],
      }),
    ).toEqual(['CC Sensors']);
  });

  it.each<[string, FailedEquipmentProfile | undefined, boolean]>([
    ['Tank', 'tank', true],
    ['Naval', 'tank', true],
    ['Surface', 'tank', true],
    ['Hydrofoil', 'tank', true],
    ['VTOL', 'tank', true],
    ['SupportTank', 'tank', true],
    ['LargeSupportTank', 'tank', true],
    ['SupportVTOL', 'tank', true],
    ['FixedWingSupport', 'tank', true],
    ['Aero', 'aero', true],
    ['AeroSpaceFighter', 'aero', true],
    ['ConvFighter', 'aero', true],
    ['SmallCraft', 'aero', false],
    ['Dropship', 'aero', false],
    ['Jumpship', 'aero', false],
    ['Warship', 'aero', false],
    ['SpaceStation', 'aero', false],
    ['BattleArmor', 'ba', true],
    ['ProtoMech', 'protomek', false],
    ['ProtoMek', 'protomek', false],
    ['Infantry', undefined, false],
  ])(
    'derives profile and slotless-equipment capability for BLK unitType %s',
    (unitType, expectedProfile, expectedSlotless) => {
      expect(deriveBlkFailedEquipmentProfile(unitType)).toBe(expectedProfile);
      expect(blkLoaderSupportsSlotlessEquipment(unitType)).toBe(
        expectedSlotless,
      );
    },
  );
});

describe('bogus-suffix and cross-loader rejection (zero false success)', () => {
  it('rejects bogus numeric-suffixed and prefix-corrupted equipment names on BLK and MTF', () => {
    const bogusNames = [
      'ISUnknownProbeEquipment9999',
      'Medium Laser-9999',
      'ISMediumLaser-999',
      'ISMediumLaser-1',
      'ISMediumLaser999',
      '1-Medium Laser',
      'AC/10-999',
      'LRM 20-999',
      'IS Ammo LRM-20-999',
      'InvalidPrefixMediumLaser',
      'ISMediumLaser_BOGUS',
      'Medium Laser (BOGUS)',
      'ISMediumLaser:BOGUS',
    ];

    const tankDoc = makeBlk('Tank', {
      motionType: 'Tracked',
      armor: [20, 20, 20, 20],
      blocks: { 'Front Equipment': bogusNames },
    });
    expect(findFailedBlkEquipment(tankDoc)).toEqual(bogusNames);

    const mtfSafeBogusNames = bogusNames.filter((n) => !n.includes(':'));
    const mtfDoc = makeMinimalMtf({
      leftTorso: mtfSafeBogusNames,
    });
    expect(findFailedMtfEquipment(mtfDoc)).toEqual(mtfSafeBogusNames);
    expect(
      findFailedMtfEquipment({
        techBase: 'INNER_SPHERE',
        criticalSlots: { LEFT_TORSO: ['ISMediumLaser:BOGUS'] },
      }),
    ).toEqual(['ISMediumLaser:BOGUS']);
  });

  it('does not leak loader-specific decorators across incompatible loaders', () => {
    // Tank BLKFile.loadEquipment does NOT strip :Body, :DWP, (B) , :<shots>, or (<shots>)
    const tankDoc = makeBlk('Tank', {
      motionType: 'Tracked',
      armor: [20, 20, 20, 20],
      blocks: {
        'Front Equipment': [
          'ISMediumLaser:Body',
          'ISMediumLaser:DWP',
          '(B) ISMediumLaser',
          'ISAmmo_AC10:20',
          'Clan Ammo SRM-2 (10)',
        ],
      },
      // BLKFile.loadSlotlessEquipment does NOT strip :SIZE:
      slotless: ['ISCargo:SIZE:1.0'],
    });
    expect(findFailedBlkEquipment(tankDoc)).toEqual([
      'ISMediumLaser:Body',
      'ISMediumLaser:DWP',
      '(B) ISMediumLaser',
      'ISAmmo_AC10:20',
      'Clan Ammo SRM-2 (10)',
      'ISCargo:SIZE:1.0',
    ]);

    // SmallCraft BLKSmallCraftFile does NOT strip :OMNI and does NOT call loadSlotlessEquipment
    const smallCraftDoc = makeBlk('SmallCraft', {
      armor: [20, 20, 20, 20],
      blocks: { 'Nose Equipment': ['ISMediumLaser:OMNI'] },
      slotless: ['ISUnknownSlotlessOnSmallCraft9999'],
    });
    expect(findFailedBlkEquipment(smallCraftDoc)).toEqual([
      'ISMediumLaser:OMNI',
    ]);

    // MTF parseCrits does NOT strip (ST), (PT), :Body, or (B)
    const mtfDoc = makeMinimalMtf({
      leftTorso: [
        'ISMediumLaser (ST)',
        'ISMediumLaser (PT)',
        '(B) ISMediumLaser',
      ],
    });
    expect(findFailedMtfEquipment(mtfDoc)).toEqual([
      'ISMediumLaser (ST)',
      'ISMediumLaser (PT)',
      '(B) ISMediumLaser',
    ]);
    // Also verify :Body directly via parsed criticalSlots (MTFParserHelpers treats
    // unknown `:` lines as section breaks, so test the resolver boundary directly).
    expect(
      findFailedMtfEquipment({
        techBase: 'INNER_SPHERE',
        criticalSlots: { LEFT_TORSO: ['ISMediumLaser:Body'] },
      }),
    ).toEqual(['ISMediumLaser:Body']);
  });
});

describe('Java loader-specific BLK resolution across all unit families', () => {
  it('strips Tank/SupportTank decorators, respects slotless_equipment, turret gating, and superheavy sides', () => {
    const tankDoc = makeBlk('Tank', {
      type: 'Clan Level 2',
      motionType: 'Tracked',
      tonnage: 50,
      armor: [30, 25, 25, 20, 25],
      blocks: {
        'Front Equipment': [
          'CLMediumPulseLaser:OMNI',
          'CLMachineGun (PT)',
          'CLMediumPulseLaser (ST)',
          'CLVehicularGrenadeLauncher (F)',
          'CLVehicularGrenadeLauncher (FL)',
          'CLVehicularGrenadeLauncher (FR)',
          'CLVehicularGrenadeLauncher (RL)',
          'CLVehicularGrenadeLauncher (RR)',
          'CLVehicularGrenadeLauncher (R)',
          'Cargo:SIZE:2.0',
        ],
        'Turret Equipment': ['ER Large Laser'],
        'Body Equipment': ['Clan Machine Gun Ammo - Full:Shots200#'],
      },
      slotless: ['CLCASE', 'CLCASE:OMNI'],
    });
    expect(findFailedBlkEquipment(tankDoc)).toEqual([]);

    // No turret (armor length 4): Turret Equipment is NOT read by BLKTankFile.java:185,228-231
    const turretlessTank = makeBlk('Tank', {
      motionType: 'Tracked',
      tonnage: 50,
      armor: [30, 25, 25, 20],
      blocks: {
        'Front Equipment': ['ISMediumLaser'],
        'Turret Equipment': ['ISUnknownTurretItem9999'],
      },
    });
    expect(findFailedBlkEquipment(turretlessTank)).toEqual([]);

    // Superheavy tracked (> 100 t) reads 6-side blocks (BLKTankFile.java:108-112,207-222)
    const superHeavyTank = makeBlk('Tank', {
      motionType: 'Tracked',
      tonnage: 120,
      armor: [40, 30, 30, 25, 25, 20, 35],
      blocks: {
        'Front Right Equipment': ['ISMediumLaser', 'ISUnknownSHItem9999'],
      },
    });
    expect(findFailedBlkEquipment(superHeavyTank)).toEqual([
      'ISUnknownSHItem9999',
    ]);

    // MegaMek reads Glider as WiGE, superheavy above 80 t (BLKTankFile.java:114-120)
    const glider = (tonnage: number) =>
      findFailedBlkEquipment(
        makeBlk('Tank', {
          motionType: 'Glider',
          tonnage,
          armor: [40, 30, 30, 25, 25, 20, 35],
          blocks: { 'Front Right Equipment': ['ISUnknownSHItem9999'] },
        }),
      );
    expect(glider(90)).toEqual(['ISUnknownSHItem9999']);
    expect(glider(80)).toEqual([]);

    // Unknown item in slotless_equipment fails on Tank
    const badSlotlessTank = makeBlk('Tank', {
      motionType: 'Tracked',
      armor: [20, 20, 20, 20],
      slotless: ['ISUnknownSlotless9999:OMNI'],
    });
    expect(findFailedBlkEquipment(badSlotlessTank)).toEqual([
      'ISUnknownSlotless9999',
    ]);
  });

  it('distinguishes unsupported mass items from failed identity on Support Vehicles', () => {
    const svDoc = makeBlk('SupportTank', {
      type: 'IS Level 2',
      motionType: 'Wheeled',
      tonnage: 30,
      armor: [10, 10, 10, 10],
      blocks: {
        'Body Equipment': [
          'Basic Fire Control',
          'Armored Chassis',
          'SV Chassis Mod [Tractor]',
        ],
        'Rear Equipment': ['Dumper (Rear)', 'Dumper (Right):OMNI'],
        'Front Equipment': [
          'Bulldozer',
          'Backhoe',
          'Lift Hoist/Arresting Hoist',
        ],
      },
    });
    expect(findFailedBlkEquipment(svDoc)).toEqual([]);

    const svWithUnknown = makeBlk('SupportTank', {
      type: 'IS Level 2',
      motionType: 'Wheeled',
      tonnage: 30,
      armor: [10, 10, 10, 10],
      blocks: {
        'Body Equipment': ['Basic Fire Control', 'ISUnknownSVItem9999'],
      },
    });
    expect(findFailedBlkEquipment(svWithUnknown)).toEqual([
      'ISUnknownSVItem9999',
    ]);
  });

  it('handles ASF, ConvFighter, FWS, SmallCraft, and DropShip loader-specific rules', () => {
    const asfDoc = makeBlk('AeroSpaceFighter', {
      type: 'Clan Level 2',
      armor: [30, 20, 20, 15],
      blocks: {
        'Nose Equipment': ['CLERLargeLaser:OMNI', '(R) CLERMediumLaser'],
        'Left Wing Equipment': ['CLVehicularGrenadeLauncher (FL)'],
      },
      slotless: ['CLCASE'],
    });
    expect(findFailedBlkEquipment(asfDoc)).toEqual([]);

    const fwsDoc = makeBlk('FixedWingSupport', {
      type: 'IS Level 2',
      armor: [10, 10, 10, 10],
      blocks: {
        'Nose Equipment': ['ISMediumLaser:OMNI'],
        'Body Equipment': ['Basic Fire Control'],
      },
      slotless: ['ISUnknownFWSSlotless9999'],
    });
    const fwsEval = evaluateBlkFailedEquipment(fwsDoc);
    expect(fwsEval.profile).toBe('tank');
    expect(fwsEval.failedEquipment).toEqual(['ISUnknownFWSSlotless9999']);

    // DropShip strips (R) , (B) , and Ammo/Pod :<n>, and ignores slotless_equipment
    const dropshipDoc = makeBlk('Dropship', {
      type: 'IS Level 2',
      tonnage: 2000,
      armor: [100, 100, 100, 100],
      blocks: {
        'Nose Equipment': [
          '(B) ISLargeLaser',
          '(R) (B) ISLRM20',
          'IS Ammo LRM-20:24',
          'ISNarc Pods:12',
        ],
      },
      slotless: ['ISUnknownDropshipSlotless9999'],
    });
    expect(findFailedBlkEquipment(dropshipDoc)).toEqual([]);

    // JumpShip strips (B) and Ammo:<n>, NOT Pod:<n>, and reads legacy Front Right Side
    const jumpshipDoc = makeBlk('Jumpship', {
      type: 'IS Level 2',
      tonnage: 50000,
      armor: [10, 10, 10, 10, 10, 10],
      blocks: {
        'Front Right Side Equipment': [
          '(B) ISLargeLaser',
          'IS Ammo LRM-20:12',
          'ISUnknownLegacyArc9999',
        ],
      },
      slotless: ['ISUnknownJumpshipSlotless9999'],
    });
    expect(findFailedBlkEquipment(jumpshipDoc)).toEqual([
      'ISUnknownLegacyArc9999',
    ]);
  });

  it('detects WarShip orphan bay ammo before any weapon in an arc (BLKWarshipFile.java:413-427)', () => {
    const warshipOrphan = makeBlk('Warship', {
      type: 'IS Level 2',
      tonnage: 500000,
      armor: [100, 100, 100, 100, 100, 100],
      blocks: {
        'Nose Equipment': [
          'IS Ammo LRM-20:24', // orphan: no weapon yet in Nose
          '(B) ISLRM20',
          'IS Ammo LRM-20:24', // valid: follows weapon in Nose
        ],
        'Left Broadside Equipment': [
          'ISCASE', // misc does NOT initialize bayMount
          'IS Ammo AC/10:20', // still orphan!
        ],
      },
      slotless: ['ISUnknownWarshipSlotless9999'],
    });
    expect(findFailedBlkEquipment(warshipOrphan)).toEqual([
      'IS Ammo LRM-20',
      'IS Ammo AC/10',
    ]);
  });

  it('handles BattleArmor qualifiers, slotless_equipment, Squad vs Point, and BA identity owners', () => {
    const isBa = makeBlk('BattleArmor', {
      type: 'IS Level 2',
      trooperCount: 4,
      blocks: {
        'Squad Equipment': [
          'ISBAMediumLaser:RA',
          'ISBASRM2:Body:DWP',
          'ISBASRM2Ammo:Body:DWP:Shots4#',
          'ISBASmallLaser:LA:SSWM',
          'ISBAMG:RA:APM',
          'ISDetachableWeaponPack:Body',
          'BABattleMechNIU:Body',
        ],
      },
      slotless: ['ISBAJumpJet:Body'],
    });
    expect(findFailedBlkEquipment(isBa)).toEqual([]);

    const clanBa = makeBlk('BattleArmor', {
      type: 'Clan Level 2',
      trooperCount: 5,
      blocks: {
        'Point Equipment': [
          'CLBAMyomerBooster:Body',
          'CLDetachableWeaponPack:Body',
          'ISUnknownBAItem9999:RA:DWP',
        ],
        // Unused Squad Equipment on Clan BA is not read by BLKBattleArmorFile (BattleArmor.java:315)
        'Squad Equipment': ['ISUnknownUnusedSquadItem9999'],
      },
      slotless: ['ISUnknownBASlotless9999:Body'],
    });
    expect(findFailedBlkEquipment(clanBa)).toEqual([
      'ISUnknownBAItem9999',
      'ISUnknownBASlotless9999',
    ]);
  });

  it('handles ProtoMek syntax, EDP/proto-ammo/QuadMelee owners, BLKProtoMekFile drop default vs strict opt-in, and ignores slotless', () => {
    const protoOk = makeBlk('ProtoMek', {
      type: 'Clan Level 2',
      tonnage: 6,
      armor: [4, 14, 6, 6, 8, 2],
      blocks: {
        'Torso Equipment': [
          'CLERMicroLaser',
          'Clan Electric Discharge ProtoMech',
          'Clan Ammo SRM-2 (10)',
          'ProtoQuadMeleeSystem',
        ],
        'Main Gun Equipment': ['(R) CLMicroPulseLaser'],
      },
      slotless: ['ISUnknownProtoSlotless9999'],
    });
    expect(findFailedBlkEquipment(protoOk)).toEqual([]);
    expect(
      findFailedBlkEquipment(protoOk, { respectProtoMekLoaderDrop: false }),
    ).toEqual([]);

    const protoUnknown = makeBlk('ProtoMek', {
      type: 'Clan Level 2',
      tonnage: 6,
      armor: [4, 14, 6, 6, 8],
      blocks: {
        'Torso Equipment': ['ISUnknownProtoItem9999', 'ProtoQuadMeleeSystem-2'],
      },
    });
    // Default matches pinned BLKProtoMekFile.java:223-247 (no addFailedEquipment call),
    // while profile & TestProtoMek.java:265 verifier checks remain active.
    const defaultEval = evaluateBlkFailedEquipment(protoUnknown);
    expect(defaultEval.profile).toBe('protomek');
    expect(defaultEval.verifierChecksFailedEquipment).toBe(true);
    expect(defaultEval.failedEquipment).toEqual([]);
    expect(
      failedEquipmentErrors(['ISUnknownProtoItem9999'], {
        profile: 'protomek',
      }),
    ).toEqual(['Equipment that Failed to Load: ISUnknownProtoItem9999']);

    // Opt-in strict check catches unknown located ProtoMek tokens.
    expect(
      findFailedBlkEquipment(protoUnknown, {
        respectProtoMekLoaderDrop: false,
      }),
    ).toEqual(['ISUnknownProtoItem9999', 'ProtoQuadMeleeSystem-2']);
  });

  it('respects loader-specific Clan/IS prefix fallback (BLKFile t.isClan vs BLK*File T_CLAN_TW)', () => {
    // "Clan SRM-1" exists in the catalog, while bare "SRM-1" and "IS SRM-1" do not.
    // Tank inherits BLKFile.loadEquipment (BLKFile.java:260: t.isClan()), so
    // Mixed (Clan Chassis) Advanced still gets prefix "Clan " -> resolves.
    const mixedClanAdvTank = makeBlk('Tank', {
      type: 'Mixed (Clan Chassis) Advanced',
      motionType: 'Tracked',
      armor: [20, 20, 20, 20],
      blocks: { 'Front Equipment': ['SRM-1'] },
    });
    expect(findFailedBlkEquipment(mixedClanAdvTank)).toEqual([]);

    // Mixed (IS Chassis) Advanced gets prefix "IS " -> "IS SRM-1" does not exist -> fails.
    const mixedIsAdvTank = makeBlk('Tank', {
      type: 'Mixed (IS Chassis) Advanced',
      motionType: 'Tracked',
      armor: [20, 20, 20, 20],
      blocks: { 'Front Equipment': ['SRM-1'] },
    });
    expect(findFailedBlkEquipment(mixedIsAdvTank)).toEqual(['SRM-1']);

    // BLKAeroSpaceFighterFile.java:228 checks `t.getTechLevel() == TechConstants.T_CLAN_TW`:
    // Mixed (Clan Chassis) sets T_CLAN_TW -> prefix "Clan " -> resolves;
    // Mixed (Clan Chassis) Advanced sets T_CLAN_ADVANCED -> prefix "IS " -> fails.
    const mixedClanTwAsf = makeBlk('AeroSpaceFighter', {
      type: 'Mixed (Clan Chassis)',
      armor: [20, 20, 20, 20],
      blocks: { 'Nose Equipment': ['SRM-1'] },
    });
    expect(findFailedBlkEquipment(mixedClanTwAsf)).toEqual([]);

    const mixedClanAdvAsf = makeBlk('AeroSpaceFighter', {
      type: 'Mixed (Clan Chassis) Advanced',
      armor: [20, 20, 20, 20],
      blocks: { 'Nose Equipment': ['SRM-1'] },
    });
    expect(findFailedBlkEquipment(mixedClanAdvAsf)).toEqual(['SRM-1']);
  });

  it('treats Infantry as non-verifying for showFailedEquip (TestInfantry.java:176-307)', () => {
    const infDoc = makeBlk('Infantry', {
      type: 'IS Level 1',
      extraTags:
        '<Field Guns Equipment>\nISUnknownFieldGun9999\n</Field Guns Equipment>',
    });
    const evaluated = evaluateBlkFailedEquipment(infDoc);
    expect(evaluated.profile).toBeUndefined();
    expect(evaluated.verifierChecksFailedEquipment).toBe(false);
    expect(evaluated.failedEquipment).toEqual([]);
    expect(evaluated.errors).toEqual([]);
    expect(findFailedBlkEquipment(infDoc)).toEqual([]);
  });
});

describe('Java loader-specific MTF resolution (crits, nocrit, system slots, markers, ignore list)', () => {
  it('strips MTF crit decorators, skips system slots and markers, ignores Weapons summary, and checks nocrit', () => {
    const mtf = makeMinimalMtf({
      config: 'QuadVee',
      techBase: 'Mixed (Clan Chassis)',
      weapons: ['1 ISUnknownWeaponsSummaryOnly9999, Left Torso'],
      leftArm: [
        'Shoulder',
        'Upper Arm Actuator (ARMORED)',
        'Lower Arm Actuator',
        'Conversion Gear',
        'CLERMediumLaser (OMNIPOD)',
        'ISMediumLaser (T)',
        'ISMediumLaser (R)',
        'ISGaussRifle (SPLIT)',
        'ISVehicularGrenadeLauncher (FL)',
        'ISMediumLaser|ISSmallLaser',
        'IS Endo Steel',
        'IS Stealth',
      ],
      rightArm: [
        'Shoulder',
        'Upper Arm Actuator',
        'Landing Gear',
        'Avionics',
        'Cargo:SIZE:1.0',
      ],
      noCrit: ['CLCASE:RT', 'SmartRoboticControlSystem:None'],
    });
    expect(findFailedMtfEquipment(mtf)).toEqual([]);
  });

  it('rejects Conversion Gear on non-QuadVee mechs and rejects unknown crits and nocrit lines', () => {
    const mtf = makeMinimalMtf({
      config: 'Biped',
      techBase: 'Inner Sphere',
      leftTorso: [
        'Conversion Gear',
        'ISUnknownCritItem9999 (OMNIPOD)',
        'ISUnknownSplit9999|ISMediumLaser',
      ],
      noCrit: ['ISUnknownNoCrit9999:LT'],
    });
    expect(findFailedMtfEquipment(mtf)).toEqual([
      'Conversion Gear',
      'ISUnknownCritItem9999',
      'ISUnknownSplit9999',
      'ISUnknownNoCrit9999',
    ]);
  });

  it('applies exact case-sensitive Mek ignore list to Command Console, Dual Cockpit, Claw (THB), and CC Sensors', () => {
    const mtf = makeMinimalMtf({
      leftTorso: [
        'Claw (THB)',
        'CC Sensors',
        'Command Console',
        'Dual Cockpit',
      ],
      rightTorso: ['cc sensors', 'command console'],
    });
    const evaluated = evaluateMtfFailedEquipment(mtf);
    expect(evaluated.profile).toBe('mek');
    expect(evaluated.loaderFailedEquipment).toEqual([
      'Claw (THB)',
      'CC Sensors',
      'Command Console',
      'Dual Cockpit',
      'cc sensors',
      'command console',
    ]);
    expect(evaluated.ignoredFailedEquipment).toEqual([
      'Claw (THB)',
      'CC Sensors',
      'Command Console',
      'Dual Cockpit',
    ]);
    expect(evaluated.failedEquipment).toEqual([
      'cc sensors',
      'command console',
    ]);
    expect(evaluated.errors).toEqual([
      'Equipment that Failed to Load: cc sensors',
      'Equipment that Failed to Load: command console',
    ]);
  });

  it('does NOT apply tech-base qualification to nocrit lines (MtfFile.java:1231)', () => {
    // On a Clan Mek, "SRM-1" resolves in critical slots via EquipmentType.get("SRM-1", CLAN)
    // (MtfFile.java:1211 -> EquipmentType.java:881-887 tries "Clan SRM-1"), whereas
    // parseNoCritEquipment (MtfFile.java:1231) calls unqualified EquipmentType.get("SRM-1")
    // without techBase or prefix fallback, so "SRM-1" fails in nocrit:.
    const mtf = makeMinimalMtf({
      techBase: 'Clan',
      leftTorso: ['SRM-1'],
      noCrit: ['SRM-1:CT'],
    });
    expect(findFailedMtfEquipment(mtf)).toEqual(['SRM-1']);
  });
});

describe('pinned MegaMek native identity & AmmoType MunitionMutator close-miss checks', () => {
  it('accepts exact pinned MiscType & AmmoType native identities and valid MunitionMutator outputs', () => {
    const isMtf = makeMinimalMtf({
      techBase: 'Inner Sphere',
      leftTorso: [
        'Mek Null Signature System',
        'Mek Void Signature System',
        'MechSprayer',
        'Ejection Seat (Industrial Mech)',
        'MechanicalJumpBooster',
        'ISSuperCooledMyomer',
        'ISPrototypeJumpJet',
        'LAM Fuel Tank',
        'Ram Plate',
        'ChainDrapeCape',
        'ISFluidGun Ammo',
        'IS Ammo Nail/Rivet - Full',
      ],
      rightTorso: [
        'IS Ammo LRM-5 Narc-capable',
        'IS Ammo LRM-15 Narc-capable',
        'IS Ammo LRM-20 Narc-capable',
        'IS Ammo MML-3 LRM Artemis-capable',
        'IS Ammo MML-3 SRM Artemis-capable',
        'IS Ammo LRTorpedo-10 Artemis-capable',
        'IS Ammo LRTorpedo-15 Artemis-capable',
        'IS Ammo SRTorpedo-4 Artemis-capable',
        'ISEnhancedLRM10 Ammo Artemis-capable',
        'IS Ammo SC Mortar-4',
        'IS Ammo Thunderbolt-10 Narc-capable',
        'IS Ammo Extended LRM-10 Artemis-capable',
      ],
    });
    expect(findFailedMtfEquipment(isMtf)).toEqual([]);

    const clanMtf = makeMinimalMtf({
      techBase: 'Clan',
      leftTorso: [
        'Clan Ammo LRM-5 (Clan) Artemis-capable',
        'Clan Ammo LRM-5 (Clan) Artemis V-capable',
        'Clan Ammo LRM-5 (Clan) Narc-capable',
        'Clan Ammo LRM-15 (Clan) Narc-capable',
        'Clan Ammo LRM-20 (Clan) Narc-capable',
        'Clan Ammo SRM-2 (Clan) Artemis V-capable',
        'Clan Ammo SRM-2 (Clan) Narc-capable',
        'Clan Ammo SRM-4 (Clan) Narc-capable',
        'Clan Ammo SRM-6 (Clan) Artemis V-capable',
        'Clan Ammo SRM-6 (Clan) Narc-capable',
        'ClanImprovedLRM20Ammo (Clan) Artemis-capable',
        'CLArrowIVClusterAmmo',
      ],
      rightTorso: [
        'Clan Ammo LRTorpedo-5',
        'Clan Ammo LRTorpedo-10',
        'Clan Ammo LRTorpedo-15',
        'Clan Ammo SRTorpedo-2',
        'Clan Ammo SRTorpedo-4',
        'Clan Ammo SRTorpedo-6',
        'Clan Ammo LRTorpedo-15 Artemis-capable',
        'Clan Ammo LRTorpedo-15 (Clan) Artemis V-capable',
        'Clan Ammo SC Mortar-4',
        'Clan Ammo LRM-20 - (Clan) Narc-capable',
      ],
    });
    expect(findFailedMtfEquipment(clanMtf)).toEqual([]);
  });

  it('rejects A/B close misses: cross-tech mutators, wrong weapon families, invalid racks, and bogus misc variants', () => {
    const crossTechAndWrongFamily = [
      // Cross-tech capability mutators (AmmoType.java:3420-3672)
      'IS Ammo LRM-20 (Clan) Artemis-capable',
      'IS Ammo LRM-20 (Clan) Artemis V-capable',
      'IS Ammo LRM-20 Artemis V-capable',
      'IS Ammo LRM-20 (Clan) Narc-capable',
      'Clan Ammo LRM-20 Artemis-capable',
      'Clan Ammo SRM-6 Narc-capable',
      'Clan Ammo LRTorpedo-15 (Clan) Artemis-capable',
      // Disallowed weapon families
      'IS Ammo AC/10 Artemis-capable',
      'IS Ammo AC/10 Narc-capable',
      'IS Ammo LRTorpedo-10 Narc-capable',
      'IS Ammo SRTorpedo-4 Narc-capable',
      'Clan Ammo LRTorpedo-15 (Clan) Narc-capable',
      'IS Ammo Thunderbolt-10 Artemis-capable',
      'IS Ammo Extended LRM-10 Narc-capable',
      'Clan Ammo Streak SRM-6 (Clan) Artemis-capable',
      'IS Ammo MRM-20 Artemis-capable',
    ];

    const invalidRacksAndMutators = [
      'Clan Ammo SC Mortar-3',
      'Clan Ammo SC Mortar-6',
      'IS Ammo SC Mortar-6',
      'Clan Ammo LRTorpedo-25',
      'Clan Ammo SRTorpedo-8',
      // ProtoMech odd LRT/SRT racks are NOT in clanLrtAmmos/clanSrtAmmos (AmmoType.java:2934-2970)
      'Clan Ammo LRTorpedo-7 Artemis-capable',
      'Clan Ammo SRTorpedo-3 (Clan) Artemis V-capable',
      'IS Ammo MML-4 LRM Artemis-capable',
      'ISEnhancedLRM12 Ammo Artemis-capable',
      'ClanImprovedLRM12Ammo (Clan) Artemis-capable',
      // Davy Crockett-M is IS-only (AmmoType.java:3596 vs 3601-3615)
      'CLArrowIVDavy Crockett-MAmmo',
      'CLArrowIVBogusAmmo',
      'CLArrowIVClusterAmmo-999',
    ];

    const bogusMiscVariants = [
      'Mek Null Signature System 2',
      'Clan Null Signature System',
      'Mek Void Signature System-999',
      'ChainDrapeCloak',
      'ChainDrapeCape-999',
      'ISPrototypeJumpJet-2',
      'CLPrototypeJumpJet',
      'LAM Fuel Tank 2',
      'Ram Plate-2',
      'MechSprayer-2',
      'ISSuperCooledMyomer-2',
      'MechanicalJumpBooster-2',
      'Ejection Seat (Industrial Mech) 2',
      'IS Ammo Nail/Rivet - Quarter',
      'ISFluidGun Ammo-999',
    ];

    expect(
      findFailedMtfEquipment({
        techBase: 'MIXED',
        criticalSlots: {
          LEFT_TORSO: crossTechAndWrongFamily,
          RIGHT_TORSO: invalidRacksAndMutators,
          CENTER_TORSO: bogusMiscVariants,
        },
      }),
    ).toEqual([
      ...crossTechAndWrongFamily,
      ...invalidRacksAndMutators,
      ...bogusMiscVariants,
    ]);
  });
});

const PINNED_MM_DATA_DIR = 'E:/Projects/Personal/mm-data';
const PINNED_MM_DATA_SHA = '50f7efef0c9f775b0258f8283525ed4f906e1985';
const hasPinnedMmData = existsSync(PINNED_MM_DATA_DIR);

function readPinnedMmData(relPath: string): string {
  return execFileSync(
    'git',
    ['-C', PINNED_MM_DATA_DIR, 'show', `${PINNED_MM_DATA_SHA}:${relPath}`],
    { encoding: 'utf8' },
  );
}

const describePinned = hasPinnedMmData ? describe : describe.skip;

describePinned(
  'representative real pinned mm-data units and edited copies',
  () => {
    const realBlkCases: ReadonlyArray<{
      readonly label: string;
      readonly path: string;
      readonly expectedProfile: FailedEquipmentProfile | undefined;
      readonly injectTag: string;
      readonly supportsSlotless: boolean;
    }> = [
      {
        label: 'Tank with slotless CLCASE (Epona Pursuit Tank E)',
        path: 'data/mekfiles/vehicles/3060u/Epona Pursuit Tank E.blk',
        expectedProfile: 'tank',
        injectTag: 'Turret Equipment',
        supportsSlotless: true,
      },
      {
        label: 'VTOL (Ferret Light Scout VTOL)',
        path: 'data/mekfiles/vehicles/3039u/Ferret Light Scout VTOL.blk',
        expectedProfile: 'tank',
        injectTag: 'Front Equipment',
        supportsSlotless: true,
      },
      {
        label: 'SupportTank with unsupported-mass items (Buffel VII)',
        path: 'data/mekfiles/vehicles/3075 Support tanks/Buffel VII Engineering Support Vehicle (Cargo).blk',
        expectedProfile: 'tank',
        injectTag: 'Body Equipment',
        supportsSlotless: true,
      },
      {
        label:
          'SupportTank with Dumper & Basic Fire Control (Brunel Dump Truck AC20)',
        path: 'data/mekfiles/vehicles/Operation Klondike/Brunel Dump Truck AC20.blk',
        expectedProfile: 'tank',
        injectTag: 'Body Equipment',
        supportsSlotless: true,
      },
      {
        label: 'LargeSupportTank (Dromedary Water Transport)',
        path: 'data/mekfiles/vehicles/3075 Support tanks/Dromedary Water Transport.blk',
        expectedProfile: 'tank',
        injectTag: 'Body Equipment',
        supportsSlotless: true,
      },
      {
        label: 'SupportVTOL (Tonbo Superheavy Transport)',
        path: 'data/mekfiles/vehicles/3085u/Cutting Edge/Tonbo Superheavy Transport.blk',
        expectedProfile: 'tank',
        injectTag: 'Body Equipment',
        supportsSlotless: true,
      },
      {
        label: 'AeroSpaceFighter (Star Dagger S-2B)',
        path: 'data/mekfiles/fighters/FR 2765/Kurita/Star Dagger S-2B.blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: true,
      },
      {
        label: 'ConvFighter (Boeing Jump Bomber)',
        path: 'data/mekfiles/convfighter/3039u/Boeing Jump Bomber.blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: true,
      },
      {
        label: 'FixedWingSupport (Boomerang Spotter Plane)',
        path: 'data/mekfiles/convfighter/3039u/Boomerang Spotter Plane.blk',
        expectedProfile: 'tank',
        injectTag: 'Nose Equipment',
        supportsSlotless: true,
      },
      {
        label: 'SmallCraft (Dragonstar Assault Transport)',
        path: 'data/mekfiles/smallcraft/HBHK/Dragonstar Assault Transport (3060).blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: false,
      },
      {
        label: 'DropShip (Gaajian System Patrol Boat)',
        path: 'data/mekfiles/dropships/HBHK/Gaajian System Patrol Boat (3060).blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: false,
      },
      {
        label: 'JumpShip (Comitatus JumpShip)',
        path: 'data/mekfiles/jumpships/3057R/Clan/Comitatus JumpShip (2995).blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: false,
      },
      {
        label: 'WarShip (Aegis Heavy Cruiser 2843)',
        path: 'data/mekfiles/warship/3057/Clan/Aegis Heavy Cruiser (2843).blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: false,
      },
      {
        label: 'SpaceStation (Crucible Station)',
        path: 'data/mekfiles/spacestation/HB HL/Crucible Station.blk',
        expectedProfile: 'aero',
        injectTag: 'Nose Equipment',
        supportsSlotless: false,
      },
      {
        label: 'IS BattleArmor with slotless (Achileus BA)',
        path: 'data/mekfiles/battlearmor/3058Uu/Achileus BA (Sqd 4) [Laser].blk',
        expectedProfile: 'ba',
        injectTag: 'Squad Equipment',
        supportsSlotless: true,
      },
      {
        label:
          'Clan BattleArmor with Point Equipment (Elemental BA Headhunter)',
        path: 'data/mekfiles/battlearmor/3058Uu/Elemental BA (Headhunter) (Sqd4).blk',
        expectedProfile: 'ba',
        injectTag: 'Point Equipment',
        supportsSlotless: true,
      },
      {
        label: 'ProtoMek (Gorgon 6)',
        path: 'data/mekfiles/protomeks/3145/NTNU/Gorgon 6.blk',
        expectedProfile: 'protomek',
        injectTag: 'Torso Equipment',
        supportsSlotless: false,
      },
      {
        label: 'ProtoMek (Centaur 4)',
        path: 'data/mekfiles/protomeks/3060/Centaur 4.blk',
        expectedProfile: 'protomek',
        injectTag: 'Torso Equipment',
        supportsSlotless: false,
      },
      {
        label:
          'ProtoMek Quad (Basilisk ProtoMech (Quad) - ProtoQuadMeleeSystem)',
        path: 'data/mekfiles/protomeks/WoR/Basilisk ProtoMech (Quad).blk',
        expectedProfile: 'protomek',
        injectTag: 'Torso Equipment',
        supportsSlotless: false,
      },
      {
        label: 'Infantry (Foot Platoon AFFS)',
        path: 'data/mekfiles/infantry/AFFS/Foot Platoon (AFFS) (Flamer 3067+).blk',
        expectedProfile: undefined,
        injectTag: 'Field Guns Equipment',
        supportsSlotless: false,
      },
    ];

    it.each(realBlkCases)(
      'validates pinned BLK $label cleanly and catches unknown edits',
      ({ path, expectedProfile, injectTag, supportsSlotless }) => {
        const raw = readPinnedMmData(path);
        const doc = parseBlk(raw);
        const clean = evaluateBlkFailedEquipment(doc);
        expect(clean.profile).toBe(expectedProfile);
        expect(clean.failedEquipment).toEqual([]);
        expect(clean.errors).toEqual([]);

        if (expectedProfile === undefined) {
          return;
        }

        // Inject unknown equipment into a located block
        const editedLocated = raw.includes(`<${injectTag}>`)
          ? raw.replace(
              `<${injectTag}>`,
              `<${injectTag}>\nISUnknownProbeEquipment9999`,
            )
          : `${raw}\n<${injectTag}>\nISUnknownProbeEquipment9999\n</${injectTag}>\n`;
        const editedDoc = parseBlk(editedLocated);
        if (expectedProfile === 'protomek') {
          // BLKProtoMekFile.java:223-247 has no addFailedEquipment call by default.
          expect(findFailedBlkEquipment(editedDoc)).toEqual([]);
          // Strict opt-in passes clean canonical ProtoMek (incl. ProtoQuadMeleeSystem)
          // and catches unknown located edits.
          expect(
            findFailedBlkEquipment(doc, { respectProtoMekLoaderDrop: false }),
          ).toEqual([]);
          expect(
            findFailedBlkEquipment(editedDoc, {
              respectProtoMekLoaderDrop: false,
            }),
          ).toContain('ISUnknownProbeEquipment9999');
        } else {
          expect(findFailedBlkEquipment(editedDoc)).toContain(
            'ISUnknownProbeEquipment9999',
          );
        }

        // Inject unknown equipment into <slotless_equipment>
        const editedSlotless = raw.includes('<slotless_equipment>')
          ? raw.replace(
              '<slotless_equipment>',
              '<slotless_equipment>\nISUnknownSlotlessProbe9999',
            )
          : `${raw}\n<slotless_equipment>\nISUnknownSlotlessProbe9999\n</slotless_equipment>\n`;
        const slotlessFailed = findFailedBlkEquipment(parseBlk(editedSlotless));
        if (supportsSlotless) {
          expect(slotlessFailed).toContain('ISUnknownSlotlessProbe9999');
        } else {
          expect(slotlessFailed).not.toContain('ISUnknownSlotlessProbe9999');
        }
      },
    );

    const realMtfCases: ReadonlyArray<{
      readonly label: string;
      readonly path: string;
      readonly expectedCatalogGap?: readonly string[];
    }> = [
      {
        label: 'Atlas AS7-A',
        path: 'data/mekfiles/meks/3025 CCE/Assault/Atlas AS7-A.mtf',
      },
      {
        label: 'Black Hawk (Nova) U (nocrit:CLCASE:RT)',
        path: 'data/mekfiles/meks/3085u/ONN/Black Hawk (Nova) U.mtf',
      },
      {
        label: 'Revenant UBM-1A',
        path: 'data/mekfiles/meks/Jihad Final Reckoning/Revenant UBM-1A.mtf',
      },
      {
        label: 'Boreas A (QuadVee Conversion Gear)',
        path: 'data/mekfiles/meks/QuadVees/Boreas A.mtf',
      },
      {
        label: 'Screamer LAM SCR-1X-LAM (Landing Gear & Avionics)',
        path: 'data/mekfiles/meks/LAMS/Screamer LAM SCR-1X-LAM.mtf',
      },
      {
        label: 'Scarecrow UCU-F4 (Endo-Composite)',
        path: 'data/mekfiles/meks/3145/Davion/Scarecrow UCU-F4.mtf',
      },
      {
        label: 'Quickdraw QKD-8X (IS Stealth)',
        path: 'data/mekfiles/meks/XTRs/Corporations/Quickdraw QKD-8X.mtf',
      },
      {
        label: 'Awesome AWS-9Ma (:SIZE:)',
        path: 'data/mekfiles/meks/3050U/Awesome AWS-9Ma.mtf',
      },
      {
        label: 'UrbanMech LAM UM-A07 (LAM Fuel Tank)',
        path: 'data/mekfiles/meks/Force Packs/UrbanLAM/UrbanMech LAM UM-A07.mtf',
      },
      {
        label: 'Exterminator EXT-4C (Mek Null Signature System)',
        path: 'data/mekfiles/meks/3050U/Exterminator EXT-4C.mtf',
      },
      {
        label: 'Raptor II RPT-2X (Mek Void Signature System)',
        path: 'data/mekfiles/meks/3085u/Cutting Edge/Raptor II RPT-2X.mtf',
      },
      {
        label:
          'Diomede D-M3D-3 ConstructionMech (MechSprayer & Nail/Rivet Ammo)',
        path: 'data/mekfiles/meks/3085u/Cutting Edge/Diomede D-M3D-3 ConstructionMech.mtf',
      },
      {
        label: 'Flashfire FLS-P5 (ISFluidGun Ammo)',
        path: 'data/mekfiles/meks/3055U/Flashfire FLS-P5.mtf',
      },
      {
        label: 'Wasp WSP-1 (ISPrototypeJumpJet)',
        path: 'data/mekfiles/meks/XTRs/Primitives II/Wasp WSP-1.mtf',
      },
      {
        label: 'Emperor EMP-6X (ISSuperCooledMyomer)',
        path: 'data/mekfiles/meks/XTRs/RISC/Emperor EMP-6X.mtf',
      },
      {
        label: 'Fwltur FWL-3V SalvageMech (MechanicalJumpBooster)',
        path: 'data/mekfiles/meks/3085u/Cutting Edge/Fwltur FWL-3V SalvageMech.mtf',
      },
      {
        label: 'Arana MilitiaMech ARA-S-1 (Ejection Seat (Industrial Mech))',
        path: 'data/mekfiles/meks/ISP3/Arana MilitiaMech ARA-S-1.mtf',
      },
      {
        label: 'Rhino (Ram Plate)',
        path: 'data/mekfiles/meks/Turning Points/OTP Hanseatic Crusade/Rhino.mtf',
      },
      {
        label: 'UrbanKnight UM-DKX (ChainDrapeCape)',
        path: 'data/mekfiles/meks/Urbanfest/UrbanKnight UM-DKX.mtf',
      },
      {
        label: 'Antlion LK-3D (Clan Ammo SC Mortar-4)',
        path: 'data/mekfiles/meks/3145/Davion/Antlion LK-3D.mtf',
      },
      {
        label: 'Dragon II DRG-11R (CLArrowIVClusterAmmo)',
        path: 'data/mekfiles/meks/3145/Kurita/Dragon II DRG-11R.mtf',
      },
      {
        label: 'Fenris (Ice Ferret) C (Clan Ammo LRM-5 (Clan) Artemis-capable)',
        path: 'data/mekfiles/meks/3050U/Fenris (Ice Ferret) C.mtf',
      },
      {
        label: 'Loki (Hellbringer) A (Clan Ammo LRM-20 (Clan) Narc-capable)',
        path: 'data/mekfiles/meks/3050U/Loki (Hellbringer) A.mtf',
      },
      {
        label: 'Masakari (Warhawk) B (Clan Ammo SRM-6 (Clan) Narc-capable)',
        path: 'data/mekfiles/meks/3050U/Masakari (Warhawk) B.mtf',
      },
      {
        label: 'Mad Cat III 2 (Clan Ammo SRM-6 (Clan) Artemis V-capable)',
        path: 'data/mekfiles/meks/ProtoTypes/Mad Cat III 2.mtf',
      },
      {
        label: 'Orion ON1-M (IS Ammo LRM-20 Narc-capable)',
        path: 'data/mekfiles/meks/3050U/Orion ON1-M.mtf',
      },
      {
        label: 'Avatar AV1-OH (IS Ammo MML-3 LRM/SRM Artemis-capable)',
        path: 'data/mekfiles/meks/3058Uu/Avatar AV1-OH.mtf',
      },
      {
        label: 'Fenris (Ice Ferret) U (Clan Ammo LRTorpedo-5 & SRTorpedo-4)',
        path: 'data/mekfiles/meks/3085u/ONN/Fenris (Ice Ferret) U.mtf',
      },
      {
        label:
          'Mad Cat (Timber Wolf) U (Clan Ammo LRTorpedo-15 Artemis-capable)',
        path: 'data/mekfiles/meks/3085u/ONN/Mad Cat (Timber Wolf) U.mtf',
      },
      {
        label:
          'Vulture (Mad Dog) U (Clan Ammo LRTorpedo-15 (Clan) Artemis V-capable)',
        path: 'data/mekfiles/meks/3085u/ONN/Vulture (Mad Dog) U.mtf',
      },
      {
        label:
          'Avatar AV1-OU (IS Ammo SRTorpedo-4 & LRTorpedo-15 Artemis-capable)',
        path: 'data/mekfiles/meks/3085u/ONN/Avatar AV1-OU.mtf',
      },
      {
        label:
          'Excalibur EXC-B2b-EC (ClanImprovedLRM20Ammo (Clan) Artemis-capable)',
        path: 'data/mekfiles/meks/Golden Century/Excalibur EXC-B2b-EC.mtf',
      },
      {
        label: 'Griffin GRF-3N (ISEnhancedLRM10 Ammo Artemis-capable)',
        path: 'data/mekfiles/meks/Rec Guides ilClan/Vol 1/Griffin GRF-3N.mtf',
      },
    ];

    it.each(realMtfCases)(
      'validates pinned MTF $label cleanly and catches unknown crit/nocrit edits',
      ({ path, expectedCatalogGap }) => {
        const raw = readPinnedMmData(path);
        const parsed = parseMtf(raw);
        const clean = evaluateMtfFailedEquipment(parsed);
        expect(clean.profile).toBe('mek');
        expect(clean.failedEquipment).toEqual(expectedCatalogGap ?? []);

        // Replace an actual critical-slot -Empty- within the location's real slot count
        // (Head and Legs have 6 real slots; lines 7-12 in MTF files are unused padding).
        const lines = raw.split(/\r?\n/);
        const slotLimits: Readonly<Record<string, number>> = {
          'Left Arm:': 12,
          'Right Arm:': 12,
          'Left Torso:': 12,
          'Right Torso:': 12,
          'Center Torso:': 12,
          'Head:': 6,
          'Left Leg:': 6,
          'Right Leg:': 6,
          'Front Left Leg:': 6,
          'Front Right Leg:': 6,
          'Rear Left Leg:': 6,
          'Rear Right Leg:': 6,
        };
        let currentLimit = 0;
        let slotIndex = 0;
        let targetLineIndex = -1;
        let fallbackLineIndex = -1;
        for (let i = 0; i < lines.length; i++) {
          const trimmed = lines[i].trim();
          if (trimmed.endsWith(':')) {
            currentLimit = slotLimits[trimmed] ?? 0;
            slotIndex = 0;
            continue;
          }
          if (currentLimit > 0 && trimmed !== '' && !trimmed.startsWith('#')) {
            if (slotIndex < currentLimit) {
              if (trimmed === '-Empty-') {
                targetLineIndex = i;
                break;
              }
              if (
                fallbackLineIndex < 0 &&
                !trimmed.includes('Actuator') &&
                !/^(?:fusion engine|engine|life support|sensors|cockpit|gyro|shoulder|hip|landing gear|avionics|conversion gear)/i.test(
                  trimmed,
                )
              ) {
                fallbackLineIndex = i;
              }
            }
            slotIndex++;
          }
        }
        const replaceAt =
          targetLineIndex >= 0 ? targetLineIndex : fallbackLineIndex;
        expect(replaceAt).toBeGreaterThanOrEqual(0);
        lines[replaceAt] = 'ISUnknownProbeEquipment9999';
        const editedCrit = lines.join('\n');
        expect(findFailedMtfEquipment(parseMtf(editedCrit))).toContain(
          'ISUnknownProbeEquipment9999',
        );

        // Append unknown nocrit line
        const editedNoCrit = `${raw}\nnocrit:ISUnknownNoCritProbe9999:CT\n`;
        expect(findFailedMtfEquipment(parseMtf(editedNoCrit))).toContain(
          'ISUnknownNoCritProbe9999',
        );

        // Append Mek-ignored token vs case-variant token
        const editedIgnored = `${raw}\nnocrit:CC Sensors:HD\n`;
        expect(findFailedMtfEquipment(parseMtf(editedIgnored))).not.toContain(
          'CC Sensors',
        );
        const editedLower = `${raw}\nnocrit:cc sensors:HD\n`;
        expect(findFailedMtfEquipment(parseMtf(editedLower))).toContain(
          'cc sensors',
        );
      },
    );

    it('catches orphan bay ammo edited into real pinned WarShip Aegis Heavy Cruiser (2843)', () => {
      const raw = readPinnedMmData(
        'data/mekfiles/warship/3057/Clan/Aegis Heavy Cruiser (2843).blk',
      );
      const withOrphan = raw.replace(
        '<Nose Equipment>',
        '<Nose Equipment>\nClan Ammo LRM-20:24',
      );
      expect(findFailedBlkEquipment(parseBlk(withOrphan))).toEqual([
        'Clan Ammo LRM-20',
      ]);
    });

    it('ignores Weapons-summary-only unknown edit on real pinned Atlas AS7-A.mtf (MtfFile.java:1883-1885)', () => {
      const raw = readPinnedMmData(
        'data/mekfiles/meks/3025 CCE/Assault/Atlas AS7-A.mtf',
      );
      const edited = raw.replace(
        /Weapons:(\d+)/,
        (_m, count) =>
          `Weapons:${Number(count) + 1}\n1 ISUnknownWeaponsSummaryOnly9999, Left Torso`,
      );
      expect(findFailedMtfEquipment(parseMtf(edited))).toEqual([]);
    });

    it('rejects A/B close-miss edits injected into real pinned MTF files', () => {
      const orionRaw = readPinnedMmData(
        'data/mekfiles/meks/3050U/Orion ON1-M.mtf',
      );
      const orionCrossTech = orionRaw.replace(
        'IS Ammo LRM-20 Narc-capable',
        'IS Ammo LRM-20 (Clan) Narc-capable',
      );
      expect(findFailedMtfEquipment(parseMtf(orionCrossTech))).toEqual([
        'IS Ammo LRM-20 (Clan) Narc-capable',
      ]);

      const madCatURaw = readPinnedMmData(
        'data/mekfiles/meks/3085u/ONN/Mad Cat (Timber Wolf) U.mtf',
      );
      const madCatUWrongSuffix = madCatURaw.replace(
        'Clan Ammo LRTorpedo-15 Artemis-capable',
        'Clan Ammo LRTorpedo-15 (Clan) Artemis-capable',
      );
      expect(findFailedMtfEquipment(parseMtf(madCatUWrongSuffix))).toContain(
        'Clan Ammo LRTorpedo-15 (Clan) Artemis-capable',
      );
    });
  },
);
