/**
 * Capital (DropShip, JumpShip, WarShip, SpaceStation) and SmallCraft handler BV tests.
 *
 * Verifies raw BLK parsing -> handler.calculateBV() against:
 * - Pinned MegaMek Java totals (48fcb2f64a1b3f2d575707ce5653dad64927b587)
 * - Production canonical JSON BV (public/data/units/* -> calculateUnitBV)
 * - SmallCraft rear mounting & preserved physical arc context (BLKSmallCraftFile.java:237-281, AeroBVCalculator.java:152-159)
 * - Explicit rejection of incomplete/invalid inputs at the number-only handler boundary
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SmallCraftLocation } from '@/types/construction/UnitLocation';
import { CapitalArc } from '@/types/unit/CapitalShipInterfaces';
import { calculateAerospaceBVFromUnit } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { createDropShipHandler } from '../DropShipUnitHandler';
import { createJumpShipHandler } from '../JumpShipUnitHandler';
import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import { createSpaceStationHandler } from '../SpaceStationUnitHandler';
import { createWarShipHandler } from '../WarShipUnitHandler';

const blkParser = new BlkParserService();

function readProductionUnit(family: 'capital' | 'aerospace', fileName: string) {
  const filePath = path.join(
    process.cwd(),
    'public',
    'data',
    'units',
    family,
    fileName,
  );
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseBlkDocument(blkText: string) {
  const parsed = blkParser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

// Pinned mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985 raw BLK definitions
// (fluff omitted; all mechanical/equipment/armor tags verbatim).

const UNION_2708_BLK = `
<UnitType>
Dropship
</UnitType>
<Name>
Union
</Name>
<Model>
(2708)
</Model>
<year>
2708
</year>
<type>
IS Level 2
</type>
<motion_type>
Spheroid
</motion_type>
<transporters>
mekbay:4.0:2:-1::-1:0
mekbay:8.0:2:-1::-1:0
asfbay:2.0:2:3::-1:0
cargobay:74.5:2:4::-1:0
</transporters>
<SafeThrust>
3
</SafeThrust>
<heatsinks>
90
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
6450
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
41
</armor_type>
<armor>
180
180
180
104
</armor>
<Nose Equipment>
(B) PPC
(B) Autocannon/5
Autocannon/5
IS Ammo AC/5:20
(B) LRM 20
LRM 20
IS Ammo LRM-20:24
(B) Medium Laser
Medium Laser
</Nose Equipment>
<Left Side Equipment>
(B) PPC
(B) Autocannon/5
Autocannon/5
IS Ammo AC/5:40
(B) LRM 20
LRM 20
IS Ammo LRM-20:24
(B) Large Laser
Medium Laser
Medium Laser
(R) (B) Large Laser
(R) Medium Laser
(R) Medium Laser
</Left Side Equipment>
<Right Side Equipment>
(B) PPC
(B) Autocannon/5
Autocannon/5
IS Ammo AC/5:40
(B) LRM 20
LRM 20
IS Ammo LRM-20:24
(B) Large Laser
Medium Laser
Medium Laser
(R) (B) Large Laser
(R) Medium Laser
(R) Medium Laser
</Right Side Equipment>
<Aft Equipment>
(B) Large Laser
Medium Laser
Medium Laser
</Aft Equipment>
<Hull Equipment>
</Hull Equipment>
<structural_integrity>
11
</structural_integrity>
<tonnage>
3600.0
</tonnage>
<designtype>
1
</designtype>
<crew>
42
</crew>
<officers>
3
</officers>
<gunners>
6
</gunners>
<life_boat>
0
</life_boat>
<escape_pod>
7
</escape_pod>
`;

const COMITATUS_2995_BLK = `
<UnitType>
Jumpship
</UnitType>
<Name>
Comitatus JumpShip
</Name>
<Model>
(2995)
</Model>
<year>
2995
</year>
<type>
Clan Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<transporters>
battlearmorbay:5.0:1:1::-1:2
smallcraftbay:5.0:1:2::-1:0
dockingcollar
dockingcollar
dockingcollar
dockingcollar
cargobay:737.0:0:9::-1:0
</transporters>
<SafeThrust>
0
</SafeThrust>
<heatsinks>
122
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
1150
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
13
</armor_type>
<armor>
15
14
14
13
14
14
</armor>
<Nose Equipment>
(B) CLGaussRifle
Clan Gauss Ammo:32
(B) CLERPPC
(B) CLERLargeLaser
CLERLargeLaser
CLERMediumLaser
CLERMediumLaser
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
CLMediumPulseLaser
CLMediumPulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:144
</Nose Equipment>
<Left Front Side Equipment>
(B) CLUltraAC20
Clan Ultra AC/20 Ammo:25
(B) CLERLargeLaser
CLERMediumLaser
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:48
</Left Front Side Equipment>
<Right Front Side Equipment>
(B) CLUltraAC20
Clan Ultra AC/20 Ammo:25
(B) CLERLargeLaser
CLERMediumLaser
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:48
</Right Front Side Equipment>
<Aft Equipment>
(B) CLGaussRifle
Clan Gauss Ammo:32
(B) CLERPPC
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
CLMediumPulseLaser
CLMediumPulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:48
</Aft Equipment>
<Aft Left Side Equipment>
(B) CLERLargeLaser
CLERMediumLaser
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:48
</Aft Left Side Equipment>
<Aft Right Side Equipment>
(B) CLERLargeLaser
CLERMediumLaser
(B) CLLRM20
CLLRM20
Clan Ammo LRM-20 (Clan) Artemis-capable:24
CLArtemisIV
CLArtemisIV
(B) CLStreakSRM6
Clan Streak SRM 6 Ammo:15
(B) CLLargePulseLaser
(B) CLAntiMissileSystem
CLAntiMissileSystem
CLAMS Ammo:48
</Aft Right Side Equipment>
<Hull Equipment>
ISMobileHPG
</Hull Equipment>
<structural_integrity>
1
</structural_integrity>
<tonnage>
250000.0
</tonnage>
<crew>
100
</crew>
<officers>
8
</officers>
<gunners>
10
</gunners>
<life_boat>
4
</life_boat>
<escape_pod>
0
</escape_pod>
`;

const AEGIS_2843_BLK = `
<UnitType>
Warship
</UnitType>
<Name>
Aegis Heavy Cruiser
</Name>
<Model>
(2843)
</Model>
<year>
2843
</year>
<type>
Clan Level 3
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
2
</SafeThrust>
<heatsinks>
2046
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
2500
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
11
</armor_type>
<armor>
91
101
101
91
101
101
</armor>
<Nose Equipment>
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
</Nose Equipment>
<Left Front Side Equipment>
(B) Capital Missile Launcher (White Shark)
Capital Missile Launcher (White Shark)
Capital Missile Launcher (White Shark)
Ammo White Shark:30
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
</Left Front Side Equipment>
<Right Front Side Equipment>
(B) Capital Missile Launcher (White Shark)
Capital Missile Launcher (White Shark)
Capital Missile Launcher (White Shark)
Ammo White Shark:30
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
</Right Front Side Equipment>
<Aft Equipment>
(B) Naval Laser 45
Naval Laser 45
Naval Laser 45
Naval Laser 45
(B) Capital Missile Launcher (White Shark)
Capital Missile Launcher (White Shark)
Ammo White Shark:20
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
</Aft Equipment>
<Aft Left Side Equipment>
(B) Naval Laser 55
Naval Laser 55
Naval Laser 55
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Capital Missile Launcher (Barracuda)
Ammo Barracuda:10
</Aft Left Side Equipment>
<Aft Right Side Equipment>
(B) Naval Laser 55
Naval Laser 55
Naval Laser 55
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Capital Missile Launcher (Barracuda)
Ammo Barracuda:10
</Aft Right Side Equipment>
<Hull Equipment>
</Hull Equipment>
<Left Broadsides Equipment>
(B) Naval Laser 55
Naval Laser 55
Naval Laser 55
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Capital Missile Launcher (Barracuda)
Ammo Barracuda:10
</Left Broadsides Equipment>
<Right Broadsides Equipment>
(B) Naval Laser 55
Naval Laser 55
Naval Laser 55
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
(B) Naval Autocannon (NAC/35)
Naval Autocannon (NAC/35)
Ammo NAC/35:20
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Naval Autocannon (NAC/20)
Ammo NAC/20:30
(B) Capital Missile Launcher (Barracuda)
Ammo Barracuda:10
</Right Broadsides Equipment>
<structural_integrity>
75
</structural_integrity>
<tonnage>
750000.0
</tonnage>
<kf_core>
1
</kf_core>
<lithium-fusion>
1
</lithium-fusion>
<crew>
365
</crew>
`;

const CRUCIBLE_STATION_BLK = `
<UnitType>
SpaceStation
</UnitType>
<Name>
Crucible Station
</Name>
<Model>
</Model>
<year>
3065
</year>
<type>
IS Level 3
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
0
</SafeThrust>
<heatsinks>
150
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
1000
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
41
</armor_type>
<armor>
10
10
10
10
10
10
</armor>
<Nose Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:15
IS Ammo SRM-6:15
</Nose Equipment>
<Left Front Side Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:30
</Left Front Side Equipment>
<Right Front Side Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:30
</Right Front Side Equipment>
<Aft Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:15
IS Ammo SRM-6:15
</Aft Equipment>
<Aft Left Side Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:30
</Aft Left Side Equipment>
<Aft Right Side Equipment>
(B) ISERLargeLaser
ISERLargeLaser
ISERLargeLaser
(B) ISSmallPulseLaser
ISSmallPulseLaser
ISSmallPulseLaser
(B) SRM 6
SRM 6
IS Ammo SRM-6:30
</Aft Right Side Equipment>
<Hull Equipment>
</Hull Equipment>
<structural_integrity>
1
</structural_integrity>
<tonnage>
6000.0
</tonnage>
<crew>
337
</crew>
`;

const DRAGONSTAR_3060_BLK = `
<UnitType>
SmallCraft
</UnitType>
<Name>
Dragonstar Assault Transport
</Name>
<Model>
(3060)
</Model>
<year>
3060
</year>
<type>
IS Level 2
</type>
<motion_type>
Spheroid
</motion_type>
<SafeThrust>
5
</SafeThrust>
<heatsinks>
20
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
480
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
41
</armor_type>
<armor>
86
73
73
56
</armor>
<Nose Equipment>
ISLargePulseLaser
ISERMediumLaser
</Nose Equipment>
<Left Side Equipment>
ISMediumPulseLaser
</Left Side Equipment>
<Right Side Equipment>
ISMediumPulseLaser
</Right Side Equipment>
<Aft Equipment>
ISERMediumLaser
ISERMediumLaser
</Aft Equipment>
<Hull Equipment>
</Hull Equipment>
<structural_integrity>
6
</structural_integrity>
<tonnage>
150.0
</tonnage>
<crew>
22
</crew>
`;

const AQUARIUS_ESCORT_BLK = `
<UnitType>
SmallCraft
</UnitType>
<Name>
Aquarius Escort
</Name>
<Model>
</Model>
<year>
2515
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
4
</SafeThrust>
<heatsinks>
32
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
480
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
41
</armor_type>
<armor>
183
162
162
101
</armor>
<Nose Equipment>
Large Laser
Large Laser
</Nose Equipment>
<Left Side Equipment>
LRM 10
IS Ammo LRM-10
SRM 6
IS Ammo SRM-6
(R) Medium Laser
</Left Side Equipment>
<Right Side Equipment>
LRM 10
IS Ammo LRM-10
SRM 6
IS Ammo SRM-6
(R) Medium Laser
</Right Side Equipment>
<Aft Equipment>
Medium Laser
Medium Laser
</Aft Equipment>
<Hull Equipment>
</Hull Equipment>
<structural_integrity>
8
</structural_integrity>
<tonnage>
200.0
</tonnage>
<crew>
6
</crew>
`;

describe('Capital and SmallCraft handler BV parity against raw BLK, production BV, and pinned MegaMek', () => {
  it('DropShipUnitHandler matches pinned MegaMek Java (3972) and production JSON for Union (2708) including (R) (B) side bays', () => {
    const handler = createDropShipHandler();
    const parsed = handler.parse(parseBlkDocument(UNION_2708_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const productionBV = calculateUnitBV(
      readProductionUnit('capital', 'Union (2708).json'),
    );
    expect(productionBV).toBe(3972);
    expect(handler.calculateBV(parsed.data.unit)).toBe(3972);
    expect(handler.calculateBV(parsed.data.unit)).toBe(productionBV);

    // Control: removing (R) prefixes moves rear side lasers to front side arcs and changes BV.
    const forwardSideParsed = handler.parse(
      parseBlkDocument(UNION_2708_BLK.replace(/\(R\) /g, '')),
    );
    expect(forwardSideParsed.success).toBe(true);
    if (!forwardSideParsed.success) return;
    expect(handler.calculateBV(forwardSideParsed.data.unit)).not.toBe(3972);
  });

  it('DropShipUnitHandler resolves raw Artemis-capable ammo and :SIZE: misc equipment', () => {
    const handler = createDropShipHandler();
    const blk = UNION_2708_BLK.replace(
      'IS Ammo LRM-20:24',
      'IS Ammo LRM-20 Artemis-capable:24\nISArtemisIV\nISArtemisIV',
    ).replace(
      '<Hull Equipment>\n</Hull Equipment>',
      '<Hull Equipment>\nMASH Equipment:SIZE:1.0\n</Hull Equipment>',
    );
    const parsed = handler.parse(parseBlkDocument(blk));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const bvWithArtemis = handler.calculateBV(parsed.data.unit);
    expect(bvWithArtemis).toBeGreaterThan(3972);
  });

  it('JumpShipUnitHandler matches pinned MegaMek Java (5919) and production JSON for Comitatus JumpShip (2995)', () => {
    const handler = createJumpShipHandler();
    const parsed = handler.parse(parseBlkDocument(COMITATUS_2995_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const productionBV = calculateUnitBV(
      readProductionUnit('capital', 'Comitatus JumpShip (2995).json'),
    );
    expect(productionBV).toBe(5919);
    expect(handler.calculateBV(parsed.data.unit)).toBe(5919);
    expect(handler.calculateBV(parsed.data.unit)).toBe(productionBV);
  });

  it('WarShipUnitHandler matches pinned MegaMek Java (187814) and production JSON for Aegis Heavy Cruiser (2843)', () => {
    const handler = createWarShipHandler();
    const parsed = handler.parse(parseBlkDocument(AEGIS_2843_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const productionBV = calculateUnitBV(
      readProductionUnit('capital', 'Aegis Heavy Cruiser (2843).json'),
    );
    expect(productionBV).toBe(187814);
    expect(handler.calculateBV(parsed.data.unit)).toBe(187814);
    expect(handler.calculateBV(parsed.data.unit)).toBe(productionBV);
  });

  it('SpaceStationUnitHandler matches pinned MegaMek Java (2004) and production JSON for Crucible Station', () => {
    const handler = createSpaceStationHandler();
    const parsed = handler.parse(parseBlkDocument(CRUCIBLE_STATION_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const productionBV = calculateUnitBV(
      readProductionUnit('capital', 'Crucible Station.json'),
    );
    expect(productionBV).toBe(2004);
    expect(handler.calculateBV(parsed.data.unit)).toBe(2004);
    expect(handler.calculateBV(parsed.data.unit)).toBe(productionBV);
  });

  it('SmallCraftUnitHandler matches pinned MegaMek Java (1175) and production JSON for Dragonstar Assault Transport (3060)', () => {
    const handler = createSmallCraftHandler();
    const parsed = handler.parse(parseBlkDocument(DRAGONSTAR_3060_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const productionBV = calculateUnitBV(
      readProductionUnit(
        'aerospace',
        'Dragonstar Assault Transport (3060).json',
      ),
    );
    expect(productionBV).toBe(1175);
    expect(handler.calculateBV(parsed.data.unit)).toBe(1175);
    expect(handler.calculateBV(parsed.data.unit)).toBe(productionBV);
  });

  it('SmallCraftUnitHandler resolves (R) rear mounts and preserves physical side arc context on Aquarius Escort (2233)', () => {
    const handler = createSmallCraftHandler();
    const parsed = handler.parse(parseBlkDocument(AQUARIUS_ESCORT_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const unit = parsed.data.unit;
    const productionBV = calculateUnitBV(
      readProductionUnit('aerospace', 'Aquarius Escort.json'),
    );
    expect(productionBV).toBe(2233);
    expect(handler.calculateBV(unit)).toBe(2233);
    expect(calculateAerospaceBVFromUnit(unit).final).toBe(2233);

    // Physical arc context stays Left Side / Right Side (not rewritten to Aft).
    const rearSideMounts = unit.equipment.filter(
      (m) =>
        (m.location === SmallCraftLocation.LEFT_SIDE ||
          m.location === SmallCraftLocation.RIGHT_SIDE) &&
        (m as { readonly isRearMounted?: boolean }).isRearMounted === true,
    );
    expect(rearSideMounts).toHaveLength(2);
    expect(rearSideMounts.map((m) => m.location)).toEqual([
      SmallCraftLocation.LEFT_SIDE,
      SmallCraftLocation.RIGHT_SIDE,
    ]);
    expect(rearSideMounts.every((m) => m.equipmentId === 'Medium Laser')).toBe(
      true,
    );
  });

  it('SmallCraftUnitHandler preserves physical side location so Artemis IV links to a rear-mounted side launcher', () => {
    const handler = createSmallCraftHandler();
    const baseBlk = `
<UnitType>
SmallCraft
</UnitType>
<Name>
Test Escort
</Name>
<Model>
A
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
4
</SafeThrust>
<heatsinks>
20
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
400
</fuel>
<armor_type>
41
</armor_type>
<armor>
40
40
40
40
</armor>
<Nose Equipment>
Large Laser
Large Laser
</Nose Equipment>
<Left Side Equipment>
(R) LRM 10
</Left Side Equipment>
<structural_integrity>
6
</structural_integrity>
<tonnage>
150.0
</tonnage>
<crew>
4
</crew>
`;
    const withArtemisBlk = baseBlk.replace(
      '(R) LRM 10',
      '(R) LRM 10\nISArtemisIV',
    );
    const forwardWithArtemisBlk = withArtemisBlk.replace(
      '(R) LRM 10',
      'LRM 10',
    );
    const baseParsed = handler.parse(parseBlkDocument(baseBlk));
    const artemisParsed = handler.parse(parseBlkDocument(withArtemisBlk));
    const forwardArtemisParsed = handler.parse(
      parseBlkDocument(forwardWithArtemisBlk),
    );
    expect(baseParsed.success).toBe(true);
    expect(artemisParsed.success).toBe(true);
    expect(forwardArtemisParsed.success).toBe(true);
    if (
      !baseParsed.success ||
      !artemisParsed.success ||
      !forwardArtemisParsed.success
    )
      return;

    const rearBaseBV = handler.calculateBV(baseParsed.data.unit);
    const rearArtemisBV = handler.calculateBV(artemisParsed.data.unit);
    const forwardArtemisBV = handler.calculateBV(
      forwardArtemisParsed.data.unit,
    );
    // Artemis IV must link to (R) LRM 10 in Left Side (+20% weapon BV),
    // while (R) still halves the linked launcher in the rear firing arc.
    expect(rearArtemisBV).toBeGreaterThan(rearBaseBV);
    expect(rearArtemisBV).toBeLessThan(forwardArtemisBV);
  });

  it('SmallCraftUnitHandler ignores illegal rear mounting on Hull (BLKSmallCraftFile.java:273-281)', () => {
    const handler = createSmallCraftHandler();
    const hullNormalBlk = DRAGONSTAR_3060_BLK.replace(
      '<Hull Equipment>\n</Hull Equipment>',
      '<Hull Equipment>\nMedium Laser\n</Hull Equipment>',
    );
    const hullRearBlk = DRAGONSTAR_3060_BLK.replace(
      '<Hull Equipment>\n</Hull Equipment>',
      '<Hull Equipment>\n(R) Medium Laser\n</Hull Equipment>',
    );
    const normalParsed = handler.parse(parseBlkDocument(hullNormalBlk));
    const rearParsed = handler.parse(parseBlkDocument(hullRearBlk));
    expect(normalParsed.success).toBe(true);
    expect(rearParsed.success).toBe(true);
    if (!normalParsed.success || !rearParsed.success) return;

    const hullMount = rearParsed.data.unit.equipment.find(
      (m) => m.location === SmallCraftLocation.HULL,
    ) as { readonly isRearMounted?: boolean } | undefined;
    expect(hullMount?.isRearMounted).toBeFalsy();
    expect(handler.calculateBV(rearParsed.data.unit)).toBe(
      handler.calculateBV(normalParsed.data.unit),
    );
  });

  it('SmallCraftUnitHandler resolves raw (R) / r- prefixes even on manually constructed ISmallCraft units', () => {
    const handler = createSmallCraftHandler();
    const parsed = handler.parse(parseBlkDocument(AQUARIUS_ESCORT_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const manualUnit = {
      ...parsed.data.unit,
      equipment: parsed.data.unit.equipment.map((m) =>
        (m as { readonly isRearMounted?: boolean }).isRearMounted
          ? {
              id: m.id,
              equipmentId: `(R) ${m.equipmentId}`,
              name: `(R) ${m.name}`,
              location: m.location,
            }
          : m,
      ),
    };
    expect(handler.calculateBV(manualUnit)).toBe(2233);
  });
});

describe('Invalid controls: reject incomplete results at number-only handler boundary', () => {
  it.each([
    ['DropShip', () => createDropShipHandler(), UNION_2708_BLK],
    ['JumpShip', () => createJumpShipHandler(), COMITATUS_2995_BLK],
    ['WarShip', () => createWarShipHandler(), AEGIS_2843_BLK],
    ['SpaceStation', () => createSpaceStationHandler(), CRUCIBLE_STATION_BLK],
  ] as const)(
    '%s rejects unresolved equipment instead of returning defensive-only estimate or stale bv',
    (_label, makeHandler, blk) => {
      const handler = makeHandler();
      const parsed = handler.parse(parseBlkDocument(blk));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const broken = {
        ...parsed.data.unit,
        bv: 99999,
        equipment: [
          ...parsed.data.unit.equipment,
          {
            id: 'mount-bad',
            equipmentId: 'Unobtanium Death Ray',
            name: 'Unobtanium Death Ray',
            arc: CapitalArc.NOSE,
            isCapital: false,
          },
        ],
      };
      expect(() => handler.calculateBV(broken as never)).toThrow(
        /incomplete.*Unresolved equipment identity/i,
      );
    },
  );

  it.each([
    ['DropShip', () => createDropShipHandler(), UNION_2708_BLK],
    ['JumpShip', () => createJumpShipHandler(), COMITATUS_2995_BLK],
    ['WarShip', () => createWarShipHandler(), AEGIS_2843_BLK],
    ['SpaceStation', () => createSpaceStationHandler(), CRUCIBLE_STATION_BLK],
  ] as const)(
    '%s rejects offensive weapon mounted in Hull',
    (_label, makeHandler, blk) => {
      const handler = makeHandler();
      const parsed = handler.parse(parseBlkDocument(blk));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const broken = {
        ...parsed.data.unit,
        equipment: [
          ...parsed.data.unit.equipment,
          {
            id: 'mount-hull-weapon',
            equipmentId: 'Medium Laser',
            name: 'Medium Laser',
            arc: CapitalArc.HULL,
            isCapital: false,
          },
        ],
      };
      expect(() => handler.calculateBV(broken as never)).toThrow(
        /incomplete.*Unsupported firing arc/i,
      );
    },
  );

  it.each([
    ['DropShip', () => createDropShipHandler(), UNION_2708_BLK],
    ['JumpShip', () => createJumpShipHandler(), COMITATUS_2995_BLK],
    ['SpaceStation', () => createSpaceStationHandler(), CRUCIBLE_STATION_BLK],
  ] as const)(
    '%s rejects WarShip broadside weapon arc on non-WarShip',
    (_label, makeHandler, blk) => {
      const handler = makeHandler();
      const parsed = handler.parse(parseBlkDocument(blk));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const broken = {
        ...parsed.data.unit,
        equipment: [
          ...parsed.data.unit.equipment,
          {
            id: 'mount-lbs',
            equipmentId: 'Medium Laser',
            name: 'Medium Laser',
            arc: CapitalArc.LEFT_BROADSIDE,
            isCapital: false,
          },
        ],
      };
      expect(() => handler.calculateBV(broken as never)).toThrow(
        /incomplete.*Unsupported firing arc/i,
      );
    },
  );

  it('DropShip rejects invalid heat sink count, unsupported heat sink type, negative thrust, and unmatched weapon links', () => {
    const handler = createDropShipHandler();
    const parsed = handler.parse(parseBlkDocument(UNION_2708_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const base = parsed.data.unit;

    expect(() => handler.calculateBV({ ...base, heatSinks: -1 })).toThrow(
      /heat sink count/i,
    );
    expect(() => handler.calculateBV({ ...base, heatSinkType: 7 })).toThrow(
      /heat sink type/i,
    );
    expect(() =>
      handler.calculateBV({
        ...base,
        movement: { safeThrust: 3, maxThrust: -1 },
      }),
    ).toThrow(/maximum thrust/i);
    expect(() =>
      handler.calculateBV({ ...base, structuralIntegrity: -1 }),
    ).toThrow(/structural integrity|SI/i);
    expect(() =>
      handler.calculateBV({
        ...base,
        equipment: [
          {
            id: 'mount-orphan-artemis',
            equipmentId: 'ISArtemisIV',
            name: 'ISArtemisIV',
            arc: CapitalArc.NOSE,
            isCapital: false,
          },
        ],
      }),
    ).toThrow(/Unmatched native weapon link/i);
    expect(() =>
      handler.calculateBV({
        ...base,
        equipment: [
          {
            id: 'mount-bad-ammo',
            equipmentId: 'IS Ammo LRM-20',
            name: 'IS Ammo LRM-20',
            arc: CapitalArc.NOSE,
            isCapital: false,
          },
        ],
      }),
    ).toThrow(/ammo/i);
  });

  it('SmallCraft rejects unrecognized BLK equipment location blocks on parse and invalid arc/numeric facts on calculateBV', () => {
    const handler = createSmallCraftHandler();
    const badBlockBlk = DRAGONSTAR_3060_BLK.replace(
      '<Hull Equipment>\n</Hull Equipment>',
      '<Left Broadsides Equipment>\nMedium Laser\n</Left Broadsides Equipment>',
    );
    const badParse = handler.parse(parseBlkDocument(badBlockBlk));
    expect(badParse.success).toBe(false);
    if (!badParse.success) {
      expect(badParse.error.errors.join('\n')).toMatch(
        /Unrecognized equipment location/i,
      );
    }

    const parsed = handler.parse(parseBlkDocument(DRAGONSTAR_3060_BLK));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const base = parsed.data.unit;

    const stale = { ...base, bv: 88888 };
    expect(() =>
      handler.calculateBV({
        ...stale,
        equipment: [
          ...base.equipment,
          {
            id: 'mount-bad-arc',
            equipmentId: 'Medium Laser',
            name: 'Medium Laser',
            location: 'Left Broadsides',
          },
        ],
      }),
    ).toThrow(/arc|location/i);

    expect(() => handler.calculateBV({ ...base, heatSinkType: 9 })).toThrow(
      /heat sink type/i,
    );

    expect(() => handler.calculateBV({ ...base, heatSinks: -2 })).toThrow(
      /heat sink/i,
    );

    expect(() =>
      handler.calculateBV({
        ...base,
        movement: { safeThrust: -1, maxThrust: 0 },
      }),
    ).toThrow(/thrust/i);
  });
});
