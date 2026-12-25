/**
 * Handler Integration Tests
 *
 * Tests the full handler registration and parsing flow across all unit types.
 * Validates that all 13 handlers work correctly with the UnitTypeRegistry.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import aerospaceCapitalFixture from './fixtures/aerospace-capital-validity.json';
import nativeProtoMekFixture from './fixtures/native-protomek.json';
import personnelValidityFixture from './fixtures/personnel-validity.json';
import sourceLoadLegalityFixture from './fixtures/source-load-legality.json';
import supportValidityFixture from './fixtures/support-handler-validity.pinned-sources.json';
import vehicleLocationsFixture from './fixtures/vehicle-handler-locations.pinned-sources.json';

// ============================================================================
// Test Setup
// ============================================================================

export function createBaseDocument(
  unitType: string,
  mappedUnitType: UnitType,
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType,
    mappedUnitType,
    name: 'Test Unit',
    model: 'TU-1',
    year: 3050,
    type: 'IS Level 2',
    tonnage: 50,
    armor: [10, 10, 10, 10],
    equipmentByLocation: {},
    rawTags: {},
    ...overrides,
  };
}

export function createVehicleDocument(): IBlkDocument {
  return createBaseDocument('Tank', UnitType.VEHICLE, {
    name: 'Rommel',
    model: 'Tank',
    tonnage: 60,
    cruiseMP: 4,
    motionType: 'Tracked',
    armor: [40, 30, 30, 20, 30],
    equipmentByLocation: {
      'Turret Equipment': ['AC/20'],
    },
  });
}

export function createVTOLDocument(): IBlkDocument {
  return createBaseDocument('VTOL', UnitType.VTOL, {
    name: 'Yellow Jacket',
    model: 'Gunship',
    tonnage: 20,
    cruiseMP: 10,
    motionType: 'VTOL',
    armor: [16, 12, 12, 8, 2],
    equipmentByLocation: {
      'Chin Equipment': ['Machine Gun', 'Machine Gun'],
    },
  });
}

export function createSupportVehicleDocument(): IBlkDocument {
  return createBaseDocument('SupportTank', UnitType.SUPPORT_VEHICLE, {
    name: 'Cargo Truck',
    model: 'Standard',
    tonnage: 10,
    cruiseMP: 5,
    motionType: 'Wheeled',
    armor: [4, 4, 4, 4],
    rawTags: {
      bar: '5',
      cargo: '5',
    },
  });
}

export function createAerospaceDocument(): IBlkDocument {
  return createBaseDocument('Aero', UnitType.AEROSPACE, {
    name: 'Stuka',
    model: 'STU-K5',
    tonnage: 75,
    safeThrust: 5,
    fuel: 400,
    structuralIntegrity: 7,
    heatsinks: 15,
    armor: [80, 50, 50, 40],
    equipmentByLocation: {
      'Nose Equipment': ['Large Laser', 'Large Laser'],
      'Left Wing Equipment': ['Medium Laser'],
      'Right Wing Equipment': ['Medium Laser'],
    },
  });
}

export function createConventionalFighterDocument(): IBlkDocument {
  return createBaseDocument('ConvFighter', UnitType.CONVENTIONAL_FIGHTER, {
    name: 'Boomerang',
    model: 'Spotter',
    tonnage: 25,
    safeThrust: 8,
    fuel: 160,
    structuralIntegrity: 4,
    armor: [20, 16, 16, 10],
    rawTags: {
      bar: '6',
    },
  });
}

export function createSmallCraftDocument(): IBlkDocument {
  return createBaseDocument('SmallCraft', UnitType.SMALL_CRAFT, {
    name: 'K-1',
    model: 'Dropshuttle',
    tonnage: 150,
    safeThrust: 3,
    fuel: 400,
    structuralIntegrity: 6,
    armor: [60, 50, 50, 40],
    crew: 4,
    passengers: 20,
  });
}

export function createBattleArmorDocument(): IBlkDocument {
  // Pinned MegaMek 48fcb2f64a1b BLKBattleArmorFile.java:81-131:
  // Trooper Count (1-6), numeric weightclass (0-4), chassis, motion_type,
  // cruiseMP, optional jumpingMP, and single-element armor array.
  return createBaseDocument('BattleArmor', UnitType.BATTLE_ARMOR, {
    name: 'Elemental',
    model: '[Point]',
    tonnage: 5,
    type: 'Clan Level 2',
    chassis: 'biped',
    motionType: 'Jump',
    trooperCount: 5,
    weightClass: 3, // Heavy
    cruiseMP: 1,
    jumpingMP: 3,
    armor: [10],
    rawTags: {},
  });
}

export function createInfantryDocument(): IBlkDocument {
  return createBaseDocument('Infantry', UnitType.INFANTRY, {
    name: 'Foot Rifle Platoon',
    model: '(Standard)',
    tonnage: 0.1, // Infantry uses minimal tonnage
    motionType: 'Foot',
    squadSize: 7,
    squadn: 4,
    primary: 'Rifle',
    cruiseMP: 1,
    armor: [0],
    rawTags: {},
  });
}

export function createProtoMechDocument(): IBlkDocument {
  return createBaseDocument('ProtoMech', UnitType.PROTOMECH, {
    name: 'Centaur',
    model: 'Prime',
    tonnage: 5,
    type: 'Clan Level 2',
    cruiseMP: 5,
    jumpingMP: 4,
    armor: [3, 6, 2, 2, 4],
    equipmentByLocation: {
      'Torso Equipment': ['ER Small Laser'],
      'Main Gun Equipment': ['LRM 3'],
    },
    rawTags: {
      pointsize: '5',
    },
  });
}

export function createDropShipDocument(): IBlkDocument {
  return createBaseDocument('Dropship', UnitType.DROPSHIP, {
    name: 'Leopard',
    model: 'CV',
    tonnage: 3500,
    motionType: 'Aerodyne',
    safeThrust: 4,
    fuel: 2500,
    structuralIntegrity: 9,
    heatsinks: 100,
    armor: [200, 180, 170, 160], // DropShip: exactly four values
    crew: 14,
    passengers: 0,
    transporters: ['mechbay:4', 'asfbay:2'],
    equipmentByLocation: {
      'Nose Equipment': ['LRM 20', 'LRM 20'],
    },
  });
}

export function createWarShipDocument(): IBlkDocument {
  return createBaseDocument('Warship', UnitType.WARSHIP, {
    name: 'Congress',
    model: 'D-Class Frigate',
    tonnage: 760000,
    motionType: 'Spheroid',
    safeThrust: 3,
    fuel: 5000,
    structuralIntegrity: 50,
    heatsinks: 2000,
    armor: [500, 400, 400, 350, 350, 300],
    crew: 320,
    rawTags: {
      kfdrive: 'true',
      kfintegrity: '15',
    },
  });
}

export function createJumpShipDocument(): IBlkDocument {
  return createBaseDocument('Jumpship', UnitType.JUMPSHIP, {
    name: 'Invader',
    model: 'Class JumpShip',
    tonnage: 152000,
    safeThrust: 0,
    fuel: 1500,
    structuralIntegrity: 30,
    armor: [100, 80, 80, 60, 60, 50],
    crew: 28,
    rawTags: {
      kfdrive: 'true',
    },
    transporters: [...Array<string>(3).fill('dockingcollar')],
  });
}

export function createSpaceStationDocument(): IBlkDocument {
  return createBaseDocument('SpaceStation', UnitType.SPACE_STATION, {
    name: 'Olympus',
    model: 'Recharge Station',
    tonnage: 50000,
    safeThrust: 0,
    structuralIntegrity: 20,
    armor: [200, 150, 150, 100, 100, 80],
    crew: 120,
    passengers: 500,
    rawTags: {
      stationtype: 'recharge',
      grav_deck: '2',
    },
    transporters: [...Array<string>(4).fill('dockingcollar')],
  });
}

export const DOCUMENT_FACTORIES_BY_UNIT_TYPE: Partial<
  Record<UnitType, () => IBlkDocument>
> = {
  [UnitType.VEHICLE]: createVehicleDocument,
  [UnitType.VTOL]: createVTOLDocument,
  [UnitType.SUPPORT_VEHICLE]: createSupportVehicleDocument,
  [UnitType.AEROSPACE]: createAerospaceDocument,
  [UnitType.CONVENTIONAL_FIGHTER]: createConventionalFighterDocument,
  [UnitType.SMALL_CRAFT]: createSmallCraftDocument,
  [UnitType.BATTLE_ARMOR]: createBattleArmorDocument,
  [UnitType.INFANTRY]: createInfantryDocument,
  [UnitType.PROTOMECH]: createProtoMechDocument,
  [UnitType.DROPSHIP]: createDropShipDocument,
  [UnitType.WARSHIP]: createWarShipDocument,
  [UnitType.JUMPSHIP]: createJumpShipDocument,
  [UnitType.SPACE_STATION]: createSpaceStationDocument,
};

/**
 * Create a document for any unit type
 */
