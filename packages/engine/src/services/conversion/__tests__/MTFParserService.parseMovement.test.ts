import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  describe('parseMovement()', () => {
    it('should parse jump MP', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
walk mp:3
jump mp:3
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.movement.walk).toBe(3);
      expect(result.unit?.movement.jump).toBe(3);
    });

    it('should default walk to 0 when missing, as the pinned loader ignores it', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.movement.walk).toBe(0);
    });
  });
});
