/**
 * MTF Export Service Tests
 *
 * Tests for exporting ISerializedUnit objects to MTF (MegaMek Text Format) strings.
 */

import { getMTFExportService } from '@/services/conversion/MTFExportService';

describe('MTFExportService', () => {
  // ============================================================================

  describe('Singleton Pattern', () => {
    it('should return the same instance', () => {
      const instance1 = getMTFExportService();
      const instance2 = getMTFExportService();
      expect(instance1).toBe(instance2);
    });

    it('should return same instance from getter', () => {
      const instance1 = getMTFExportService();
      const instance2 = getMTFExportService();
      expect(instance1).toBe(instance2);
    });
  });
});
