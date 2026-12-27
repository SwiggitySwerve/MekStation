import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  describe('parseEngine()', () => {
    it('should refuse a malformed engine line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:InvalidEngineFormat
`;

      const text = withRequiredMtfLines(mtf);
      const result = service.parse(text);
      const line = text.split('\n').indexOf('engine:InvalidEngineFormat') + 1;

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        `line ${line} "engine:InvalidEngineFormat": engine rating must be a whole number followed by a space and the engine type`,
      ]);
    });
  });
});
