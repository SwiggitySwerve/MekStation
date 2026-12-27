import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  type BlkExportService,
  getBlkExportService,
} from '@/services/conversion/BlkExportServiceCore';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createMockVehicleState } from './BlkExportService.test-helpers';

describe('BlkExportService', () => {
  let service: BlkExportService;

  beforeEach(() => {
    service = getBlkExportService();
  });

  describe('export()', () => {
    describe('unsupported unit types', () => {
      it('should return error for unsupported unit type', () => {
        const badUnit = {
          ...createMockVehicleState(),
          unitType: UnitType.BATTLEMECH as UnitType.VEHICLE,
        } as VehicleState;
        const result = service.export(badUnit);

        expect(result.success).toBe(false);
        expect(result.errors[0]).toContain('Unsupported unit type');
      });
    });

    describe('error handling', () => {
      it('should handle export errors gracefully', () => {
        const badUnit = null as unknown as VehicleState;
        const result = service.export(badUnit);

        expect(result.success).toBe(false);
        expect(result.errors[0]).toContain('Export error:');
      });
    });
  });
});
