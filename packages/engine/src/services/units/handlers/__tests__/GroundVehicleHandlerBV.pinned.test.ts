/**
 * Ground Vehicle Handler BV Single-Owner & Pinned-MegaMek Parity Tests
 *
 * Verifies that `VehicleUnitHandler`, `VTOLUnitHandler`, and
 * `SupportVehicleUnitHandler` delegate BV exclusively to
 * `calculateVehicleBVFromUnit` (no local guess formulas), honor pinned MegaMek
 * BAR and patchwork armor rules, preserve sparse synthetic mock compatibility,
 * and fail closed whenever required BV data is missing or invalid.
 *
 * Pinned reference authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `loaders/BLKFile.java:484-532` (`loadSVArmor`)
 *   - `loaders/BLKTankFile.java:284-314` (`setupArmorTypeAndTechLevel`)
 *   - `loaders/BLKVTOLFile.java:141-159` (VTOL patchwork armor loading)
 *   - `units/SupportTank.java:61-81`, `SupportVTOL.java:58-78`, `LargeSupportTank.java:59`
 *   - `units/Entity.java:15450-15453` (`getBARRating` default 10)
 *   - `equipment/ArmorType.java:92-94,231,687-689,1850-2057` (`getBAR`, `svArmor`)
 *   - `battleValue/BVCalculator.java:359-445,1489-1510` (`processArmor`, `armorMultiplier`)
 *   - `battleValue/CombatVehicleBVCalculator.java:84-160`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { calculateVehicleBVFromUnit } from '@/utils/construction/vehicle/vehicleBVAdapter';

import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';
import { createMockBlkDocument as createSparseSupportDoc } from './SupportVehicleUnitHandler.test-helpers';

const blkParser = new BlkParserService();

function parseBlkText(blkText: string) {
  const parsed = blkParser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function makeBlk(fields: Readonly<Record<string, string | undefined>>): string {
  return Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

async function importAndCalculateBV(blkText: string): Promise<number> {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      [imported.error.message, ...(imported.error.validationErrors ?? [])].join(
        '\n',
      ),
    );
  }
  const bv = calculateUnitBV(imported.data.definition);
  if (bv === undefined) {
    throw new Error('calculateUnitBV returned undefined');
  }
  return bv;
}

// ============================================================================
// Pinned mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985 BLK fixtures
// ============================================================================

/** data/mekfiles/vehicles/3060u/Mars Assault Vehicle (XL).blk */
const MARS_ASSAULT_XL_BLK = `<UnitType>
Tank
</UnitType>
<Name>
Mars Assault Vehicle
</Name>
<Model>
(XL)
</Model>
<year>
3061
</year>
<type>
Clan Level 3
</type>
<motion_type>
Tracked
</motion_type>
<cruiseMP>
3
</cruiseMP>
<engine_type>
2
</engine_type>
<armor_type>
1
</armor_type>
<armor_tech_rating>
0
</armor_tech_rating>
<armor_tech_level>
6
</armor_tech_level>
<armor>
48
42
42
34
45
</armor>
<Body Equipment>
Clan Gauss Ammo
Clan Gauss Ammo
Clan Streak SRM 6 Ammo
Clan Streak SRM 6 Ammo
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan LB 10-X Cluster Ammo
Clan LB 10-X AC Ammo
CLECMSuite
CLCASE
</Body Equipment>
<Front Equipment>
CLLBXAC10
CLLRM15
CLArtemisIV
CLLRM15
CLArtemisIV
CLLRM15
CLArtemisIV
</Front Equipment>
<Right Equipment>
CLStreakSRM6
</Right Equipment>
<Left Equipment>
CLStreakSRM6
</Left Equipment>
<Rear Equipment>
</Rear Equipment>
<Turret Equipment>
CLERLargeLaser
CLGaussRifle
</Turret Equipment>
<tonnage>
100.0
</tonnage>`;

