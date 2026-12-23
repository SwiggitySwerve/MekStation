/**
 * Pinned TestAero.showCorrectCritical tests for native AeroSpaceFighter and
 * ConvFighter BLK sources.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestAero.java:102-112, 209-248, 649-657, 668-757, 783-824, 1386-1407`
 *   - `ArmorType.java:70-82, 260, 278, 355-1163`
 *   - `BLKAeroSpaceFighterFile.java:147-165, 201-215, 291-295`
 *   - `BLKConvFighterFile.java:118-129, 157-177, 246-250`
 *   - `BLKFile.java:404-482` (`loadSlotlessEquipment`)
 *   - `Entity.java:5400-5476` (`loadAllWeapons`, `loadWeapon`)
 *   - `MekFileParser.java:424-450, 699` (Artemis linking, `loadAllWeapons`)
 *   - `MiscType.java:1071-1312` (`getNumCriticalSlots`)
 *   - `TestXMLOption.java:76-77, 188-190` (`showCorrectCritical = true`)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';

import type { Source } from '../sourceWeight';

import { computeAerospacePayload } from '../aerospacePayload';
import {
  DEFAULT_SHOW_CORRECT_CRITICAL,
  aerospaceSourceCriticalErrors,
  evaluateAerospaceSourceCriticals,
} from '../sourceCritical';
import { resolveAeroSlotlessCriticalSlots } from '../sourceCriticalMounts';
import { computeTestAeroAvailableSpace } from '../sourceCriticalSpace';
import { validateAerospaceSource } from '../sourceValidation';

beforeAll(() => {
  initializeUnitTypeHandlers();
});

const parser = new BlkParserService();

function parseBlk(blk: string): IBlkDocument {
  const result = parser.parse(blk);
  if (!result.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(result.error)}`);
  }
  return result.data.document;
}

function replaceBlock(
  blk: string,
  tag: string,
  lines: readonly string[],
): string {
  const block = `<${tag}>\n${lines.join('\n')}${lines.length > 0 ? '\n' : ''}</${tag}>`;
  const re = new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, 'i');
  return re.test(blk) ? blk.replace(re, block) : `${blk}\n${block}\n`;
}

function validateViaHandler(blk: string) {
  const doc = parseBlk(blk);
  const handler = getUnitTypeRegistry().getHandlerForDocument(doc);
  if (!handler) throw new Error(`No handler for ${doc.unitType}`);
  const parsed = handler.parse(doc);
  if (!parsed.success) {
    throw new Error(`Handler parse failed: ${JSON.stringify(parsed.error)}`);
  }
  return handler.validate(parsed.data.unit);
}

// mm-data 50f7efe: data/mekfiles/fighters/TRO3039u/Stuka STU-K10.blk
// Standard armor (0 -> 5/5/5/5), 5 Nose weapons at exact limit, LRM 20 + standard ammo.
const STUKA_STU_K10_BLK = `<UnitType>
AeroSpaceFighter
</UnitType>
<Name>
Stuka
</Name>
<Model>
STU-K10
</Model>
<year>
2711
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
5
</SafeThrust>
<cockpit_type>
0
</cockpit_type>
<heatsinks>
32
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
400
</fuel>
<engine_type>
0
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_level>
1
</armor_tech_level>
<armor>
84
54
54
48
</armor>
<Nose Equipment>
LRM 20
Small Laser
Small Laser
Small Laser
Small Laser
</Nose Equipment>
<Left Wing Equipment>
Large Laser
Large Laser
</Left Wing Equipment>
<Right Wing Equipment>
Large Laser
Large Laser
</Right Wing Equipment>
<Aft Equipment>
Medium Laser
Medium Laser
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Fuselage Equipment>
IS Ammo LRM-20
IS Ammo LRM-20
</Fuselage Equipment>
<tonnage>
100.0
</tonnage>`;

// mm-data 50f7efe: data/mekfiles/fighters/TRO3067/Clan/Hydaspes.blk
// Clan Ferro-Aluminum (19 -> fighterSlots=2 -> Nose 5, LW 4, RW 4, Aft 5).
// LW & RW each carry 4 weapons + CLArtemisIV (5 lines, 4 weapons = exact wing cap).
const HYDASPES_BLK = `<UnitType>
AeroSpaceFighter
</UnitType>
<Name>
Hydaspes
</Name>
<Model>
</Model>
<year>
2840
</year>
<type>
Clan Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
5
</SafeThrust>
<cockpit_type>
0
</cockpit_type>
<heatsinks>
23
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
320
</fuel>
<engine_type>
2
</engine_type>
<armor_type>
19
</armor_type>
<armor_tech_level>
2
</armor_tech_level>
<armor>
138
106
106
82
</armor>
<Nose Equipment>
CLERLargeLaser
CLMediumPulseLaser
CLMediumPulseLaser
</Nose Equipment>
<Left Wing Equipment>
CLERLargeLaser
CLLRM15
CLArtemisIV
CLMediumPulseLaser
CLMediumPulseLaser
</Left Wing Equipment>
<Right Wing Equipment>
CLERLargeLaser
CLLRM15
CLArtemisIV
CLMediumPulseLaser
CLMediumPulseLaser
</Right Wing Equipment>
<Aft Equipment>
CLStreakSRM6
CLStreakSRM6
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Fuselage Equipment>
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Ammo LRM-15 (Clan) Artemis-capable
Clan Streak SRM 6 Ammo
CLCASE
</Fuselage Equipment>
<tonnage>
95.0
</tonnage>`;

// mm-data 50f7efe: data/mekfiles/fighters/TRO3039u/Chippewa CHP-W8.blk
// Heavy Ferro-Aluminum (20 -> fighterSlots=4 -> 4/4/4/4), MML 7 + Artemis IV.
const CHIPPEWA_CHP_W8_BLK = `<UnitType>
AeroSpaceFighter
</UnitType>
<Name>
Chippewa
</Name>
<Model>
CHP-W8
</Model>
<year>
3068
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
5
</SafeThrust>
<cockpit_type>
0
</cockpit_type>
<heatsinks>
24
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
400
</fuel>
<engine_type>
2
</engine_type>
<armor_type>
20
</armor_type>
<armor_tech_level>
-1
</armor_tech_level>
<armor>
60
33
33
42
</armor>
<Nose Equipment>
ISMML7
ISArtemisIV
ISMML7
ISArtemisIV
ISMML7
ISArtemisIV
</Nose Equipment>
<Left Wing Equipment>
ISLargePulseLaser
ISLargePulseLaser
Medium Laser
</Left Wing Equipment>
<Right Wing Equipment>
ISLargePulseLaser
ISLargePulseLaser
Medium Laser
</Right Wing Equipment>
<Aft Equipment>
ISERSmallLaser
ISERSmallLaser
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Fuselage Equipment>
IS Ammo MML-7 LRM Artemis-capable
IS Ammo MML-7 LRM Artemis-capable
IS Ammo MML-7 SRM Artemis-capable
</Fuselage Equipment>
<tonnage>
90.0
</tonnage>`;

// mm-data 50f7efe: data/mekfiles/fighters/XTRs/Boondocks/Sangihe Shrike-Thrush Nanook.blk
// Patchwork armor (7): Nose standard (0 -> 5), LW reflective (3 -> 4), RW reflective (3 -> 4), Aft Clan reactive (2 -> 4).
const NANOOK_PATCHWORK_BLK = `<UnitType>
AeroSpaceFighter
</UnitType>
<Name>
Sangihe Shrike-Thrush 'Nanook'
</Name>
<Model>
</Model>
<year>
3068
</year>
<type>
Mixed (IS Chassis) Experimental
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
12
</SafeThrust>
<cockpit_type>
0
</cockpit_type>
<heatsinks>
10
</heatsinks>
<sink_type>
1
</sink_type>
<fuel>
400
</fuel>
<engine_type>
3
</engine_type>
<armor_type>
7
</armor_type>
<Nose_armor_type>
0
</Nose_armor_type>
<Nose_armor_tech>
Inner Sphere
</Nose_armor_tech>
<Left Wing_armor_type>
3
</Left Wing_armor_type>
<Left Wing_armor_tech>
(Unknown Technology Base)
</Left Wing_armor_tech>
<Right Wing_armor_type>
3
</Right Wing_armor_type>
<Right Wing_armor_tech>
(Unknown Technology Base)
</Right Wing_armor_tech>
<Aft_armor_type>
2
</Aft_armor_type>
<Aft_armor_tech>
Clan
</Aft_armor_tech>
<Wings_armor_type>
0
</Wings_armor_type>
<Fuselage_armor_type>
-1
</Fuselage_armor_type>
<armor>
32
20
20
14
</armor>
<Nose Equipment>
CLMediumPulseLaser
CLMediumPulseLaser
</Nose Equipment>
<Left Wing Equipment>
CLERMediumLaser
</Left Wing Equipment>
<Right Wing Equipment>
CLERMediumLaser
</Right Wing Equipment>
<Aft Equipment>
Small Laser
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Fuselage Equipment>
</Fuselage Equipment>
<tonnage>
25.0
</tonnage>`;

// mm-data 50f7efe: data/mekfiles/convfighter/3039u/Mechbuster (LB-X).blk
// ConvFighter, standard armor (0 -> 5/5/5/5), ISLBXAC20 + IS LB 20-X Cluster Ammo.
const MECHBUSTER_LBX_BLK = `<UnitType>
ConvFighter
</UnitType>
<Name>
Mechbuster
</Name>
<Model>
(LB-X)
</Model>
<year>
3058
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<SafeThrust>
5
</SafeThrust>
<heatsinks>
0
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
400
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
0
</armor_type>
<armor_tech_level>
1
</armor_tech_level>
<armor>
16
10
10
10
</armor>
<Nose Equipment>
ISLBXAC20
</Nose Equipment>
<Left Wing Equipment>
</Left Wing Equipment>
<Right Wing Equipment>
</Right Wing Equipment>
<Aft Equipment>
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Fuselage Equipment>
IS LB 20-X Cluster Ammo
</Fuselage Equipment>
<tonnage>
50.0
</tonnage>`;

// mm-data 50f7efe: data/mekfiles/convfighter/3039u/Boomerang Spotter Plane.blk (TestSupportVehicle, NOT TestAero)
const BOOMERANG_FWS_BLK = `<UnitType>
FixedWingSupport
</UnitType>
<Name>
Boomerang Spotter Plane
</Name>
<Model>
</Model>
<year>
2888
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
0
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
273
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
43
</armor_type>
<armor_tech_level>
1
</armor_tech_level>
<barrating>
2
</barrating>
<armor>
0
0
0
0
</armor>
<Nose Equipment>
Small Laser
Small Laser
Small Laser
Small Laser
Small Laser
Small Laser
</Nose Equipment>
<Left Wing Equipment>
</Left Wing Equipment>
<Right Wing Equipment>
</Right Wing Equipment>
<Aft Equipment>
</Aft Equipment>
<Wings Equipment>
</Wings Equipment>
<Body Equipment>
</Body Equipment>
<tonnage>
5.0
</tonnage>`;

describe('TestAero.showCorrectCritical — pinned native BLK validation (MegaMek 48fcb2f64)', () => {
  it('defaults showCorrectCritical to true (TestXMLOption.java:76-77,188-190)', () => {
    expect(DEFAULT_SHOW_CORRECT_CRITICAL).toBe(true);
  });

  describe('baseline genuine pinned fixtures pass with zero issues and zero gaps', () => {
    it.each([
      ['Stuka STU-K10 (ASF standard armor, 5 Nose weapons)', STUKA_STU_K10_BLK],
      ['Hydaspes (ASF Ferro-Alum, 4 LW/RW weapons + Artemis)', HYDASPES_BLK],
      [
        'Chippewa CHP-W8 (ASF Heavy Ferro-Alum, MML + Artemis)',
        CHIPPEWA_CHP_W8_BLK,
      ],
      ['Nanook (ASF Patchwork armor)', NANOOK_PATCHWORK_BLK],
      ['Mechbuster (LB-X) (ConvFighter + LBX cluster)', MECHBUSTER_LBX_BLK],
    ])('%s', (_label, blk) => {
      const doc = parseBlk(blk);
      const result = evaluateAerospaceSourceCriticals(doc);
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.gaps).toEqual([]);
      expect(result.unresolved).toEqual([]);
      expect(result.unavailable).toBeUndefined();
    });
  });

  describe('arc weapon slot limits (TestAero.availableSpace, TestAero.java:209-248,679-755)', () => {
    it('enforces standard 5/5/5/5 arc caps and rejects 6th weapon in Nose (Stuka STU-K10)', () => {
      const doc = parseBlk(
        replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
          'LRM 20',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ]),
      );
      const result = evaluateAerospaceSourceCriticals(doc);
      expect(result.isValid).toBe(false);
      expect(result.availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 5,
        'Right Wing': 5,
        Aft: 5,
      });
      expect(result.errors).toContain(
        'Nose has 6 weapons but it can only fit 5 weapons!',
      );
      expect(result.issues.map((i) => i.code)).toContain('arc-weapon-overflow');

      // Integration through sourceValidation & AerospaceUnitHandler
      expect(validateAerospaceSource(doc)).toContain(
        'Nose has 6 weapons but it can only fit 5 weapons!',
      );
      const handlerResult = validateViaHandler(
        replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
          'LRM 20',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ]),
      );
      expect(handlerResult.isValid).toBe(false);
      expect(handlerResult.errors).toContain(
        'Nose has 6 weapons but it can only fit 5 weapons!',
      );
    });

    it('deducts 2-slot Ferro-Aluminum from Right Wing and Left Wing only (5/4/4/5) on Hydaspes', () => {
      const baseDoc = parseBlk(HYDASPES_BLK);
      expect(computeTestAeroAvailableSpace(baseDoc).availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 4,
        'Right Wing': 4,
        Aft: 5,
      });

      // Adding a 5th weapon to Left Wing overflows the 4-slot wing cap
      const lwOverflow = parseBlk(
        replaceBlock(HYDASPES_BLK, 'Left Wing Equipment', [
          'CLERLargeLaser',
          'CLLRM15',
          'CLArtemisIV',
          'CLMediumPulseLaser',
          'CLMediumPulseLaser',
          'CLERSmallLaser',
        ]),
      );
      const lwRes = evaluateAerospaceSourceCriticals(lwOverflow);
      expect(lwRes.isValid).toBe(false);
      expect(lwRes.errors).toContain(
        'Left Wing has 5 weapons but it can only fit 4 weapons!',
      );

      // Control: 5 weapons in Nose and 5 weapons in Aft remain valid under armor_type=19
      let noseAftAtCap = replaceBlock(HYDASPES_BLK, 'Nose Equipment', [
        'CLERLargeLaser',
        'CLMediumPulseLaser',
        'CLMediumPulseLaser',
        'CLERSmallLaser',
        'CLERSmallLaser',
      ]);
      noseAftAtCap = replaceBlock(noseAftAtCap, 'Aft Equipment', [
        'CLStreakSRM6',
        'CLStreakSRM6',
        'CLERSmallLaser',
        'CLERSmallLaser',
        'CLERSmallLaser',
      ]);
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(noseAftAtCap)).isValid,
      ).toBe(true);
    });

    it('deducts 4-slot Heavy Ferro-Aluminum across all 4 arcs (4/4/4/4) on Chippewa CHP-W8', () => {
      const nose4 = parseBlk(
        replaceBlock(CHIPPEWA_CHP_W8_BLK, 'Nose Equipment', [
          'ISMML7',
          'ISArtemisIV',
          'ISMML7',
          'ISArtemisIV',
          'ISMML7',
          'ISArtemisIV',
          'Small Laser',
        ]),
      );
      expect(evaluateAerospaceSourceCriticals(nose4).isValid).toBe(true);

      const nose5 = parseBlk(
        replaceBlock(CHIPPEWA_CHP_W8_BLK, 'Nose Equipment', [
          'ISMML7',
          'ISArtemisIV',
          'ISMML7',
          'ISArtemisIV',
          'ISMML7',
          'ISArtemisIV',
          'Small Laser',
          'Small Laser',
        ]),
      );
      const res = evaluateAerospaceSourceCriticals(nose5);
      expect(res.isValid).toBe(false);
      expect(res.errors).toContain(
        'Nose has 5 weapons but it can only fit 4 weapons!',
      );
    });

    it('distinguishes IS Reactive (3 slots -> 5/4/4/4) from Clan Reactive (1 slot -> 5/5/5/4)', () => {
      const baseWith5LW = replaceBlock(
        STUKA_STU_K10_BLK,
        'Left Wing Equipment',
        [
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ],
      );

      const isReactive = parseBlk(
        replaceBlock(
          replaceBlock(baseWith5LW, 'armor_type', ['2']),
          'armor_tech_level',
          ['1'],
        ),
      );
      const isRes = evaluateAerospaceSourceCriticals(isReactive);
      expect(isRes.availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 4,
        'Right Wing': 4,
        Aft: 4,
      });
      expect(isRes.isValid).toBe(false);
      expect(isRes.errors).toContain(
        'Left Wing has 5 weapons but it can only fit 4 weapons!',
      );

      const clanReactive = parseBlk(
        replaceBlock(
          replaceBlock(baseWith5LW, 'armor_type', ['2']),
          'armor_tech_level',
          ['2'],
        ),
      );
      const clanRes = evaluateAerospaceSourceCriticals(clanReactive);
      expect(clanRes.availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 5,
        'Right Wing': 5,
        Aft: 4,
      });
      expect(clanRes.isValid).toBe(true);
    });

    it('applies per-arc patchwork armor deductions (5/4/4/4) on Nanook', () => {
      const doc = parseBlk(NANOOK_PATCHWORK_BLK);
      expect(computeTestAeroAvailableSpace(doc).availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 4,
        'Right Wing': 4,
        Aft: 4,
      });

      const aftOverflow = parseBlk(
        replaceBlock(NANOOK_PATCHWORK_BLK, 'Aft Equipment', [
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ]),
      );
      const aftRes = evaluateAerospaceSourceCriticals(aftOverflow);
      expect(aftRes.isValid).toBe(false);
      expect(aftRes.errors).toContain(
        'Aft has 5 weapons but it can only fit 4 weapons!',
      );

      // Control: Nose has Standard armor (0 patchwork slots) so 5 Nose weapons fit
      const nose5 = parseBlk(
        replaceBlock(NANOOK_PATCHWORK_BLK, 'Nose Equipment', [
          'CLMediumPulseLaser',
          'CLMediumPulseLaser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ]),
      );
      expect(evaluateAerospaceSourceCriticals(nose5).isValid).toBe(true);
    });

    it('deducts 1 slot from all 4 arcs when Blue Shield Particle Field Damper is mounted', () => {
      const withBlueShield = parseBlk(
        replaceBlock(STUKA_STU_K10_BLK, 'Fuselage Equipment', [
          'IS Ammo LRM-20',
          'IS Ammo LRM-20',
          'Blue Shield Particle Field Damper',
        ]),
      );
      const res = evaluateAerospaceSourceCriticals(withBlueShield);
      expect(res.availableSpace).toEqual({
        Nose: 4,
        'Left Wing': 4,
        'Right Wing': 4,
        Aft: 4,
      });
      expect(res.isValid).toBe(false);
      expect(res.errors).toContain(
        'Nose has 5 weapons but it can only fit 4 weapons!',
      );
    });

    it('deducts 1 Aft slot on ConvFighter with large engine (SafeThrust * tonnage > 400)', () => {
      // 50t * SafeThrust 8 = 400 -> NOT large engine (Aft cap 5)
      let cf400 = replaceBlock(MECHBUSTER_LBX_BLK, 'SafeThrust', ['8']);
      cf400 = replaceBlock(cf400, 'Aft Equipment', [
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
      ]);
      const res400 = evaluateAerospaceSourceCriticals(parseBlk(cf400));
      expect(res400.availableSpace?.Aft).toBe(5);
      expect(res400.isValid).toBe(true);

      // 50t * SafeThrust 9 = 450 > 400 -> LARGE_ENGINE (Aft cap 4; other arcs remain 5)
      const cf450 = replaceBlock(cf400, 'SafeThrust', ['9']);
      const res450 = evaluateAerospaceSourceCriticals(parseBlk(cf450));
      expect(res450.availableSpace).toEqual({
        Nose: 5,
        'Left Wing': 5,
        'Right Wing': 5,
        Aft: 4,
      });
      expect(res450.isValid).toBe(false);
      expect(res450.errors).toContain(
        'Aft has 5 weapons but it can only fit 4 weapons!',
      );

      // Control: ASF with engine rating > 400 does NOT lose an Aft slot
      let asfLarge = replaceBlock(STUKA_STU_K10_BLK, 'SafeThrust', ['7']); // (7-2)*100 = 500 > 400
      asfLarge = replaceBlock(asfLarge, 'Aft Equipment', [
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
      ]);
      const asfRes = evaluateAerospaceSourceCriticals(parseBlk(asfLarge));
      expect(asfRes.availableSpace?.Aft).toBe(5);
      expect(asfRes.isValid).toBe(true);
    });

    it('does not count non-weapon misc items (ECM/BAP/ChaffPod) or Wings/Fuselage weapons against the 4 firing arcs', () => {
      let edited = replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
        'LRM 20',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'ISGuardianECMSuite',
        'BeagleActiveProbe',
        'ISChaffPod',
      ]);
      edited = replaceBlock(edited, 'Wings Equipment', [
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
      ]);
      edited = replaceBlock(edited, 'Fuselage Equipment', [
        'IS Ammo LRM-20',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
        'Small Laser',
      ]);
      const res = evaluateAerospaceSourceCriticals(parseBlk(edited));
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it('counts rear-mounted wing weapons in their wing arc (not Aft)', () => {
      const rearWingOverflow = replaceBlock(
        HYDASPES_BLK,
        'Right Wing Equipment',
        [
          'CLERLargeLaser',
          'CLLRM15',
          'CLArtemisIV',
          'CLMediumPulseLaser',
          '(R) CLERSmallLaser',
          '(R) CLERSmallLaser',
        ],
      );
      const res = evaluateAerospaceSourceCriticals(parseBlk(rearWingOverflow));
      expect(res.isValid).toBe(false);
      expect(res.errors).toContain(
        'Right Wing has 5 weapons but it can only fit 4 weapons!',
      );
    });
  });

  describe('unallocated equipment in <slotless_equipment> (TestAero.java:649-657,671-678; BLKFile.java:404-482)', () => {
    it('flags slot-requiring equipment in <slotless_equipment> as unallocated', () => {
      const blk = replaceBlock(STUKA_STU_K10_BLK, 'slotless_equipment', [
        'Medium Laser',
      ]);
      const res = evaluateAerospaceSourceCriticals(parseBlk(blk));
      expect(res.isValid).toBe(false);
      expect(res.issues.map((i) => i.code)).toContain('unallocated');
      expect(res.errors.join('\n')).toMatch(/Unallocated Equipment:/);
      expect(res.errors.join('\n')).toMatch(/Medium Laser/);

      // Works on ConvFighter too (BLKConvFighterFile.java:176 calls loadSlotlessEquipment)
      const cfBlk = replaceBlock(MECHBUSTER_LBX_BLK, 'slotless_equipment', [
        'IS Ammo AC/5',
      ]);
      const cfRes = evaluateAerospaceSourceCriticals(parseBlk(cfBlk));
      expect(cfRes.isValid).toBe(false);
      expect(cfRes.issues.map((i) => i.code)).toContain('unallocated');
    });

    it('allows zero-slot equipment and Aero cargo/armor placeholders in <slotless_equipment>', () => {
      const blk = replaceBlock(HYDASPES_BLK, 'slotless_equipment', [
        'CLCASE',
        'Cargo',
      ]);
      const res = evaluateAerospaceSourceCriticals(parseBlk(blk));
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.unresolved).toEqual([]);
    });

    it('skips round-tripped one-shot ammo in <slotless_equipment> up to auto-created budget', () => {
      let blk = replaceBlock(STUKA_STU_K10_BLK, 'Left Wing Equipment', [
        'ISSRM2OS',
      ]);
      blk = replaceBlock(blk, 'slotless_equipment', ['IS Ammo SRM-2']);
      const res = evaluateAerospaceSourceCriticals(parseBlk(blk));
      expect(res.isValid).toBe(true);

      // A second unbacked ammo entry exceeds the one-shot budget and IS flagged
      const excessBlk = replaceBlock(blk, 'slotless_equipment', [
        'IS Ammo SRM-2',
        'IS Ammo SRM-2',
      ]);
      const excessRes = evaluateAerospaceSourceCriticals(parseBlk(excessBlk));
      expect(excessRes.isValid).toBe(false);
      expect(excessRes.issues.map((i) => i.code)).toContain('unallocated');
    });

    it('records unresolved <slotless_equipment> tokens in unresolved instead of guessing unallocated', () => {
      const blk = replaceBlock(STUKA_STU_K10_BLK, 'slotless_equipment', [
        'ISNonExistentProbeEquipment9999',
      ]);
      const res = evaluateAerospaceSourceCriticals(parseBlk(blk));
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.unresolved).toContain('ISNonExistentProbeEquipment9999');
    });

    // MegaMek 48fcb2f64: MiscType.java:614-616,1098-1102; RoundWeight.java:59-60,119-121.
    it('sizes slotless Targeting Computer slots without binary64 +1 overshoot while retaining real excess', () => {
      let clanSum = 0;
      for (let i = 0; i < 25; i++) clanSum += 0.2; // 5.000000000000002
      let isSum = 0;
      for (let i = 0; i < 20; i++) isSum += 0.2; // 4.000000000000001

      const clanTc = {
        id: 'cltargeting-computer-registry',
        name: 'CLTargeting Computer',
        techBase: 'CLAN',
        battleValue: 0,
        category: 'Miscellaneous',
      };
      const isTc = {
        id: 'istargeting-computer-registry',
        name: 'ISTargeting Computer',
        techBase: 'INNER_SPHERE',
        battleValue: 0,
        category: 'Miscellaneous',
      };

      expect(
        resolveAeroSlotlessCriticalSlots(
          clanTc,
          'CLTargeting Computer',
          false,
          true,
          clanSum,
        ),
      ).toBe(1);
      expect(
        resolveAeroSlotlessCriticalSlots(
          isTc,
          'ISTargeting Computer',
          false,
          false,
          isSum,
        ),
      ).toBe(1);
      expect(
        resolveAeroSlotlessCriticalSlots(
          clanTc,
          'CLTargeting Computer',
          false,
          true,
          5.000005,
        ),
      ).toBe(2);
      expect(
        resolveAeroSlotlessCriticalSlots(
          isTc,
          'ISTargeting Computer',
          false,
          false,
          4.000004,
        ),
      ).toBe(2);
      expect(
        resolveAeroSlotlessCriticalSlots(
          clanTc,
          'CLTargeting Computer',
          false,
          true,
          0,
        ),
      ).toBe(0);
    });
  });

  describe('ammunition munition rules (TestAero.java:681-727; Entity.java:5400-5476)', () => {
    it('rejects LB-X linked to non-cluster (slug) ammo on ConvFighter and respects load order', () => {
      const slugBlk = replaceBlock(MECHBUSTER_LBX_BLK, 'Fuselage Equipment', [
        'IS LB 20-X AC Ammo',
      ]);
      const slugRes = evaluateAerospaceSourceCriticals(parseBlk(slugBlk));
      expect(slugRes.isValid).toBe(false);
      expect(slugRes.issues.map((i) => i.code)).toContain('lbx-non-cluster');
      expect(slugRes.errors.join('\n')).toMatch(
        /Aerospace must use cluster munitions!/,
      );

      // Through ConventionalFighterUnitHandler
      const handlerRes = validateViaHandler(slugBlk);
      expect(handlerRes.isValid).toBe(false);
      expect(handlerRes.errors.join('\n')).toMatch(
        /Aerospace must use cluster munitions!/,
      );

      // First compatible bin wins (Entity.java:5411-5417): Cluster first -> valid; Slug first -> invalid
      const clusterFirst = replaceBlock(
        MECHBUSTER_LBX_BLK,
        'Fuselage Equipment',
        ['IS LB 20-X Cluster Ammo', 'IS LB 20-X AC Ammo'],
      );
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(clusterFirst)).isValid,
      ).toBe(true);

      const slugFirst = replaceBlock(MECHBUSTER_LBX_BLK, 'Fuselage Equipment', [
        'IS LB 20-X AC Ammo',
        'IS LB 20-X Cluster Ammo',
      ]);
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(slugFirst)).isValid,
      ).toBe(false);
    });

    it('rejects Artemis-capable ammo when launcher lacks same-arc Artemis FCS and accepts when linked', () => {
      // Stuka LRM 20 in Nose without Artemis FCS, linked to Artemis-capable ammo -> invalid
      const unlinkedArtemisAmmo = replaceBlock(
        STUKA_STU_K10_BLK,
        'Fuselage Equipment',
        ['IS Ammo LRM-20 Artemis-capable'],
      );
      const unlinkedRes = evaluateAerospaceSourceCriticals(
        parseBlk(unlinkedArtemisAmmo),
      );
      expect(unlinkedRes.isValid).toBe(false);
      expect(unlinkedRes.issues.map((i) => i.code)).toContain(
        'illegal-special-munition',
      );
      expect(unlinkedRes.errors.join('\n')).toMatch(
        /Aerospace may not use special munitions!/,
      );

      // Putting ISArtemisIV in Left Wing (wrong arc) still fails for Nose LRM 20
      const wrongArcArtemis = replaceBlock(
        unlinkedArtemisAmmo,
        'Left Wing Equipment',
        ['Large Laser', 'Large Laser', 'ISArtemisIV'],
      );
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(wrongArcArtemis)).isValid,
      ).toBe(false);

      // Putting ISArtemisIV in Nose (same arc) makes it valid
      const sameArcArtemis = replaceBlock(
        unlinkedArtemisAmmo,
        'Nose Equipment',
        [
          'LRM 20',
          'ISArtemisIV',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ],
      );
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(sameArcArtemis)).isValid,
      ).toBe(true);
    });

    it('rejects non-Artemis special missile ammo on Artemis-linked launcher (TestAero.java:709-716)', () => {
      // Hydaspes LW/RW CLLRM15 have CLArtemisIV; link to Narc-capable LRM-15 -> illegal special missile
      let blk = replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
        'LRM 10',
        'ISArtemisIV',
      ]);
      blk = replaceBlock(blk, 'Fuselage Equipment', [
        'IS Ammo LRM-10 Narc-capable',
      ]);
      const res = evaluateAerospaceSourceCriticals(parseBlk(blk));
      expect(res.isValid).toBe(false);
      expect(res.issues.map((i) => i.code)).toContain(
        'artemis-illegal-munition',
      );
      expect(res.errors.join('\n')).toMatch(
        /Aero using illegal special missile type!/,
      );
    });

    it('rejects special munitions on non-exempt weapons (AC Precision, Arrow IV Homing) and exempts MML/ATM/Narc/SBGauss', () => {
      // AC/2 with Precision ammo -> illegal special munition
      let acPrec = replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
        'Autocannon/2',
      ]);
      acPrec = replaceBlock(acPrec, 'Fuselage Equipment', [
        'IS AC/2 Precision Ammo',
      ]);
      const acRes = evaluateAerospaceSourceCriticals(parseBlk(acPrec));
      expect(acRes.isValid).toBe(false);
      expect(acRes.issues.map((i) => i.code)).toContain(
        'illegal-special-munition',
      );

      // Arrow IV with Homing ammo -> illegal special munition
      let arrowHoming = replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
        'ISArrowIVSystem',
      ]);
      arrowHoming = replaceBlock(arrowHoming, 'Fuselage Equipment', [
        'ISArrowIVHomingAmmo',
      ]);
      const arrowRes = evaluateAerospaceSourceCriticals(parseBlk(arrowHoming));
      expect(arrowRes.isValid).toBe(false);
      expect(arrowRes.issues.map((i) => i.code)).toContain(
        'illegal-special-munition',
      );

      // Control: MML is exempted (canHaveSpecialMunitions) even with Narc-capable ammo
      const mmlNarc = replaceBlock(CHIPPEWA_CHP_W8_BLK, 'Fuselage Equipment', [
        'IS Ammo MML-7 LRM Narc-capable',
      ]);
      expect(evaluateAerospaceSourceCriticals(parseBlk(mmlNarc)).isValid).toBe(
        true,
      );

      // Control: Silver Bullet Gauss Rifle is exempted from M_STANDARD check
      let sbGauss = replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
        'ISSilverBulletGauss',
      ]);
      sbGauss = replaceBlock(sbGauss, 'Fuselage Equipment', ['ISSBGaussAmmo']);
      expect(evaluateAerospaceSourceCriticals(parseBlk(sbGauss)).isValid).toBe(
        true,
      );

      // Control: weapon mounted in Fuselage still has its ammo checked (not skipped)
      let fuselageLbx = replaceBlock(MECHBUSTER_LBX_BLK, 'Nose Equipment', []);
      fuselageLbx = replaceBlock(fuselageLbx, 'Fuselage Equipment', [
        'ISLBXAC20',
        'IS LB 20-X AC Ammo',
      ]);
      expect(
        evaluateAerospaceSourceCriticals(parseBlk(fuselageLbx)).isValid,
      ).toBe(false);
    });
  });

  describe('optional compatibility, other verifiers, partial UI projections, and sparse missing data', () => {
    it('honors showCorrectCritical: false optional toggle without altering default enforcement', () => {
      const overflowing = parseBlk(
        replaceBlock(STUKA_STU_K10_BLK, 'Nose Equipment', [
          'LRM 20',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
          'Small Laser',
        ]),
      );
      expect(
        aerospaceSourceCriticalErrors(overflowing, {
          showCorrectCritical: false,
        }),
      ).toEqual([]);
      expect(
        evaluateAerospaceSourceCriticals(overflowing, {
          showCorrectCritical: false,
        }),
      ).toMatchObject({ isValid: true, skipped: true, errors: [] });
    });

    it('accepts precomputed AerospacePayloadResult with identical results', () => {
      const doc = parseBlk(
        replaceBlock(HYDASPES_BLK, 'Left Wing Equipment', [
          'CLERLargeLaser',
          'CLLRM15',
          'CLArtemisIV',
          'CLMediumPulseLaser',
          'CLMediumPulseLaser',
          'CLERSmallLaser',
        ]),
      );
      const payload = computeAerospacePayload(doc);
      expect(payload.available).toBe(true);
      expect(evaluateAerospaceSourceCriticals(doc, { payload })).toEqual(
        evaluateAerospaceSourceCriticals(doc),
      );
    });

    it('respects other verifiers (FixedWingSupport, SmallCraft, Dropship, Warship) and never applies TestAero rules', () => {
      const fwsDoc = parseBlk(BOOMERANG_FWS_BLK);
      const fwsRes = evaluateAerospaceSourceCriticals(fwsDoc);
      expect(fwsRes.isValid).toBe(true);
      expect(fwsRes.errors).toEqual([]);
      expect(fwsRes.unavailable).toBeDefined();
      expect(aerospaceSourceCriticalErrors(fwsDoc)).toEqual([]);

      for (const unitType of [
        'SmallCraft',
        'Dropship',
        'Jumpship',
        'Warship',
      ]) {
        const otherDoc: IBlkDocument = {
          ...parseBlk(STUKA_STU_K10_BLK),
          unitType,
          rawTags: { UnitType: unitType },
          equipmentByLocation: {
            Nose: Array.from({ length: 8 }, () => 'Small Laser'),
          },
        };
        const res = evaluateAerospaceSourceCriticals(otherDoc);
        expect(res.isValid).toBe(true);
        expect(res.errors).toEqual([]);
        expect(res.unavailable).toBeDefined();
      }
    });

    it('refuses partial UI projections lacking native BLK header without fabricating errors', () => {
      const uiProjection: Source = {
        unitType: 'AeroSpaceFighter',
        tonnage: 100,
        year: 3050,
        type: 'IS Level 2',
        armor: [10, 10, 10, 10],
        rawTags: {},
        equipmentByLocation: {
          Nose: Array.from({ length: 8 }, () => 'Small Laser'),
        },
      };
      // validateAerospaceSource routes non-native projections away from native BLK rules
      expect(
        validateAerospaceSource(uiProjection).filter((e) =>
          /weapons but it can only fit/i.test(e),
        ),
      ).toEqual([]);

      const direct = evaluateAerospaceSourceCriticals(
        uiProjection as IBlkDocument,
      );
      expect(direct.isValid).toBe(true);
      expect(direct.errors).toEqual([]);
      expect(direct.unavailable).toBeDefined();
    });

    it('records gaps without guessing when sparse ConvFighter lacks SafeThrust or patchwork arc armor is missing', () => {
      // Sparse ConvFighter missing SafeThrust: cannot tell if LARGE_ENGINE reduces Aft to 4
      const sparseCf: IBlkDocument = {
        ...parseBlk(
          replaceBlock(MECHBUSTER_LBX_BLK, 'Aft Equipment', [
            'Small Laser',
            'Small Laser',
            'Small Laser',
            'Small Laser',
            'Small Laser',
          ]),
        ),
        safeThrust: undefined,
      };
      const cfRes = evaluateAerospaceSourceCriticals(sparseCf);
      expect(cfRes.availableSpace?.Aft).toBeUndefined();
      expect(cfRes.availableSpace?.Nose).toBe(5);
      expect(cfRes.gaps.length).toBeGreaterThan(0);
      expect(cfRes.errors).toEqual([]);

      // Sparse Patchwork ASF missing Left Wing_armor_type: do not guess LW cap, still check Nose
      const nanookDoc = parseBlk(NANOOK_PATCHWORK_BLK);
      const { 'Left Wing_armor_type': _dropped, ...restTags } =
        nanookDoc.rawTags;
      const sparsePatchwork: IBlkDocument = {
        ...nanookDoc,
        rawTags: restTags,
        equipmentByLocation: {
          ...nanookDoc.equipmentByLocation,
          'Left Wing': Array.from({ length: 5 }, () => 'Small Laser'),
        },
      };
      const pwRes = evaluateAerospaceSourceCriticals(sparsePatchwork);
      expect(pwRes.availableSpace?.['Left Wing']).toBeUndefined();
      expect(pwRes.availableSpace?.Nose).toBe(5);
      expect(pwRes.gaps.length).toBeGreaterThan(0);
      expect(pwRes.errors).toEqual([]);

      // Uniform Reactive armor with unknown tech base: IS=3 vs Clan=1, do not guess
      const ambiguousReactive: IBlkDocument = {
        ...parseBlk(STUKA_STU_K10_BLK),
        type: 'Unknown',
        armorType: 2,
        armorTech: undefined,
        rawTags: { UnitType: 'AeroSpaceFighter', armor_type: '2' },
      };
      const reactRes = evaluateAerospaceSourceCriticals(ambiguousReactive);
      expect(reactRes.availableSpace).toBeUndefined();
      expect(reactRes.gaps.length).toBeGreaterThan(0);
      expect(reactRes.errors).toEqual([]);
    });
  });
});
