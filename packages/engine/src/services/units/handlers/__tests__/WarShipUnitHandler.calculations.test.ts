/**
 * WarShipUnitHandler Tests
 *
 * Tests for WarShip BLK parsing and validation
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { CapitalArc } from '@/types/unit/CapitalShipInterfaces';
import { calculateLargeAerospaceBV } from '@/utils/construction/aerospace/dropShipComplete';

import {
  WarShipUnitHandler,
  createWarShipHandler,
} from '../WarShipUnitHandler';
// ============================================================================
import { createMockBlkDocument } from './WarShipUnitHandler.test-helpers';

const VALID_NAVAL_EQUIPMENT = {
  'Nose Equipment': ['Naval Laser 55', 'Naval PPC (Heavy)'],
  'FL Equipment': ['Naval Autocannon (NAC/20)', 'Ammo NAC/20:20'],
  'FR Equipment': ['Naval Autocannon (NAC/20)', 'Ammo NAC/20:20'],
  'Aft Equipment': ['Naval Laser 35'],
};

describe('WarShipUnitHandler', () => {
  let handler: WarShipUnitHandler;

  beforeEach(() => {
    handler = createWarShipHandler();
  });

  describe('calculations', () => {
    it('should calculate weight', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      expect(weight).toBe(1400000);
    });

    it('should calculate BV through calculateLargeAerospaceBV for valid naval armament', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: VALID_NAVAL_EQUIPMENT,
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const unit = result.data!.unit;
      const bv = handler.calculateBV(unit);
      const expected = calculateLargeAerospaceBV({
        unitType: UnitType.WARSHIP,
        structuralIntegrity: unit.structuralIntegrity,
        totalArmorPoints: unit.totalArmorPoints,
        armorType: unit.armorType,
        maxThrust: unit.movement.maxThrust,
        heatSinks: { type: HeatSinkType.DOUBLE_IS, count: unit.heatSinks },
        year: unit.metadata.year,
        equipment: [
          { equipmentId: 'naval-laser-55', arc: CapitalArc.NOSE },
          { equipmentId: 'naval-ppc-heavy', arc: CapitalArc.NOSE },
          {
            equipmentId: 'naval-autocannon-nac-20',
            arc: CapitalArc.FRONT_LEFT,
          },
          { equipmentId: 'ammo-nac-20:20', arc: CapitalArc.FRONT_LEFT },
          {
            equipmentId: 'naval-autocannon-nac-20',
            arc: CapitalArc.FRONT_RIGHT,
          },
          { equipmentId: 'ammo-nac-20:20', arc: CapitalArc.FRONT_RIGHT },
          { equipmentId: 'naval-laser-35', arc: CapitalArc.AFT },
        ],
      });
      expect(expected.calculationScope).toBe('complete');
      expect(bv).toBe(expected.final);
    });

    it('should not change BV for LF battery and should increase armed BV with thrust', () => {
      const docWithLF = createMockBlkDocument({
        equipmentByLocation: VALID_NAVAL_EQUIPMENT,
        rawTags: { lfbattery: 'true' },
      });
      const docWithoutLF = createMockBlkDocument({
        equipmentByLocation: VALID_NAVAL_EQUIPMENT,
        rawTags: { lfbattery: 'false' },
      });
      const docFast = createMockBlkDocument({
        equipmentByLocation: VALID_NAVAL_EQUIPMENT,
        safeThrust: 4,
      });

      const bvWithLF = handler.calculateBV(handler.parse(docWithLF).data!.unit);
      const bvWithoutLF = handler.calculateBV(
        handler.parse(docWithoutLF).data!.unit,
      );
      const bvFast = handler.calculateBV(handler.parse(docFast).data!.unit);

      expect(bvWithLF).toBe(bvWithoutLF);
      expect(bvFast).toBeGreaterThan(bvWithLF);
    });

    it('should reject unresolved synthetic weapon names instead of estimating BV', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      expect(() => handler.calculateBV(result.data!.unit)).toThrow(
        /WarShip BV is incomplete.*Unresolved equipment identity/i,
      );
    });
  });
});
