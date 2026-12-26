/**
 * MTF Export Service Tests
 *
 * Tests for exporting ISerializedUnit objects to MTF (MegaMek Text Format) strings.
 */

import {
  type MTFExportService,
  getMTFExportService,
} from '@/services/conversion/MTFExportService';
import { type ISerializedUnit } from '@/types/unit/UnitSerialization';

import { createMinimalUnit } from './MTFExportService.test-helpers';

describe('MTFExportService', () => {
  let service: MTFExportService;

  beforeEach(() => {
    service = getMTFExportService();
  });

  // ============================================================================

  describe('Quirks Formatting', () => {
    it('should include quirks section when present', () => {
      const unit = createMinimalUnit({
        quirks: ['battle_fists_la', 'battle_fists_ra'],
      });
      const result = service.export(unit);

      expect(result.content).toContain('quirk:battle_fists_la');
      expect(result.content).toContain('quirk:battle_fists_ra');
    });

    it('should omit quirks section when empty', () => {
      const unit = createMinimalUnit({ quirks: [] });
      const result = service.export(unit);

      expect(result.content).not.toContain('quirk:');
    });

    it('should omit quirks section when undefined', () => {
      const unit = createMinimalUnit() as ISerializedUnit & {
        quirks?: string[];
      };
      delete unit.quirks;
      const result = service.export(unit);

      expect(result.content).not.toContain('quirk:');
    });
  });
});
