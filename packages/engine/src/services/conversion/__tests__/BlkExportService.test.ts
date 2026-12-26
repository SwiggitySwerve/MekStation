/**
 * BLK Export Service Tests
 *
 * Tests for exporting unit state objects to BLK (Building Block) format strings.
 * Covers vehicles, aerospace, battle armor, infantry, and protomechs.
 */

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';

describe('BlkExportService', () => {
  // ============================================================================

  describe('Singleton Pattern', () => {
    it('should return the same instance from getBlkExportService', () => {
      const instance1 = getBlkExportService();
      const instance2 = getBlkExportService();
      expect(instance1).toBe(instance2);
    });

    it('should return same instance from both getter calls', () => {
      const fromGetter1 = getBlkExportService();
      const fromGetter2 = getBlkExportService();
      expect(fromGetter1).toBe(fromGetter2);
    });
  });
});
