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

  describe('Structure Type Formatting', () => {
    it('should format STANDARD structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'STANDARD' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:IS Standard');
    });

    it('should format ENDO_STEEL structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'ENDO_STEEL' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:IS Endo Steel');
    });

    it('should format ENDO_STEEL_IS structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'ENDO_STEEL_IS' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:IS Endo Steel');
    });

    it('should format ENDO_STEEL_CLAN structure', () => {
      const unit = createMinimalUnit({
        structure: { type: 'ENDO_STEEL_CLAN' },
      });
      const result = service.export(unit);

      expect(result.content).toContain('structure:Clan Endo Steel');
    });

    it('should format ENDO_COMPOSITE structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'ENDO_COMPOSITE' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:Endo-Composite');
    });

    it('should format REINFORCED structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'REINFORCED' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:Reinforced');
    });

    it('should format COMPOSITE structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'COMPOSITE' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:Composite');
    });

    it('should format INDUSTRIAL structure', () => {
      const unit = createMinimalUnit({ structure: { type: 'INDUSTRIAL' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:Industrial');
    });

    it('should default unknown structure types to IS Standard', () => {
      const unit = createMinimalUnit({ structure: { type: 'UNKNOWN' } });
      const result = service.export(unit);

      expect(result.content).toContain('structure:IS Standard');
    });
  });
});
