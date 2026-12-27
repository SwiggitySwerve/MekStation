import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  describe('parseHeatSinks()', () => {
    it.each([
      ['10 Single', 10, 'SINGLE'],
      ['20 Double', 20, 'DOUBLE'],
    ])('should parse %s heat sinks', (source, count, type) => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
heat sinks:${source}
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.heatSinks.type).toBe(type);
      expect(result.unit?.heatSinks.count).toBe(count);
    });

    it('should refuse a malformed heat sink line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
heat sinks:Invalid
`;

      const text = withRequiredMtfLines(mtf);
      const result = service.parse(text);
      const line = text.split('\n').indexOf('heat sinks:Invalid') + 1;

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        `line ${line} "heat sinks:Invalid": heat sink count must be a whole number in the two characters after the colon`,
      ]);
    });
  });
});
