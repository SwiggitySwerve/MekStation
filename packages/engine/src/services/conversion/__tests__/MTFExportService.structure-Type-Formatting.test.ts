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

  describe('Structure Type Formatting', () => {
    it.each([
      ['STANDARD', 'structure:IS Standard'],
      ['ENDO_STEEL', 'structure:IS Endo Steel'],
      ['ENDO_STEEL_IS', 'structure:IS Endo Steel'],
      ['ENDO_STEEL_CLAN', 'structure:Clan Endo Steel'],
      ['ENDO_COMPOSITE', 'structure:Endo-Composite'],
      ['REINFORCED', 'structure:Reinforced'],
      ['COMPOSITE', 'structure:Composite'],
      ['INDUSTRIAL', 'structure:Industrial'],
      ['UNKNOWN', 'structure:IS Standard'],
    ])('should format %s structure', (type, line) => {
      const unit = createMinimalUnit({ structure: { type } });
      const result = service.export(unit);

      expect(result.content).toContain(line);
    });
  });
});
