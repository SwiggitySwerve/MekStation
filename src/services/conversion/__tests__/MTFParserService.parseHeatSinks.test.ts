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

  describe('parseHeatSinks()', () => {
    it('should parse Single heat sinks', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
heat sinks:10 Single
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.heatSinks.type).toBe('SINGLE');
      expect(result.unit?.heatSinks.count).toBe(10);
    });

    it('should parse Double heat sinks', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
heat sinks:20 Double
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.heatSinks.type).toBe('DOUBLE');
      expect(result.unit?.heatSinks.count).toBe(20);
    });

    it('should refuse a missing heat sinks line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
`;

      const result = service.parse(
        withRequiredMtfLines(mtf).replace(/^heat sinks:.*\n/m, ''),
      );

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        'no "heat sinks:" line (heat sinks is required)',
      ]);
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
