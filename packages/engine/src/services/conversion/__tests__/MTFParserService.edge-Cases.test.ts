import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  describe('Edge Cases', () => {
    it.each([
      ['empty string', ''],
      ['whitespace-only content', '   \n   \n   '],
    ])('should handle %s', (_case, content) => {
      const result = service.parse(content);

      expect(result.success).toBe(false);
      expect(result.errors).toContain('Missing required field: chassis');
    });

    it('should handle malformed field lines', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
invalid line without colon
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.success).toBe(true);
      expect(result.unit?.chassis).toBe('Atlas');
    });

    it('should handle duplicate field entries (first wins)', () => {
      const mtf = `
chassis:Atlas
chassis:Awesome
model:AS7-D
mass:100
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.chassis).toBe('Atlas');
    });

    it('should handle fields with colons in values', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
overview:Note: This is a test with a colon
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.fluff?.overview).toBe(
        'Note: This is a test with a colon',
      );
    });

    it('should handle very long field values', () => {
      const longText = 'A'.repeat(10000);
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
overview:${longText}
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.success).toBe(true);
      expect(result.unit?.fluff?.overview).toBe(longText);
    });
  });
});
