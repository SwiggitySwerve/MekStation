/**
 * BLK Export Service Tests
 *
 * Tests for exporting unit state objects to BLK (Building Block) format strings.
 * Covers vehicles, aerospace, battle armor, infantry, and protomechs.
 */

import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  type BlkExportService,
  getBlkExportService,
} from '@/services/conversion/BlkExportService';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createMockVehicleState } from './BlkExportService.test-helpers';

describe('BlkExportService', () => {
  let service: BlkExportService;

  beforeEach(() => {
    service = getBlkExportService();
  });

  // ============================================================================
  // Singleton Pattern
  // ============================================================================
  // ============================================================================
  // ============================================================================
  // Vehicle Export Tests
  // ============================================================================
  // ============================================================================
  // Aerospace Export Tests
  // ============================================================================
  // ============================================================================
  // Battle Armor Export Tests
  // ============================================================================
  // ============================================================================
  // Infantry Export Tests
  // ============================================================================
  // ============================================================================
  // ProtoMech Export Tests
  // ============================================================================
  // ============================================================================
  // Tech Type Formatting Tests
  // ============================================================================
  // ============================================================================
  // Tag Formatting Tests
  // ============================================================================
  // ============================================================================
  // Round-Trip Testing
  // ============================================================================

  describe('export()', () => {
    describe('unsupported unit types', () => {
      it('should return error for unsupported unit type', () => {
        // Create unit with unsupported type
        const badUnit = {
          ...createMockVehicleState(),
          unitType: UnitType.BATTLEMECH as UnitType.VEHICLE,
        } as VehicleState;
        const result = service.export(badUnit);

        expect(result.success).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Unsupported unit type');
      });
    });

    describe('error handling', () => {
      it('should handle export errors gracefully', () => {
        // Create a unit with data that might cause an error
        const badUnit = null as unknown as VehicleState;
        const result = service.export(badUnit);

        expect(result.success).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Export error:');
      });
    });
  });
});
