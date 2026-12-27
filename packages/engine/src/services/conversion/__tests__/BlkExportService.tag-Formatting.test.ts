import {
  type BlkExportService,
  getBlkExportService,
} from '@/services/conversion/BlkExportServiceCore';

import { createMockVehicleState } from './BlkExportService.test-helpers';

describe('BlkExportService', () => {
  let service: BlkExportService;

  beforeEach(() => {
    service = getBlkExportService();
  });

  describe('Tag Formatting', () => {
    it('should format tags with opening, content, and closing', () => {
      const vehicle = createMockVehicleState({ chassis: 'TestChassis' });
      const result = service.export(vehicle);

      expect(result.content).toMatch(/<Name>\nTestChassis\n<\/Name>/);
    });
  });
});
