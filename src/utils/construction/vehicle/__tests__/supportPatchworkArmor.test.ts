/**
 * Support Vehicle & FixedWingSupport Patchwork Source Armor Weight Tests
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKFile.java:484-500,924-936` (`loadSVArmor`, `encode`)
 *   - `BLKSupportTankFile.java:107,119-126`
 *   - `BLKSupportVTOLFile.java:107,119-125`
 *   - `BLKLargeSupportTankFile.java:110,122-129`
 *   - `BLKFixedWingSupportFile.java:63-66,108,120-129`
 *   - `TestSupportVehicle.java:756-775,1563`
 *   - `TestEntity.java:147-148,588-616,1017-1021`
 *   - `Entity.java:13133-13164,16327-16336`
 *   - `ArmorType.java:70-98,226,301-335,1840-2064`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 *   - `UnitVerifierOptions.xml:124` (`<tank><ceilWeight><armor>HALF_TON`)
 */

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { computeFixedWingSupportWeight } from '@/utils/construction/aerospace/fixedWingSupportWeight';
import {
  computeSupportPatchworkArmorWeight,
  extractSupportPatchworkArmor,
  supportPatchworkPointsPerTon,
} from '@/utils/construction/vehicle/supportPatchworkArmor';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';

function makeBlk(fields: Readonly<Record<string, string | undefined>>): string {
  return Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

function parseBlkDoc(fields: Readonly<Record<string, string | undefined>>) {
  const res = new BlkParserService().parse(makeBlk(fields));
  if (!res.success) {
    throw new Error(`BLK parse failed: ${res.error.errors.join('; ')}`);
  }
  return res.data.document;
}

const BASE_SUPPORT_TANK = {
  BlockVersion: '1',
  UnitType: 'SupportTank',
  Name: 'Patchwork Probe ST',
  Model: 'PW-1',
  year: '3145',
  type: 'IS Level 3',
  tonnage: '50',
  motion_type: 'Tracked',
  cruiseMP: '4',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  armor_type: '7',
} as const;

const BASE_FWS = {
  BlockVersion: '1',
  UnitType: 'FixedWingSupport',
  Name: 'Patchwork Probe FWS',
  Model: 'PW-1',
  year: '3145',
  type: 'IS Level 3',
  tonnage: '50',
  motion_type: 'Aerodyne',
  SafeThrust: '4',
  fuel: '20',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  armor_type: '7',
} as const;

describe('supportPatchworkArmor single owner (MegaMek 48fcb2f64a1b)', () => {
  describe('points-per-ton delegation', () => {
    it('resolves vehicle, fighter, and SV BAR codes without duplicating density tables', () => {
      expect(supportPatchworkPointsPerTon(0, false)).toBe(16); // Standard
      expect(supportPatchworkPointsPerTon(1, false)).toBe(17.92); // IS FF
      expect(supportPatchworkPointsPerTon(1, true)).toBe(19.2); // Clan FF
      expect(supportPatchworkPointsPerTon(4, false)).toBe(8); // Hardened
      expect(supportPatchworkPointsPerTon(5, false)).toBe(16.96); // Light FF
      expect(supportPatchworkPointsPerTon(6, false)).toBe(19.84); // Heavy FF
      expect(supportPatchworkPointsPerTon(16, true)).toBe(14); // Ferro-Lamellor
      expect(supportPatchworkPointsPerTon(19, false)).toBe(17.92); // IS FA
      expect(supportPatchworkPointsPerTon(19, true)).toBe(19.2); // Clan FA
      expect(supportPatchworkPointsPerTon(23, false)).toBe(12); // APA
      expect(supportPatchworkPointsPerTon(26, false)).toBe(12); // Ballistic-Reinforced
      // BAR 2..10 have pptMultiplier = 1.0 in pinned ArmorType.java:226,1840-2064
      expect(supportPatchworkPointsPerTon(43, false)).toBe(16);
      expect(supportPatchworkPointsPerTon(51, false)).toBe(16);
      // Reject nested patchwork (7) and unknown/non-support codes
      expect(supportPatchworkPointsPerTon(7, false)).toBeUndefined();
      expect(supportPatchworkPointsPerTon(-1, false)).toBeUndefined();
      expect(supportPatchworkPointsPerTon(28, false)).toBeUndefined();
      expect(supportPatchworkPointsPerTon(99, false)).toBeUndefined();
    });
  });

  describe('ground SupportTank / SupportVTOL / LargeSupportTank extraction and weight', () => {
    it('weighs SupportTank 50t 5-way discriminating patchwork stimulus [2 APA, 0, 0, 0] -> 0.5 t (exact 21.0 t)', () => {
      const doc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '23',
        Front_armor_tech: '0',
        Right_armor_type: '0',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '2\n0\n0\n0',
      });
      const parsed = new SupportVehicleUnitHandler().parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const unit = parsed.data.unit;
      expect(unit.patchworkArmors).toHaveLength(4);
      const weights = computeSupportVehicleWeight(
        unit,
        createSupportRegistryMass(unit.techBase),
      );
      expect(weights.unresolved).toEqual([]);
      // raw = 2/12 = 0.166666... -> TON=1.0, HALF_TON=0.5, QUARTER_TON=0.25, TENTH_TON=0.2, KILO=0.167
      expect(weights.armor).toBe(0.5);
      expect(weights.structure).toBe(7.5);
      expect(weights.engine).toBe(13);
      expect(weights.exact).toBe(21);
      expect(weights.total).toBe(21);
      expect(weights.charged).toBe(21);
    });

    it('weighs SupportTank 50t [1 IS-FF, 1 Std, 1 Std, 0] (0.18080357 t -> 0.5 t) and above-1t [17 Std, 1 IS-FF, 1 Std, 0] -> 1.5 t', () => {
      const lowDoc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '1',
        Front_armor_tech: '0',
        Right_armor_type: '0',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '1\n1\n1\n0',
      });
      const highDoc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '0',
        Front_armor_tech: '0',
        Right_armor_type: '1',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '17\n1\n1\n0',
      });
      const handler = new SupportVehicleUnitHandler();
      const low = handler.parse(lowDoc);
      const high = handler.parse(highDoc);
      expect(low.success).toBe(true);
      expect(high.success).toBe(true);
      if (!low.success || !high.success) return;

      expect(computeSupportVehicleWeight(low.data.unit).armor).toBe(0.5);
      expect(computeSupportVehicleWeight(high.data.unit).armor).toBe(1.5);
    });

    it('sums per-location raw weights before ceiling (rejects per-location rounding)', () => {
      // [4 Std, 4 Std, 0, 0] -> raw = 0.25 + 0.25 = 0.5 t (per-loc rounding would give 1.0 t)
      const doc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '0',
        Front_armor_tech: '0',
        Right_armor_type: '0',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '4\n4\n0\n0',
      });
      const parsed = new SupportVehicleUnitHandler().parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      expect(computeSupportVehicleWeight(parsed.data.unit).armor).toBe(0.5);
    });

    it('honors genuine per-location IS vs Clan armor tech sides (FF 17.92 vs 19.2 pts/t)', () => {
      // 19 pts IS FF = 19/17.92 = 1.060267... -> 1.5 t; 19 pts Clan FF = 19/19.2 = 0.989583... -> 1.0 t
      const isDoc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '1',
        Front_armor_tech: 'Inner Sphere',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        armor: '19\n0\n0\n0',
      });
      const clanDoc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '1',
        Front_armor_tech: 'Clan',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        armor: '19\n0\n0\n0',
      });
      const clanNumDoc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '1',
        Front_armor_tech: '2',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        armor: '19\n0\n0\n0',
      });
      const handler = new SupportVehicleUnitHandler();
      const isParsed = handler.parse(isDoc);
      const clanParsed = handler.parse(clanDoc);
      const clanNumParsed = handler.parse(clanNumDoc);
      expect(isParsed.success).toBe(true);
      expect(clanParsed.success).toBe(true);
      expect(clanNumParsed.success).toBe(true);
      if (!isParsed.success || !clanParsed.success || !clanNumParsed.success) {
        return;
      }

      expect(computeSupportVehicleWeight(isParsed.data.unit).armor).toBe(1.5);
      expect(computeSupportVehicleWeight(clanParsed.data.unit).armor).toBe(1);
      expect(computeSupportVehicleWeight(clanNumParsed.data.unit).armor).toBe(
        1,
      );
    });

    it('weighs patchwork BAR locations at 16 pts/t alongside Hardened (matches live Java 3.0 t)', () => {
      // Live pinned Java: SupportTank 50t Front=16 BAR2 + Right=16 Hardened -> 16/16 + 16/8 = 3.0 t, exact 23.5 t
      const doc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_barrating: '2',
        Front_armor_type: '43', // BLKFile.encode emits both armor_type=43 and barrating=2
        Right_armor_type: '4',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '16\n16\n0\n0',
      });
      const parsed = new SupportVehicleUnitHandler().parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const weights = computeSupportVehicleWeight(parsed.data.unit);
      expect(weights.armor).toBe(3);
      expect(weights.exact).toBe(23.5);
      expect(weights.total).toBe(23.5);
    });

    it('matches pinned Java small (< 5 t) SupportTank: HALF_TON allocated armor (0.5 t) + kg outer total (1.38 t)', () => {
      // Live pinned Java 4t Wheeled ICE SupportTank [2 APA(23), 0, 0, 0]:
      // struct=0.48, eng=0.30, fuel=0.10, getWeightAllocatedArmor=0.5 (entity.getArmorWeight=0.167),
      // exact=1.38, calculateWeight=1.38
      const doc = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        tonnage: '4',
        motion_type: 'Wheeled',
        engine_type: '1',
        fuel: '0.1',
        Front_armor_type: '23',
        Front_armor_tech: '0',
        Right_armor_type: '0',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        armor: '2\n0\n0\n0',
      });
      const extracted = extractSupportPatchworkArmor(doc);
      expect(extracted.ok).toBe(true);
      if (!extracted.ok) return;

      const pwWeight = computeSupportPatchworkArmorWeight(
        extracted.locations,
        2,
        4,
      );
      expect(pwWeight.ok).toBe(true);
      if (!pwWeight.ok) return;
      expect(pwWeight.allocatedWeight).toBe(0.5);
      expect(pwWeight.entityArmorWeight).toBe(0.167);

      const parsed = new SupportVehicleUnitHandler().parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      const weights = computeSupportVehicleWeight(parsed.data.unit);
      expect(weights.structure).toBe(0.48);
      expect(weights.engine).toBe(0.3);
      expect(weights.fuel).toBe(0.1);
      expect(weights.armor).toBe(0.5);
      expect(weights.exact).toBeCloseTo(1.38, 9);
      expect(weights.total).toBe(1.38);
      expect(weights.charged).toBe(1.38);
    });

    it('handles single-turret and dual-turret SupportTank genuine location tags', () => {
      const singleTurret = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '0',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        Turret_armor_type: '4', // Hardened: 16/8 = 2.0 t
        armor: '0\n0\n0\n0\n16',
      });
      const dualTurret = parseBlkDoc({
        ...BASE_SUPPORT_TANK,
        Front_armor_type: '0',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        'Rear Turret_armor_type': '4', // 8/8 = 1.0 t
        'Front Turret_armor_type': '4', // 8/8 = 1.0 t
        armor: '0\n0\n0\n0\n8\n8',
      });
      const handler = new SupportVehicleUnitHandler();
      const s = handler.parse(singleTurret);
      const d = handler.parse(dualTurret);
      expect(s.success).toBe(true);
      expect(d.success).toBe(true);
      if (!s.success || !d.success) return;

      expect(computeSupportVehicleWeight(s.data.unit).armor).toBe(2);
      expect(computeSupportVehicleWeight(d.data.unit).armor).toBe(2);
    });

    it('weighs SupportVTOL (5-loc with Rotor & 6-loc with chin Turret) and LargeSupportTank (6-side)', () => {
      const vtolDoc = parseBlkDoc({
        BlockVersion: '1',
        UnitType: 'SupportVTOL',
        Name: 'Probe SVTOL',
        Model: 'PW',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '30',
        motion_type: 'VTOL',
        cruiseMP: '6',
        engine_type: '0',
        structural_tech_rating: '3',
        armor_tech_rating: '3',
        armor_type: '7',
        Front_armor_type: '23',
        Front_armor_tech: '0',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        Rotor_armor_type: '0',
        armor: '2\n0\n0\n0\n0',
      });
      const lstDoc = parseBlkDoc({
        BlockVersion: '1',
        UnitType: 'LargeSupportTank',
        Name: 'Probe LST',
        Model: 'PW',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '120',
        motion_type: 'Tracked',
        cruiseMP: '3',
        engine_type: '0',
        structural_tech_rating: '3',
        armor_tech_rating: '3',
        armor_type: '7',
        Front_armor_type: '23',
        Front_armor_tech: '0',
        'Front Right_armor_type': '0',
        'Front Left_armor_type': '0',
        'Rear Right_armor_type': '0',
        'Rear Left_armor_type': '0',
        Rear_armor_type: '0',
        armor: '2\n0\n0\n0\n0\n0',
      });
      const handler = new SupportVehicleUnitHandler();
      const vtol = handler.parse(vtolDoc);
      const lst = handler.parse(lstDoc);
      expect(vtol.success).toBe(true);
      expect(lst.success).toBe(true);
      if (!vtol.success || !lst.success) return;

      const vtolW = computeSupportVehicleWeight(vtol.data.unit);
      expect(vtolW.armor).toBe(0.5);
      expect(vtolW.exact).toBe(11);
      expect(vtolW.total).toBe(11);

      const lstW = computeSupportVehicleWeight(lst.data.unit);
      expect(lstW.armor).toBe(0.5);
      expect(lstW.exact).toBe(69.5);
      expect(lstW.total).toBe(69.5);
    });

    it('handles SupportVTOL chin turret (6-loc), LargeSupportTank turrets (7/8-loc), exact-half-ton IEEE sum, and intro-year plumbing', () => {
      const handler = new SupportVehicleUnitHandler();

      // SupportVTOL 6-loc with chin Turret Hardened (16/8 = 2.0 t)
      const vtolTurret = handler.parse(
        parseBlkDoc({
          BlockVersion: '1',
          UnitType: 'SupportVTOL',
          Name: 'Probe SVTOL Turret',
          Model: 'PW-T',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '30',
          motion_type: 'VTOL',
          cruiseMP: '6',
          engine_type: '0',
          structural_tech_rating: '3',
          armor_type: '7',
          Front_armor_type: '0',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          Rotor_armor_type: '0',
          Turret_armor_type: '4',
          armor: '0\n0\n0\n0\n0\n16',
        }),
      );
      expect(vtolTurret.success).toBe(true);
      if (vtolTurret.success) {
        expect(computeSupportVehicleWeight(vtolTurret.data.unit).armor).toBe(2);
      }

      // LargeSupportTank 8-loc dual turret (Rear Turret Hardened 8 pts + Front Turret Hardened 8 pts = 2.0 t)
      const lstDual = handler.parse(
        parseBlkDoc({
          BlockVersion: '1',
          UnitType: 'LargeSupportTank',
          Name: 'Probe LST Dual',
          Model: 'PW-2T',
          year: '3145',
          type: 'IS Level 3',
          tonnage: '120',
          motion_type: 'Tracked',
          cruiseMP: '3',
          engine_type: '0',
          structural_tech_rating: '3',
          armor_type: '7',
          Front_armor_type: '0',
          'Front Right_armor_type': '0',
          'Front Left_armor_type': '0',
          'Rear Right_armor_type': '0',
          'Rear Left_armor_type': '0',
          Rear_armor_type: '0',
          'Rear Turret_armor_type': '4',
          'Front Turret_armor_type': '4',
          armor: '0\n0\n0\n0\n0\n0\n8\n8',
        }),
      );
      expect(lstDual.success).toBe(true);
      if (lstDual.success) {
        expect(computeSupportVehicleWeight(lstDual.data.unit).armor).toBe(2);
      }

      // IEEE-754 exact-half-ton sum: Clan FF [1, 1, 2, 44] = 48 / 19.2 = 2.5 t (no phantom +0.5 t)
      const ieeeExact = computeSupportPatchworkArmorWeight(
        [
          { location: 'Front', points: 1, armorCode: 1, clan: true },
          { location: 'Right', points: 1, armorCode: 1, clan: true },
          { location: 'Left', points: 2, armorCode: 1, clan: true },
          { location: 'Rear', points: 44, armorCode: 1, clan: true },
        ],
        48,
        50,
      );
      expect(ieeeExact.ok).toBe(true);
      if (ieeeExact.ok) {
        expect(ieeeExact.allocatedWeight).toBe(2.5);
      }

      // Mismatched totalArmorPoints fails closed
      const mismatch = computeSupportPatchworkArmorWeight(
        [{ location: 'Front', points: 8, armorCode: 0, clan: false }],
        16,
        50,
      );
      expect(mismatch.ok).toBe(false);

      // Extracted patchworkArmors feeds vehicleIntroYearErrors on SupportVehicleUnitHandler
      const earlyApa = handler.parse(
        parseBlkDoc({
          ...BASE_SUPPORT_TANK,
          year: '3050',
          Front_armor_type: '23',
          Front_armor_tech: '0',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '2\n0\n0\n0',
        }),
      );
      expect(earlyApa.success).toBe(true);
      if (earlyApa.success) {
        expect(earlyApa.data.unit.validationErrors).toContain(
          'Anti-Penetrative Ablation armor has intro date of 3095',
        );
      }
    });
  });

  describe('FixedWingSupport patchwork armor fails closed via shared owner', () => {
    it('fails closed on FixedWingSupport patchwork BLKs rather than fabricating Nose/wing/tech semantics contradicted by pinned MegaMek', () => {
      const cases = [
        parseBlkDoc({
          ...BASE_FWS,
          Nose_armor_type: '0',
          Nose_armor_tech: '0',
          'Right Wing_armor_type': '0',
          'Right Wing_armor_tech': '0',
          'Left Wing_armor_type': '23',
          'Left Wing_armor_tech': '0',
          Aft_armor_type: '0',
          Aft_armor_tech: '0',
          armor: '0\n0\n2\n0',
        }),
        parseBlkDoc({
          ...BASE_FWS,
          Nose_armor_type: '0',
          'Right Wing_armor_type': '4',
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
          armor: '0\n16\n0\n0',
        }),
        parseBlkDoc({
          ...BASE_FWS,
          tonnage: '4',
          fuel: '10',
          engine_type: '1',
          Nose_armor_type: '0',
          'Right Wing_armor_type': '0',
          'Left Wing_armor_type': '23',
          Aft_armor_type: '0',
          armor: '0\n0\n2\n0',
        }),
        parseBlkDoc({
          ...BASE_FWS,
          Nose_barrating: '5',
          'Right Wing_armor_type': '0',
          'Right Wing_armor_tech': '0',
          'Left Wing_barrating': '5',
          Aft_barrating: '5',
          armor: '10\n10\n10\n10',
        }),
      ];

      for (const doc of cases) {
        const extracted = extractSupportPatchworkArmor(doc);
        expect(extracted.ok).toBe(false);
        if (!extracted.ok) {
          expect(extracted.reason).toMatch(
            /patchwork.*unsupported.*FixedWingSupport/i,
          );
        }

        const weight = computeFixedWingSupportWeight(doc);
        expect(weight.available).toBe(false);
        if (!weight.available) {
          expect(weight.reason).toMatch(
            /patchwork.*unsupported.*FixedWingSupport/i,
          );
        }
      }
    });
  });

  describe('fail-closed incomplete input and ordinary BAR preservation', () => {
    it('fails closed on missing, nested, contradictory, or unsupported patchwork tags', () => {
      // Missing Rear tag on SupportTank
      const missingRear = new SupportVehicleUnitHandler().parse(
        parseBlkDoc({
          ...BASE_SUPPORT_TANK,
          Front_armor_type: '0',
          Right_armor_type: '0',
          Left_armor_type: '0',
          armor: '4\n4\n4\n4',
        }),
      );
      expect(missingRear.success).toBe(false);

      // Missing Nose tag on FixedWingSupport
      const missingNose = computeFixedWingSupportWeight(
        parseBlkDoc({
          ...BASE_FWS,
          'Right Wing_armor_type': '0',
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
          armor: '4\n4\n4\n4',
        }),
      );
      expect(missingNose.available).toBe(false);
      if (!missingNose.available) {
        expect(missingNose.reason).toMatch(/patchwork/i);
      }

      // Nested armor_type = 7 in a per-location tag
      const nested = extractSupportPatchworkArmor(
        parseBlkDoc({
          ...BASE_SUPPORT_TANK,
          Front_armor_type: '7',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '4\n4\n4\n4',
        }),
      );
      expect(nested.ok).toBe(false);

      // Contradictory barrating vs armor_type
      const contradictory = extractSupportPatchworkArmor(
        parseBlkDoc({
          ...BASE_SUPPORT_TANK,
          Front_barrating: '2',
          Front_armor_type: '4',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '4\n4\n4\n4',
        }),
      );
      expect(contradictory.ok).toBe(false);

      // Invalid tech string
      const badTech = extractSupportPatchworkArmor(
        parseBlkDoc({
          ...BASE_SUPPORT_TANK,
          Front_armor_type: '1',
          Front_armor_tech: 'PeripheryBogus',
          Right_armor_type: '0',
          Left_armor_type: '0',
          Rear_armor_type: '0',
          armor: '4\n4\n4\n4',
        }),
      );
      expect(badTech.ok).toBe(false);

      // Direct computeSupportVehicleWeight with armorType=7 and missing patchworkArmors fails closed
      const directIncomplete = computeSupportVehicleWeight({
        tonnage: 50,
        motionType: GroundMotionType.TRACKED,
        structuralTechRating: 3,
        engineRating: 0,
        engineType: 0,
        engineTechRating: 3,
        movement: { cruiseMP: 4 },
        armorType: 7,
        totalArmorPoints: 16,
        barRating: 5,
        armorTechRating: 3,
        equipment: [],
        transporters: [],
        techBase: TechBase.INNER_SPHERE,
        metadata: { year: 3145 },
      });
      expect(Number.isNaN(directIncomplete.armor)).toBe(true);
      expect(Number.isNaN(directIncomplete.exact)).toBe(true);
      expect(directIncomplete.unresolved.length).toBeGreaterThan(0);
    });

    it('preserves ordinary uniform BAR armor (kg < 5 t and half-ton >= 5 t) unchanged', () => {
      // 4t small SupportTank with uniform BAR 2 Tech D (0.013 t/pt): 10 pts = 0.13 t (kg standard)
      const smallBar = parseBlkDoc({
        BlockVersion: '1',
        UnitType: 'SupportTank',
        Name: 'Uniform Small BAR',
        Model: 'UB-1',
        year: '3050',
        type: 'IS Level 2',
        tonnage: '4',
        motion_type: 'Wheeled',
        cruiseMP: '4',
        engine_type: '1',
        fuel: '0.1',
        structural_tech_rating: '3',
        armor_tech_rating: '3',
        barrating: '2',
        armor_type: '43',
        armor: '4\n2\n2\n2',
      });
      const parsedSmall = new SupportVehicleUnitHandler().parse(smallBar);
      expect(parsedSmall.success).toBe(true);
      if (!parsedSmall.success) return;
      expect(parsedSmall.data.unit.patchworkArmors).toBeUndefined();
      expect(computeSupportVehicleWeight(parsedSmall.data.unit).armor).toBe(
        0.13,
      );

      // 50t FixedWingSupport with uniform BAR 2 Tech D: 64 pts = 0.832 t -> 1.0 t
      const fwsBar = computeFixedWingSupportWeight(
        parseBlkDoc({
          ...BASE_FWS,
          armor_type: '43',
          barrating: '2',
          armor: '16\n16\n16\n16',
        }),
      );
      expect(fwsBar.available).toBe(true);
      if (!fwsBar.available) return;
      expect(fwsBar.terms.getWeightArmor).toBe(1);
    });
  });
});
