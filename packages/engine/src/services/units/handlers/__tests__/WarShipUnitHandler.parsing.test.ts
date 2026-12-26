/**
 * WarShipUnitHandler Tests
 *
 * Tests for WarShip BLK parsing and validation
 */

import { TechBase, RulesLevel } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  BayType,
  CapitalArc,
  KFDriveType,
} from '@/types/unit/CapitalShipInterfaces';

import {
  type WarShipUnitHandler,
  createWarShipHandler,
} from '../WarShipUnitHandler';
// ============================================================================
import { createMockBlkDocument } from './WarShipUnitHandler.test-helpers';

describe('WarShipUnitHandler', () => {
  let handler: WarShipUnitHandler;

  beforeEach(() => {
    handler = createWarShipHandler();
  });

  describe('parse', () => {
    // Every transporter name MegaMek's BLKFile.java reads that BayType can name.
    it.each([
      ['mekbay:4.0:2', BayType.MECH],
      ['mechbay:4.0:2', BayType.MECH],
      ['lightvehiclebay:4.0:2', BayType.VEHICLE],
      ['heavyvehiclebay:4.0:2', BayType.VEHICLE],
      ['infantrybay:4.0:2', BayType.INFANTRY],
      ['troopspace:12.0', BayType.INFANTRY],
      ['battlearmorbay:4.0:2', BayType.BATTLE_ARMOR],
      ['asfbay:2.0:2', BayType.FIGHTER],
      ['artsasfbay:2.0:2', BayType.FIGHTER],
      ['smallcraftbay:2.0:2', BayType.SMALL_CRAFT],
      ['cargobay:74.5:2', BayType.CARGO],
      ['liquidcargobay:74.5:2', BayType.LIQUID_CARGO],
      ['livestockcargobay:74.5:2', BayType.LIVESTOCK],
      ['protomekbay:5.0:1', BayType.CARGO],
    ])('reads the WarShip transporter %s as %s', (line, type) => {
      const result = handler.parse(
        createMockBlkDocument({ transporters: [line] }),
      );

      expect(result.data?.unit?.transportBays.map((b) => b.type)).toEqual([
        type,
      ]);
    });

    it('should parse basic WarShip successfully', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toBeDefined();
      expect(result.data?.unit?.unitType).toBe(UnitType.WARSHIP);
      expect(result.data?.unit?.tonnage).toBe(1400000);
      expect(result.data?.unit?.metadata.chassis).toBe('McKenna');
      expect(result.data?.unit?.metadata.model).toBe('Battleship');
    });

    it('should parse movement values correctly', () => {
      const doc = createMockBlkDocument({ safeThrust: 3 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.movement.safeThrust).toBe(3);
      expect(result.data?.unit?.movement.maxThrust).toBe(5); // ceil(3 * 1.5)
    });

    it('should parse structural integrity', () => {
      const doc = createMockBlkDocument({ structuralIntegrity: 80 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.structuralIntegrity).toBe(80);
    });

    it('should parse armor by arc in BLK source order, leaving broadsides unarmored', () => {
      // Nose, Left Front, Right Front, Aft, Aft Left, Aft Right; Java sets both
      // broadsides to ARMOR_NA and rejects any other length (BLKWarshipFile.java:258-267).
      const doc = createMockBlkDocument({
        armor: [500, 410, 420, 330, 340, 350],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorByArc).toStrictEqual({
        nose: 500,
        frontLeftSide: 410,
        frontRightSide: 420,
        aft: 330,
        aftLeftSide: 340,
        aftRightSide: 350,
      });
    });

    it('should calculate total armor points', () => {
      const doc = createMockBlkDocument({
        armor: [800, 500, 500, 450, 475, 475], // Total: 3200
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.totalArmorPoints).toBe(3200);
    });

    it('should parse K-F drive type', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.kfDriveType).toBe(KFDriveType.STANDARD);
    });

    it('should parse compact K-F drive', () => {
      const doc = createMockBlkDocument({
        rawTags: { kfdrivetype: 'compact' },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.kfDriveType).toBe(KFDriveType.COMPACT);
    });

    it('should parse lithium-fusion battery', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.hasLFBattery).toBe(true);
    });

    it('should parse gravity decks', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.gravityDecks.length).toBe(3);
      expect(
        result.data?.unit?.gravityDecks.some((d) => d.size === 'Large'),
      ).toBe(true);
    });

    it('should parse docking hardpoints', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.dockingHardpoints).toBe(6);
    });

    it('should parse crew configuration', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.crewConfiguration.crew).toBe(2200);
      expect(result.data?.unit?.crewConfiguration.officers).toBe(150);
      expect(result.data?.unit?.crewConfiguration.gunners).toBe(400);
      expect(result.data?.unit?.crewConfiguration.marines).toBe(60);
    });

    it('should parse transport bays', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.transportBays.length).toBe(3);
    });

    it('should parse equipment with arcs', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.equipment.length).toBeGreaterThan(0);

      const noseWeapon = result.data?.unit?.equipment.find(
        (e) => e.arc === CapitalArc.NOSE,
      );
      expect(noseWeapon).toBeDefined();
    });

    it('should identify capital weapons', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      const capitalWeapon = result.data?.unit?.equipment.find((e) =>
        e.name.toLowerCase().includes('naval'),
      );
      expect(capitalWeapon?.isCapital).toBe(true);
    });

    it('should parse Inner Sphere tech base', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 3' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.INNER_SPHERE);
    });

    it('should parse Clan tech base', () => {
      const doc = createMockBlkDocument({ type: 'Clan Level 3' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.CLAN);
    });

    it('should parse rules level', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 3' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.ADVANCED);
    });
  });
});
