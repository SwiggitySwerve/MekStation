/**
 * MTF Parser Service Tests
 *
 * Comprehensive tests for parsing MTF (MegaMek Text Format) files into ISerializedUnit format.
 */

import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  // ============================================================================
  // mapEngineType()
  // ============================================================================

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

    it('should refuse a missing jump mp line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
walk mp:3
`;

      const result = service.parse(
        withRequiredMtfLines(mtf).replace(/^jump mp:.*\n/m, ''),
      );

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        'no "jump mp:" line (jump mp is required)',
      ]);
    });
  });
});
