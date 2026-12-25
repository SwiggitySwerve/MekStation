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

  describe('Armor Type Formatting', () => {
    it('should format STANDARD armor', () => {
      const unit = createMinimalUnit();
      const result = service.export(unit);

      expect(result.content).toContain('armor:Standard(Inner Sphere)');
    });

    it('should reject unknown armor identities', () => {
      const unit = createMinimalUnit({
        armor: { ...createMinimalUnit().armor, type: 'UNKNOWN' },
      });
      const result = service.export(unit);

      expect(result.success).toBe(false);
      expect(result.content).toBeUndefined();
      expect(result.errors.join('; ')).toContain('UNKNOWN');
    });
  });
});