/** data/mekfiles/vehicles/Rec Guides ilClan/Vol 30/Onuris Attack VTOL B.blk */
const ONURIS_ATTACK_VTOL_B_BLK = `<UnitType>
VTOL
</UnitType>
<Name>
Onuris Attack VTOL
</Name>
<Model>
B
</Model>
<year>
3145
</year>
<type>
Clan Level 3
</type>
<motion_type>
VTOL
</motion_type>
<transporters>
BattleArmorHandles - troopers:-1
</transporters>
<cruiseMP>
8
</cruiseMP>
<engine_type>
2
</engine_type>
<armor_type>
3
</armor_type>
<armor_tech_rating>
0
</armor_tech_rating>
<armor_tech_level>
6
</armor_tech_level>
<omni>
1
</omni>
<armor>
31
20
20
15
2
</armor>
<Body Equipment>
ISVTOLJetBooster
Clan Ammo LRM-20:OMNI
Clan Ammo LRM-20:OMNI
Clan Ammo LRM-20:OMNI
Clan Ammo LRM-20:OMNI
</Body Equipment>
<Front Equipment>
CLLRM20:OMNI
CLLRM20:OMNI
</Front Equipment>
<Right Equipment>
</Right Equipment>
<Left Equipment>
</Left Equipment>
<Rear Equipment>
</Rear Equipment>
<Rotor Equipment>
</Rotor Equipment>
<tonnage>
30.0
</tonnage>`;

/** data/mekfiles/vehicles/ProtoTypes/Nishikigoi Support Aircraft Koi.blk */
const NISHIKIGOI_KOI_BLK = `<UnitType>
LargeSupportTank
</UnitType>
<Name>
Nishikigoi Support Aircraft
</Name>
<Model>
Koi
</Model>
<year>
3079
</year>
<type>
IS Level 3
</type>
<motion_type>
WiGE
</motion_type>
<transporters>
cargobay:52.5:1:1::-1:0
</transporters>
<cruiseMP>
5
</cruiseMP>
<engine_type>
0
</engine_type>
<armor_type>
51
</armor_type>
<armor_tech_rating>
4
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
18
18
18
18
18
16
18
</armor>
<Body Equipment>
AmphibiousChassis
Armored Chassis
Advanced Fire Control
Supercharger
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
IS Ammo Thunderbolt-10
ISAMS Ammo
Communications Equipment:SIZE:8.0
</Body Equipment>
<Front Equipment>
</Front Equipment>
<Front Right Equipment>
</Front Right Equipment>
<Front Left Equipment>
</Front Left Equipment>
<Rear Right Equipment>
ISAntiMissileSystem
</Rear Right Equipment>
<Rear Left Equipment>
ISAntiMissileSystem
</Rear Left Equipment>
<Rear Equipment>
</Rear Equipment>
<Turret Equipment>
Thunderbolt 10
Thunderbolt 10
Thunderbolt 10
Thunderbolt 10
</Turret Equipment>
<barrating>
10
</barrating>
<structural_tech_rating>
4
</structural_tech_rating>
<engine_tech_rating>
4
</engine_tech_rating>
<tonnage>
240.0
</tonnage>
<fuel>
0.0
</fuel>`;

/** data/mekfiles/vehicles/3085u/Cutting Edge/Tonbo Superheavy Transport.blk */
const TONBO_SUPPORT_VTOL_BLK = `<UnitType>
SupportVTOL
</UnitType>
<Name>
Tonbo Superheavy Transport
</Name>
<Model>
</Model>
<year>
3059
</year>
<type>
IS Level 2
</type>
<motion_type>
VTOL
</motion_type>
<transporters>
troopspace:12.0
</transporters>
<cruiseMP>
6
</cruiseMP>
<engine_type>
0
</engine_type>
<armor_type>
48
</armor_type>
<armor_tech_rating>
4
</armor_tech_rating>
<armor_tech_level>
1
</armor_tech_level>
<armor>
18
15
15
10
2
</armor>
<Body Equipment>
Lift Hoist/Arresting Hoist
Lift Hoist/Arresting Hoist
Lift Hoist/Arresting Hoist
Lift Hoist/Arresting Hoist
Communications Equipment:SIZE:7.0
</Body Equipment>
<Front Equipment>
Searchlight
</Front Equipment>
<Right Equipment>
</Right Equipment>
<Left Equipment>
</Left Equipment>
<Rear Equipment>
Searchlight
</Rear Equipment>
<Rotor Equipment>
</Rotor Equipment>
<barrating>
7
</barrating>
<structural_tech_rating>
4
</structural_tech_rating>
<engine_tech_rating>
4
</engine_tech_rating>
<tonnage>
56.0
</tonnage>
<fuel>
0.0
</fuel>`;

