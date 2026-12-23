/**
 * VTOLUnitHandler Tests
 *
 * Tests for VTOL BLK parsing, validation, and serialization
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 2.2.8
 */

import { VTOLLocation } from '@/types/construction/UnitLocation';
import { TechBase, WeightClass, RulesLevel } from '@/types/enums';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType, IVTOL } from '@/types/unit/VehicleInterfaces';

import { VTOLUnitHandler, createVTOLHandler } from '../VTOLUnitHandler';
// ============================================================================
import {
  createMockBlkDocument,
  createChinTurretVTOLDocument,
  createScoutVTOLDocument,
  createHeavyVTOLDocument,
  createClanVTOLDocument,
  createOverweightVTOLDocument,
  createNoMovementVTOLDocument,
  createCustomRotorVTOLDocument,
  createExcessiveRotorArmorDocument,
} from './VTOLUnitHandler.test-helpers';

describe('VTOLUnitHandler', () => {
  let handler: VTOLUnitHandler;

  beforeEach(() => {
    handler = createVTOLHandler();
  });

  // ==========================================================================
  // Constructor and Properties
  // ==========================================================================

  describe('calculateWeight', () => {
    it('rejects incomplete total weight without failing source parsing when equipment is unresolved', () => {
      const result = handler.parse(createMockBlkDocument());
      expect(result.success).toBe(true);
      expect(() => handler.calculateWeight(result.data!.unit)).toThrow(
        /weight is incomplete/,
      );
    });

    it('calculates exact complete weight for an empty-equipment VTOL', () => {
      // 21 t VTOL, cruiseMP 10 -> Fusion 70 (3.0 t) + structure 2.5 + controls 1.5 + lift 2.5 + armor 3.0 (46 pts) = 12.5 t
      const result = handler.parse(
        createMockBlkDocument({ equipmentByLocation: {} }),
      );
      expect(result.success).toBe(true);
      expect(handler.calculateWeight(result.data!.unit)).toBe(12.5);
    });
  });

  // ==========================================================================
  // Calculations - BV
  // ==========================================================================

  describe('calculateBV', () => {
    it('should calculate positive BV', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      expect(bv).toBeGreaterThan(0);
    });

    it('should include armor contribution to BV', () => {
      const doc1 = createMockBlkDocument({
        cruiseMP: 8,
        armor: [10, 8, 8, 6, 2],
      });
      const doc2 = createMockBlkDocument({
        cruiseMP: 8,
        armor: [20, 16, 16, 12, 2],
      });
      const result1 = handler.parse(doc1);
      const result2 = handler.parse(doc2);

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);

      const bv1 = handler.calculateBV(result1.data!.unit);
      const bv2 = handler.calculateBV(result2.data!.unit);

      // More armor should mean higher BV
      expect(bv2).toBeGreaterThan(bv1);
    });

    it('should apply movement modifier to BV', () => {
      const doc1 = createMockBlkDocument({
        cruiseMP: 6,
        armor: [16, 10, 10, 8, 2],
      });
      const doc2 = createMockBlkDocument({
        cruiseMP: 10,
        armor: [16, 10, 10, 8, 2],
      });
      const result1 = handler.parse(doc1);
      const result2 = handler.parse(doc2);

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);

      const bv1 = handler.calculateBV(result1.data!.unit);
      const bv2 = handler.calculateBV(result2.data!.unit);

      // Higher cruise MP should give higher BV modifier
      expect(bv2).toBeGreaterThan(bv1);
    });

    it('should return integer BV value', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      expect(Number.isInteger(bv)).toBe(true);
    });
  });

  // ==========================================================================
  // Serialization
  // ==========================================================================
});
