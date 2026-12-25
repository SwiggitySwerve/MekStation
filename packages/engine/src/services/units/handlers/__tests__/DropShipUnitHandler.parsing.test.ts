/**
 * DropShipUnitHandler Tests
 *
 * Tests for DropShip BLK parsing and validation
 */

import { TechBase, RulesLevel } from '@/types/enums';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  CapitalArc,
  DropShipDesignType,
  BayType,
} from '@/types/unit/CapitalShipInterfaces';

import {
  type DropShipUnitHandler,
  createDropShipHandler,
} from '../DropShipUnitHandler';
// ============================================================================
import {
  createMockBlkDocument,
  createAerodyneDropShip,
  createCivilianDropShip,
} from './DropShipUnitHandler.test-helpers';

describe('DropShipUnitHandler', () => {
  let handler: DropShipUnitHandler;

  beforeEach(() => {
    handler = createDropShipHandler();
  });

  describe('parse', () => {
    it('should parse basic spheroid DropShip successfully', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toBeDefined();
      expect(result.data?.unit?.unitType).toBe(UnitType.DROPSHIP);
      expect(result.data?.unit?.tonnage).toBe(3500);
      expect(result.data?.unit?.metadata.chassis).toBe('Union');
      expect(result.data?.unit?.motionType).toBe(AerospaceMotionType.SPHEROID);
    });

    it('should parse aerodyne DropShip', () => {
      const doc = createAerodyneDropShip();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.motionType).toBe(AerospaceMotionType.AERODYNE);
      expect(result.data?.unit?.metadata.chassis).toBe('Leopard');
    });

    it('should parse military design type', () => {
      const doc = createMockBlkDocument({ designType: 1 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.designType).toBe(DropShipDesignType.MILITARY);
    });

    it('should parse civilian design type', () => {
      const doc = createCivilianDropShip();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.designType).toBe(DropShipDesignType.CIVILIAN);
    });

    it('should parse movement values correctly', () => {
      const doc = createMockBlkDocument({ safeThrust: 4 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.movement.safeThrust).toBe(4);
      expect(result.data?.unit?.movement.maxThrust).toBe(6); // floor(4 * 1.5)
    });

    it('should parse structural integrity', () => {
      const doc = createMockBlkDocument({ structuralIntegrity: 12 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.structuralIntegrity).toBe(12);
    });

    it('should parse armor by location in BLK source order', () => {
      // BLKDropshipFile.java:192-199: armor[1] is the RIGHT side, armor[2] the LEFT.
      const doc = createMockBlkDocument({
        armor: [200, 150, 140, 120],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorByArc).toStrictEqual({
        nose: 200,
        rightSide: 150,
        leftSide: 140,
        aft: 120,
      });
    });

    it('should calculate total armor points', () => {
      const doc = createMockBlkDocument({
        armor: [250, 200, 190, 180], // Total: 820
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.totalArmorPoints).toBe(820);
    });

    it('should parse docking collar', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.hasDockingCollar).toBe(true);
    });

    it('should parse crew configuration', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.crewConfiguration.crew).toBe(21);
      expect(result.data?.unit?.crewConfiguration.officers).toBe(5);
      expect(result.data?.unit?.crewConfiguration.gunners).toBe(4);
      expect(result.data?.unit?.crewConfiguration.pilots).toBe(2);
    });

    it('should parse transport bays', () => {
      const doc = createMockBlkDocument({
        transporters: ['mechbay:12', 'cargo:75.5:1'],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.transportBays.length).toBe(2);

      const mechBay = result.data?.unit?.transportBays.find(
        (b) => b.type === BayType.MECH,
      );
      expect(mechBay?.capacity).toBe(12);

      const cargoBay = result.data?.unit?.transportBays.find(
        (b) => b.type === BayType.CARGO,
      );
      expect(cargoBay?.capacity).toBe(75.5);
    });

    it('should parse various bay types', () => {
      const doc = createMockBlkDocument({
        transporters: [
          'mech:4',
          'vehicle:8:2',
          'infantry:28:2',
          'battlearmor:12:1',
          'cargo:1000.0:4',
        ],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.transportBays.length).toBe(5);

      const types = result.data?.unit?.transportBays.map((b) => b.type);
      expect(types).toContain(BayType.MECH);
      expect(types).toContain(BayType.VEHICLE);
      expect(types).toContain(BayType.INFANTRY);
      expect(types).toContain(BayType.BATTLE_ARMOR);
      expect(types).toContain(BayType.CARGO);
    });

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
    ])('reads the DropShip transporter %s as %s', (line, type) => {
      const result = handler.parse(
        createMockBlkDocument({ transporters: [line] }),
      );

      expect(result.data?.unit?.transportBays.map((b) => b.type)).toEqual([
        type,
      ]);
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
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Nose Equipment': ['Naval Laser 45', 'LRM 20'],
        },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      const navalWeapon = result.data?.unit?.equipment.find((e) =>
        e.name.toLowerCase().includes('naval'),
      );
      expect(navalWeapon?.isCapital).toBe(true);

      const lrmWeapon = result.data?.unit?.equipment.find((e) =>
        e.name.toLowerCase().includes('lrm'),
      );
      expect(lrmWeapon?.isCapital).toBe(false);
    });

    it('should parse tech base', () => {
      const isDoc = createMockBlkDocument({ type: 'IS Level 2' });
      const clanDoc = createMockBlkDocument({ type: 'Clan Level 2' });

      const isResult = handler.parse(isDoc);
      const clanResult = handler.parse(clanDoc);

      expect(isResult.data?.unit?.techBase).toBe(TechBase.INNER_SPHERE);
      expect(clanResult.data?.unit?.techBase).toBe(TechBase.CLAN);
    });

    it('should parse rules level', () => {
      const introDoc = createMockBlkDocument({ type: 'IS Level 1' });
      const standardDoc = createMockBlkDocument({ type: 'IS Level 2' });
      const advancedDoc = createMockBlkDocument({ type: 'IS Level 3' });

      expect(handler.parse(introDoc).data?.unit?.rulesLevel).toBe(
        RulesLevel.INTRODUCTORY,
      );
      expect(handler.parse(standardDoc).data?.unit?.rulesLevel).toBe(
        RulesLevel.STANDARD,
      );
      expect(handler.parse(advancedDoc).data?.unit?.rulesLevel).toBe(
        RulesLevel.ADVANCED,
      );
    });
  });
});