export function createDocumentForUnitType(unitType: UnitType): IBlkDocument {
  const createDocument = DOCUMENT_FACTORIES_BY_UNIT_TYPE[unitType];
  if (!createDocument) {
    throw new Error(`Missing synthetic document factory for ${unitType}`);
  }

  return createDocument();
}

// ============================================================================
// Pinned Native BLK Fixtures (Complete vs Unavailable)
// ============================================================================

interface PinnedBlkRow {
  readonly path: string;
  readonly content: string;
}

export interface NativeWeightFixtureCase {
  readonly label: string;
  readonly completeBlk: string;
  readonly unavailableBlk: string;
  readonly unavailablePattern: RegExp;
}

// Pinned mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985 tag set of
// data/mekfiles/convfighter/3039u/Boeing Jump Bomber.blk (fluff prose omitted).
const BOEING_JUMP_BOMBER_BLK = `<UnitType>
ConvFighter
</UnitType>
<Name>
Boeing Jump Bomber
</Name>
<Model>
</Model>
<year>
3037
</year>
<type>
IS Level 1
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
9
</SafeThrust>
<cockpit_type>
0
</cockpit_type>
<vstol>
1
</vstol>
<heatsinks>
10
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
320
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_rating>
0
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
7
3
3
3
</armor>
<Nose Equipment>
</Nose Equipment>
<tonnage>
20.0
</tonnage>
`;