/** data/mekfiles/vehicles/3075 Support tanks/HMRV (Hazardous Materials Recovery Vehicle) Salvage Bed.blk */
const HMRV_SALVAGE_BED_BLK = `<UnitType>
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
<Rear Right Equipment>
</Rear Right Equipment>
<Rear Left Equipment>
</Rear Left Equipment>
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
</fuel>`;

/** data/mekfiles/vehicles/Era Digests/Age of War/Estevez MBT.blk */
const ESTEVEZ_MBT_BLK = `<UnitType>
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
<Front Equipment>
</Front Equipment>
<Right Equipment>
ISVehicularGrenadeLauncher
</Right Equipment>
<Left Equipment>
ISVehicularGrenadeLauncher
</Left Equipment>
<Rear Equipment>
</Rear Equipment>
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
</fuel>
<fuelType>
PETROCHEMICALS
</fuelType>`;

// ============================================================================
// Tests
// ============================================================================

describe('Ground vehicle handlers delegate BV to calculateVehicleBVFromUnit', () => {
  const vehicleHandler = createVehicleHandler();
  const vtolHandler = createVTOLHandler();
  const supportHandler = createSupportVehicleHandler();

  describe('real pinned mm-data BLKs match importBLKDefinition -> calculateUnitBV', () => {
    it('VehicleUnitHandler computes real BV for Mars Assault Vehicle (XL) (2520, not stub 633)', async () => {
      const parsed = vehicleHandler.parse(parseBlkText(MARS_ASSAULT_XL_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(MARS_ASSAULT_XL_BLK);
      expect(expected).toBe(2520);
      expect(vehicleHandler.calculateBV(parsed.data.unit)).toBe(expected);
      expect(vehicleHandler.calculateBV(parsed.data.unit)).toBe(
        calculateVehicleBVFromUnit(parsed.data.unit).final,
      );
    });

    it('VTOLUnitHandler computes real BV for Onuris Attack VTOL B (1744, not stub 361)', async () => {
      const parsed = vtolHandler.parse(parseBlkText(ONURIS_ATTACK_VTOL_B_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(ONURIS_ATTACK_VTOL_B_BLK);
      expect(expected).toBe(1744);
      expect(vtolHandler.calculateBV(parsed.data.unit)).toBe(expected);
      expect(vtolHandler.calculateBV(parsed.data.unit)).toBe(
        calculateVehicleBVFromUnit(parsed.data.unit).final,
      );
    });

    it('SupportVehicleUnitHandler computes real BV for Nishikigoi Support Aircraft Koi (1953, not stub 233)', async () => {
      const parsed = supportHandler.parse(parseBlkText(NISHIKIGOI_KOI_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(NISHIKIGOI_KOI_BLK);
      expect(expected).toBe(1953);
      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(expected);
    });

    it('SupportVehicleUnitHandler computes real BV for SupportVTOL Tonbo Superheavy Transport', async () => {
      const parsed = supportHandler.parse(parseBlkText(TONBO_SUPPORT_VTOL_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(TONBO_SUPPORT_VTOL_BLK);
      expect(expected).toBeGreaterThan(0);
      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(expected);
    });
  });

  describe('absent BAR semantics: native SupportTank vs old sparse editor mocks vs explicit rating', () => {
    it('native LargeSupportTank without <barrating> (HMRV Salvage Bed) uses MegaMek BAR 0 (166 BV, not BAR-5 441)', async () => {
      // BLKFile.java:514-525 + SupportTank.java:61-81 + BVCalculator.java:430:
      // Armor BV = 0, structure = 90*1.5 = 135, def = 135*0.9 = 121.5,
      // off = (75 weight + 8 Backhoe) * 0.54 = 44.82 -> round(166.32) = 166.
      const parsed = supportHandler.parse(parseBlkText(HMRV_SALVAGE_BED_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(HMRV_SALVAGE_BED_BLK);
      expect(expected).toBe(166);
      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(166);
      expect(parsed.data.unit.barRating).toBe(0);
      expect(calculateVehicleBVFromUnit(parsed.data.unit).final).toBe(166);
      expect(
        supportHandler.calculateBV(
          JSON.parse(JSON.stringify(parsed.data.unit)),
        ),
      ).toBe(166);
      // Preserves validation: must not inject a spurious BAR-range error.
      expect(
        supportHandler
          .validate(parsed.data.unit)
          .errors.filter((e) => e.includes('BAR rating')),
      ).toEqual([]);
    });

    it('native SupportTank without <barrating> (Estevez MBT) matches MegaMek absent BAR 0', async () => {
      const parsed = supportHandler.parse(parseBlkText(ESTEVEZ_MBT_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const expected = await importAndCalculateBV(ESTEVEZ_MBT_BLK);
      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(expected);
      // If BAR 5 were erroneously applied to Estevez MBT's 164 armor points,
      // defensive BV would jump by 164*2.5*0.5*0.9*1.2 = +221.4 BV.
      const withBar5 = calculateVehicleBVFromUnit({
        ...parsed.data.unit,
        barRating: 5,
      }).final;
      expect(supportHandler.calculateBV(parsed.data.unit)).not.toBe(withBar5);
    });

    it('native SupportTank honors explicit <barrating> even when <armor_type> is 0 or omitted (BLKFile.java:501-513)', () => {
      const withExplicitBarOnStd = supportHandler.parse(
        parseBlkText(
          makeBlk({
            UnitType: 'SupportTank',
            Name: 'Explicit Bar Probe',
            Model: 'EB-1',
            year: '3050',
            type: 'IS Level 2',
            tonnage: '20',
            motion_type: 'Tracked',
            cruiseMP: '4',
            engine_type: '0',
            armor_type: '0',
            barrating: '10',
            structural_tech_rating: '3',
            armor_tech_rating: '3',
            armor: '10\n10\n10\n10',
          }),
        ),
      );
      const withOmittedArmorType = supportHandler.parse(
        parseBlkText(
          makeBlk({
            UnitType: 'SupportTank',
            Name: 'Explicit Bar Probe',
            Model: 'EB-2',
            year: '3050',
            type: 'IS Level 2',
            tonnage: '20',
            motion_type: 'Tracked',
            cruiseMP: '4',
            engine_type: '0',
            barrating: '10',
            structural_tech_rating: '3',
            armor_tech_rating: '3',
            armor: '10\n10\n10\n10',
          }),
        ),
      );
      expect(withExplicitBarOnStd.success).toBe(true);
      expect(withOmittedArmorType.success).toBe(true);
      if (!withExplicitBarOnStd.success || !withOmittedArmorType.success)
        return;

      // 40 pts * 2.5 * 1.0 = 100 armorBV; 8 struct * 1.5 = 12 -> 112 * 0.9 * 1.2 = 120.96
      // off = 10 * 1.12 = 11.2 -> round(132.16) = 132
      expect(supportHandler.calculateBV(withExplicitBarOnStd.data.unit)).toBe(
        132,
      );
      expect(supportHandler.calculateBV(withOmittedArmorType.data.unit)).toBe(
        132,
      );
    });

    it('honors an explicit caller barRating override spread onto a parsed absent-BAR unit', () => {
      const parsed = supportHandler.parse(parseBlkText(HMRV_SALVAGE_BED_BLK));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const overridden = { ...parsed.data.unit, barRating: 7 };
      expect(supportHandler.calculateBV(overridden)).toBe(
        calculateVehicleBVFromUnit(overridden).final,
      );
      expect(supportHandler.calculateBV(overridden)).toBeGreaterThan(166);
    });

    it('preserves old sparse synthetic editor mocks (no <UnitType> header) using their defaulted BAR 5', () => {
      const sparseNoBar = supportHandler.parse(
        createSparseSupportDoc({
          tonnage: 20,
          motionType: 'Tracked',
          cruiseMP: 4,
          armor: [10, 10, 10, 10],
          equipmentByLocation: {},
          rawTags: {},
        }),
      );
      expect(sparseNoBar.success).toBe(true);
      if (!sparseNoBar.success) return;

      expect(sparseNoBar.data.unit.barRating).toBe(5);
      // 40 * 2.5 * 0.5 = 50 armorBV; 8 * 1.5 = 12 structBV -> 62 * 0.9 * 1.2 = 66.96
      // off = 10 * 1.12 = 11.2 -> round(78.16) = 78
      expect(supportHandler.calculateBV(sparseNoBar.data.unit)).toBe(78);
      expect(supportHandler.calculateBV(sparseNoBar.data.unit)).toBe(
        calculateVehicleBVFromUnit(sparseNoBar.data.unit).final,
      );
    });
  });

  describe('patchwork armor tech/location and explicit per-location BAR rating', () => {
    it('SupportVehicleUnitHandler computes exact patchwork BV across Hardened, BAR 2, Commercial (BAR 5), and Clan Ferro-Lamellor', () => {
      // Hand-derived from BVCalculator.java:367-417,1489-1498 & ArmorType.java:231,689,1850:
      // 50t Tracked SupportTank, 4/6 MP (TMM 2 -> defFactor 1.2, speedFactor 1.12, typeMod 0.9)
      // Structure: ceil(50/10)*4 = 20 -> 20 * 1.5 = 30
      // Patchwork armor:
      //   Front: 16 Hardened (4, mult 2.0, BAR 10) = 32.0
      //   Right: 16 BAR 2 (mult 1.0, BAR 2) = 3.2
      //   Left:  16 Commercial (10, mult 1.0, BAR 5 per ArmorType.java:689) = 8.0
      //   Rear:  10 Clan Ferro-Lamellor (16, tech 2, mult 1.2, BAR 10) = 12.0
      //   armorBV = (32 + 3.2 + 8 + 12) * 2.5 = 55.2 * 2.5 = 138.0
      // defBV = (138 + 30) * 0.9 * 1.2 = 181.44; offBV = 25 * 1.12 = 28.0 -> round(209.44) = 209
      const doc = parseBlkText(
        makeBlk({
          UnitType: 'SupportTank',
          Name: 'Patchwork BV Probe',
          Model: 'PW-BV',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '50',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          structural_tech_rating: '3',
          armor_tech_rating: '3',
          armor_type: '7',
          Front_armor_type: '4',
          Front_armor_tech: '0',
          Right_barrating: '2',
          Left_armor_type: '10',
          Left_armor_tech: '0',
          Rear_armor_type: '16',
          Rear_armor_tech: '2',
          armor: '16\n16\n16\n10',
        }),
      );
      const parsed = supportHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(209);
      expect(calculateVehicleBVFromUnit(parsed.data.unit).final).toBe(209);
    });

    it('SupportVehicleUnitHandler handles dual-turret and SupportVTOL patchwork location tags', () => {
      // Dual-turret 50t Tracked SupportTank (6 locations -> 30 structure -> 45 structBV):
      // Front/Right/Left/Rear: 0 pts Std; Rear Turret: 10 Hardened (20); Front Turret: 10 BAR 4 (4)
      // armorBV = 24 * 2.5 = 60; defBV = (60 + 45) * 0.9 * 1.2 = 113.4; offBV = 25 * 1.12 = 28 -> 141
      const dualTurret = supportHandler.parse(
        parseBlkText(
          makeBlk({
            UnitType: 'SupportTank',
            Name: 'Dual Patchwork ST',
            Model: 'PW-2T',
            year: '3145',
            type: 'IS Level 3',
            tonnage: '50',
            motion_type: 'Tracked',
            cruiseMP: '4',
            engine_type: '0',
            structural_tech_rating: '3',
            armor_type: '7',
            Front_armor_type: '0',
            Right_armor_type: '0',
            Left_armor_type: '0',
            Rear_armor_type: '0',
            'Rear Turret_armor_type': '4',
            'Front Turret_barrating': '4',
            armor: '0\n0\n0\n0\n10\n10',
          }),
        ),
      );
      expect(dualTurret.success).toBe(true);
      if (!dualTurret.success) return;
      expect(supportHandler.calculateBV(dualTurret.data.unit)).toBe(141);
    });

    it('VehicleUnitHandler computes exact patchwork BV for Combat Tank (BLKTankFile.java:305-313)', () => {
      // 50t Tracked Tank, 4/6 MP, single turret (5 locations -> 25 struct -> 37.5 structBV)
      // Front: 20 Hardened (40), Right: 10 Reflective (15), Left: 10 Std (10),
      // Rear: 10 Std (10), Turret: 10 Clan Ferro-Lamellor (12) -> 87 * 2.5 = 217.5 armorBV
      // defBV = (217.5 + 37.5) * 0.9 * 1.2 = 275.4; offBV = 25 * 1.12 = 28 -> round(303.4) = 303
      const doc = parseBlkText(
        makeBlk({
          UnitType: 'Tank',
          Name: 'Patchwork Tank Probe',
          Model: 'PW-T1',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '50',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          armor_type: '7',
          Front_armor_type: '4',
          Front_armor_tech: '0',
          Right_armor_type: '3',
          Right_armor_tech: '0',
          Left_armor_type: '0',
          Left_armor_tech: '0',
          Rear_armor_type: '0',
          Rear_armor_tech: '0',
          Turret_armor_type: '16',
          Turret_armor_tech: '2',
          armor: '20\n10\n10\n10\n10',
        }),
      );
      const parsed = vehicleHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(vehicleHandler.calculateBV(parsed.data.unit)).toBe(303);
      expect(calculateVehicleBVFromUnit(parsed.data.unit).final).toBe(303);
      expect(
        vehicleHandler.calculateBV(
          JSON.parse(JSON.stringify(parsed.data.unit)),
        ),
      ).toBe(303);
    });

    it('VTOLUnitHandler computes exact patchwork BV for VTOL (BLKVTOLFile.java:154-159)', () => {
      // 20t VTOL, 8/12 MP (TMM 4+1=5 -> defFactor 1.5, speedFactor 1.89, typeMod 0.7)
      // 5 locations -> 10 struct -> 15 structBV
      // Front: 10 Hardened (20), Right: 8 Std (8), Left: 8 Std (8), Rear: 6 Std (6), Rotor: 2 Reactive (3)
      // armorBV = 45 * 2.5 = 112.5; defBV = 127.5 * 0.7 * 1.5 = 133.875
      // offBV = 10 * 1.89 = 18.9 -> round(152.775) = 153
      const doc = parseBlkText(
        makeBlk({
          UnitType: 'VTOL',
          Name: 'Patchwork VTOL Probe',
          Model: 'PW-V1',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '20',
          motion_type: 'VTOL',
          cruiseMP: '8',
          engine_type: '0',
          armor_type: '7',
          Front_armor_type: '4',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          Rotor_armor_type: '2',
          armor: '10\n8\n8\n6\n2',
        }),
      );
      const parsed = vtolHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(vtolHandler.calculateBV(parsed.data.unit)).toBe(153);
      expect(calculateVehicleBVFromUnit(parsed.data.unit).final).toBe(153);
    });
  });

  describe('fail-closed on missing or corrupt BV data (no partial/dishonest BV)', () => {
    it('throws when Combat Tank or VTOL has patchwork armorType=7 without per-location specs', () => {
      const tankDoc = {
        ...parseBlkText(MARS_ASSAULT_XL_BLK),
        armorType: 7,
      };
      const tankParsed = vehicleHandler.parse(tankDoc);
      expect(tankParsed.success).toBe(true);
      if (tankParsed.success) {
        expect(() => vehicleHandler.calculateBV(tankParsed.data.unit)).toThrow(
          /patchwork/i,
        );
      }

      const vtolDoc = {
        ...parseBlkText(ONURIS_ATTACK_VTOL_B_BLK),
        armorType: 7,
      };
      const vtolParsed = vtolHandler.parse(vtolDoc);
      expect(vtolParsed.success).toBe(true);
      if (vtolParsed.success) {
        expect(() => vtolHandler.calculateBV(vtolParsed.data.unit)).toThrow(
          /patchwork/i,
        );
      }
    });

    it('throws when Combat Tank patchwork has an invalid per-location tech tag or unknown armor code', () => {
      const badTechDoc = parseBlkText(
        makeBlk({
          UnitType: 'Tank',
          Name: 'Bad Tech Patchwork Tank',
          Model: 'PW-BAD',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '50',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          armor_type: '7',
          Front_armor_type: '16',
          Front_armor_tech: 'BogusTech',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '20\n10\n10\n10',
        }),
      );
      const badTechParsed = vehicleHandler.parse(badTechDoc);
      expect(badTechParsed.success).toBe(true);
      if (badTechParsed.success) {
        expect(() =>
          vehicleHandler.calculateBV(badTechParsed.data.unit),
        ).toThrow(/patchwork/i);
      }

      const unknownCodeDoc = parseBlkText(
        makeBlk({
          UnitType: 'Tank',
          Name: 'Unknown Code Patchwork Tank',
          Model: 'PW-UNK',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '50',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          armor_type: '7',
          Front_armor_type: '99',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '20\n10\n10\n10',
        }),
      );
      const unknownCodeParsed = vehicleHandler.parse(unknownCodeDoc);
      expect(unknownCodeParsed.success).toBe(true);
      if (unknownCodeParsed.success) {
        expect(() =>
          vehicleHandler.calculateBV(unknownCodeParsed.data.unit),
        ).toThrow(/patchwork/i);
      }
    });

    it('throws when SupportVehicle has patchwork armorType=7 without patchworkArmors', () => {
      const parsed = supportHandler.parse(createSparseSupportDoc());
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(() =>
        supportHandler.calculateBV({
          ...parsed.data.unit,
          armorType: 7,
          patchworkArmors: undefined,
        }),
      ).toThrow(/patchwork/i);
    });

    it('throws when native SupportTank BLK omits both <armor_type> and <barrating> (BLKFile.java:518)', () => {
      const doc = parseBlkText(
        makeBlk({
          UnitType: 'SupportTank',
          Name: 'Missing Armor SupportTank',
          Model: 'NA-1',
          year: '3050',
          type: 'IS Level 2',
          tonnage: '20',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          structural_tech_rating: '3',
          armor: '10\n10\n10\n10',
        }),
      );
      const parsed = supportHandler.parse(doc);
      if (!parsed.success) {
        expect(parsed.error.errors.join('; ')).toMatch(/armor_type/i);
        return;
      }
      expect(() => supportHandler.calculateBV(parsed.data.unit)).toThrow(
        /armor_type|armor/i,
      );
    });

    it('throws when native SupportTank BLK has a corrupt non-integer <barrating>', () => {
      const doc = parseBlkText(
        makeBlk({
          UnitType: 'SupportTank',
          Name: 'Corrupt Bar SupportTank',
          Model: 'CB-1',
          year: '3050',
          type: 'IS Level 2',
          tonnage: '20',
          motion_type: 'Tracked',
          cruiseMP: '4',
          engine_type: '0',
          armor_type: '48',
          barrating: 'not-a-number',
          structural_tech_rating: '3',
          armor: '10\n10\n10\n10',
        }),
      );
      const parsed = supportHandler.parse(doc);
      if (!parsed.success) {
        expect(parsed.error.errors.join('; ')).toMatch(/bar/i);
        return;
      }
      expect(() => supportHandler.calculateBV(parsed.data.unit)).toThrow(
        /bar/i,
      );
    });

    it('throws on armorLayoutError or out-of-range BAR rating across handlers', () => {
      const badTank = vehicleHandler.parse({
        ...parseBlkText(MARS_ASSAULT_XL_BLK),
        armor: [10, 10, 10],
      });
      expect(badTank.success).toBe(true);
      if (badTank.success) {
        expect(() => vehicleHandler.calculateBV(badTank.data.unit)).toThrow(
          /armor array length/i,
        );
      }

      const badVtol = vtolHandler.parse({
        ...parseBlkText(ONURIS_ATTACK_VTOL_B_BLK),
        armor: [10, 10],
      });
      expect(badVtol.success).toBe(true);
      if (badVtol.success) {
        expect(() => vtolHandler.calculateBV(badVtol.data.unit)).toThrow(
          /armor array length/i,
        );
      }

      const badBar = supportHandler.parse(
        createSparseSupportDoc({ rawTags: { bar: '11' } }),
      );
      expect(badBar.success).toBe(true);
      if (badBar.success) {
        expect(() => supportHandler.calculateBV(badBar.data.unit)).toThrow(
          /bar/i,
        );
      }
    });
  });
});
