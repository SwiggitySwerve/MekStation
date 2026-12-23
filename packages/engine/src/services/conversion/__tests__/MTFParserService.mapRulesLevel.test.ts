/**
 * MTF Parser Service Tests
 *
 * Comprehensive tests for parsing MTF (MegaMek Text Format) files into ISerializedUnit format.
 *
 * @spec openspec/specs/mtf-parity-validation/spec.md
 */

import {
  MTFParserService,
  getMTFParserService,
} from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = getMTFParserService();
  });

  // ============================================================================
  // Singleton Pattern
  // ============================================================================
  // ============================================================================
  // parse() - Main Entry Point
  // ============================================================================
  // ============================================================================
  // parseHeader()
  // ============================================================================
  // ============================================================================
  // parseEngine()
  // ============================================================================
  // ============================================================================
  // parseArmor()
  // ============================================================================
  // ============================================================================
  // parseCriticalSlots()
  // ============================================================================
  // ============================================================================
  // parseWeapons()
  // ============================================================================
  // ============================================================================
  // parseFluff()
  // ============================================================================
  // ============================================================================
  // parseQuirks()
  // ============================================================================
  // ============================================================================
  // mapEngineType()
  // ============================================================================
  // ============================================================================
  // mapTechBase()
  // ============================================================================
  // ============================================================================
  // mapRulesLevel()
  // ============================================================================
  // ============================================================================
  // mapEraFromYear()
  // ============================================================================
  // ============================================================================
  // Structure Type Mapping
  // ============================================================================
  // ============================================================================
  // Heat Sinks
  // ============================================================================
  // ============================================================================
  // Movement
  // ============================================================================
  // ============================================================================
  // Unit ID Generation
  // ============================================================================
  // ============================================================================
  // Edge Cases and Error Handling
  // ============================================================================
  // ============================================================================
  // Integration Tests
  // ============================================================================
  // ============================================================================
  // OmniMech Parsing
  // ============================================================================

  describe('mapRulesLevel()', () => {
    it('should map level 1 to INTRODUCTORY', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:1
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.rulesLevel).toBe('INTRODUCTORY');
    });

    it('should map level 2 to STANDARD', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:2
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.rulesLevel).toBe('STANDARD');
    });

    it('should map level 3 to ADVANCED', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:3
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.rulesLevel).toBe('ADVANCED');
    });

    it('should map level 4 to EXPERIMENTAL', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:4
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.rulesLevel).toBe('EXPERIMENTAL');
    });

    it('should map rules level 5 to UNOFFICIAL', () => {
      // MtfFile.java:828-902; 15 pinned corpus units declare level 5.
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:5
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.rulesLevel).toBe('UNOFFICIAL');
    });

    it('should refuse an unknown level, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
rules level:9
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.stringMatching(
          /^line \d+ "rules level:9": rules level must be 1 to 5$/,
        ),
      ]);
    });
  });
});
