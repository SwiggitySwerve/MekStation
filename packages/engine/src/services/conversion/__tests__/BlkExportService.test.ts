import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';

describe('BlkExportService', () => {
  describe('Singleton Pattern', () => {
    it('should return the same instance from getBlkExportService', () => {
      const instance1 = getBlkExportService();
      const instance2 = getBlkExportService();
      expect(instance1).toBe(instance2);
    });
  });
});
