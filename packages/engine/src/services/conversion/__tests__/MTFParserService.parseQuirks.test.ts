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

  describe('parseQuirks()', () => {
    it('should parse single quirk', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
quirk:battle_fists_la
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.quirks).toEqual(['battle_fists_la']);
    });

    it('should parse multiple quirks', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
quirk:battle_fists_la
quirk:improved_targeting_short
quirk:command_mech
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.quirks).toEqual([
        'battle_fists_la',
        'improved_targeting_short',
        'command_mech',
      ]);
    });

    it('should return undefined for no quirks', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.quirks).toBeUndefined();
    });

    it('should skip empty quirk lines', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
quirk:
quirk:battle_fists_la
quirk:
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.quirks).toEqual(['battle_fists_la']);
    });
  });
});
