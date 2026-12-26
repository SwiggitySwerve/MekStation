/**
 * MTF Export Service Tests
 *
 * Tests for exporting ISerializedUnit objects to MTF (MegaMek Text Format) strings.
 */

import {
  type MTFExportService,
  getMTFExportService,
} from '@/services/conversion/MTFExportService';

import { createMinimalUnit } from './MTFExportService.test-helpers';

describe('MTFExportService', () => {
  let service: MTFExportService;

  beforeEach(() => {
    service = getMTFExportService();
  });

  // ============================================================================

  describe('Armor Values Formatting', () => {
    it('should write armor values for all locations', () => {
      const unit = createMinimalUnit();
      const result = service.export(unit);

      expect(result.content).toContain('LA armor:12');
      expect(result.content).toContain('RA armor:12');
      expect(result.content).toContain('LL armor:16');
      expect(result.content).toContain('RL armor:16');
      expect(result.content).toContain('HD armor:9');
    });

    it('should write front and rear armor for torsos', () => {
      const unit = createMinimalUnit();
      const result = service.export(unit);

      expect(result.content).toContain('CT armor:20');
      expect(result.content).toContain('RTC armor:10');
      expect(result.content).toContain('LT armor:16');
      expect(result.content).toContain('RTL armor:8');
      expect(result.content).toContain('RT armor:16');
      expect(result.content).toContain('RTR armor:8');
    });
  });
});