const blkParser = new BlkParserService();

function findPinnedBlk(
  rows: readonly PinnedBlkRow[],
  pathFragment: string,
): string {
  const match = rows.find((row) => row.path.includes(pathFragment));
  if (!match) {
    throw new Error(`Missing pinned BLK fixture row: ${pathFragment}`);
  }
  return match.content;
}

function replaceOnce(
  source: string,
  search: string,
  replacement: string,
): string {
  if (!source.includes(search)) {
    throw new Error(`Expected BLK fragment not found: ${search}`);
  }
  return source.replace(search, replacement);
}

export const UNRESOLVED_COMBAT_VEHICLE_WEIGHT =
  /Combat vehicle handler weight is incomplete: resolved equipment masses unavailable \(Mount mount-\d+: unresolved or invalid equipment mass/;

export const NATIVE_WEIGHT_CASES_BY_UNIT_TYPE: Partial<
  Record<UnitType, NativeWeightFixtureCase>
> = (() => {
  const tankBlk = findPinnedBlk(
    vehicleLocationsFixture.rows,
    'Ranger Armored Fighting Vehicle VV22.blk',
  );
  const vtolBlk = findPinnedBlk(
    vehicleLocationsFixture.rows,
    'Donar Assault Helicopter (Close Support).blk',
  );
  const supportBlk = findPinnedBlk(supportValidityFixture.rows, 'Hoverpod.blk');
  const aerospaceBlk = findPinnedBlk(
    aerospaceCapitalFixture.rows,
    'Tomahawk THK-63-EC.blk',
  );
  const smallCraftBlk = findPinnedBlk(
    sourceLoadLegalityFixture.rows,
    'Escape Pod.blk',
  );
  const battleArmorBlk = findPinnedBlk(
    personnelValidityFixture.rows,
    'Achileus BA (Sqd 4) [David].blk',
  );
  const infantryBlk = findPinnedBlk(
    personnelValidityFixture.rows,
    'Clan Anti-Infantry Clan Jade Falcon Police.blk',
  );
  const protoMechBlk = findPinnedBlk(nativeProtoMekFixture, 'Svartalfa 3.blk');
  const dropShipBlk = findPinnedBlk(
    aerospaceCapitalFixture.rows,
    'M3 Drone CASPAR.blk',
  );
  const warShipBlk = findPinnedBlk(
    aerospaceCapitalFixture.rows,
    'Narukami Destroyer (Block I).blk',
  );
  const jumpShipBlk = findPinnedBlk(
    aerospaceCapitalFixture.rows,
    'Quetzalcoatl-Scout JumpShip.blk',
  );
  const spaceStationBlk = findPinnedBlk(
    aerospaceCapitalFixture.rows,
    'Factory Small (2300).blk',
  );

  return {
    [UnitType.VEHICLE]: {
      label: 'Ranger Armored Fighting Vehicle VV22.blk',
      completeBlk: tankBlk,
      unavailableBlk: replaceOnce(
        tankBlk,
        'ISERSmallLaser',
        'UnresolvedVehicleMount',
      ),
      unavailablePattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
    },
    [UnitType.VTOL]: {
      label: 'Donar Assault Helicopter (Close Support).blk',
      completeBlk: vtolBlk,
      unavailableBlk: replaceOnce(
        vtolBlk,
        'CLHeavyMediumLaser',
        'UnresolvedVTOLMount',
      ),
      unavailablePattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
    },
    [UnitType.SUPPORT_VEHICLE]: {
      label: 'Hoverpod.blk',
      completeBlk: supportBlk,
      unavailableBlk: replaceOnce(
        supportBlk,
        '</Body Equipment>',
        'UnresolvedSupportMount\n</Body Equipment>',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedSupportMount/,
    },
    [UnitType.AEROSPACE]: {
      label: 'Tomahawk THK-63-EC.blk',
      completeBlk: aerospaceBlk,
      unavailableBlk: replaceOnce(
        aerospaceBlk,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedAeroMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedAeroMount/,
    },
    [UnitType.CONVENTIONAL_FIGHTER]: {
      label: 'Boeing Jump Bomber.blk',
      completeBlk: BOEING_JUMP_BOMBER_BLK,
      unavailableBlk: replaceOnce(
        BOEING_JUMP_BOMBER_BLK,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedConvMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedConvMount/,
    },
    [UnitType.SMALL_CRAFT]: {
      label: 'Escape Pod.blk',
      completeBlk: smallCraftBlk,
      unavailableBlk: `${smallCraftBlk}\n<Nose Equipment>\nUnresolvedSmallCraftMount\n</Nose Equipment>\n`,
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedSmallCraftMount/,
    },
    [UnitType.BATTLE_ARMOR]: {
      label: 'Achileus BA (Sqd 4) [David].blk',
      completeBlk: battleArmorBlk,
      unavailableBlk: replaceOnce(
        battleArmorBlk,
        '<Squad Equipment>',
        '<Squad Equipment>\nUnresolvedBAMount:Body',
      ),
      unavailablePattern: /Construction weight unavailable:.*UnresolvedBAMount/,
    },
    [UnitType.INFANTRY]: {
      label: 'Clan Anti-Infantry Clan Jade Falcon Police.blk',
      completeBlk: infantryBlk,
      unavailableBlk: `${infantryBlk}\n<Field Guns Equipment>\nUnresolvedFieldGun\n</Field Guns Equipment>\n`,
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedFieldGun/,
    },
    [UnitType.PROTOMECH]: {
      label: 'Svartalfa 3.blk',
      completeBlk: protoMechBlk,
      unavailableBlk: replaceOnce(
        protoMechBlk,
        'CLMediumChemicalLaser',
        'UnresolvedProtoMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedProtoMount/,
    },
    [UnitType.DROPSHIP]: {
      label: 'M3 Drone CASPAR.blk',
      completeBlk: dropShipBlk,
      unavailableBlk: replaceOnce(
        dropShipBlk,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedDropShipMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedDropShipMount/,
    },
    [UnitType.WARSHIP]: {
      label: 'Narukami Destroyer (Block I).blk',
      completeBlk: warShipBlk,
      unavailableBlk: replaceOnce(
        warShipBlk,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedWarShipMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedWarShipMount/,
    },
    [UnitType.JUMPSHIP]: {
      label: 'Quetzalcoatl-Scout JumpShip.blk',
      completeBlk: jumpShipBlk,
      unavailableBlk: replaceOnce(
        jumpShipBlk,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedJumpShipMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedJumpShipMount/,
    },
    [UnitType.SPACE_STATION]: {
      label: 'Factory Small (2300).blk',
      completeBlk: spaceStationBlk,
      unavailableBlk: replaceOnce(
        spaceStationBlk,
        '<Nose Equipment>',
        '<Nose Equipment>\nUnresolvedStationMount',
      ),
      unavailablePattern:
        /Construction weight unavailable:.*UnresolvedStationMount/,
    },
  };
})();

export function parseNativeBlkDocument(blkContent: string): IBlkDocument {
  const parsed = blkParser.parse(blkContent);
  if (!parsed.success) {
    throw new Error(
      `Failed to parse native BLK fixture: ${parsed.error.errors.join('; ')}`,
    );
  }
  return parsed.data.document;
}
