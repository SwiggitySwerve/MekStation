/**
 * MTF Parser Service Tests
 *
 * Comprehensive tests for parsing MTF (MegaMek Text Format) files into ISerializedUnit format.
 */

import {
  type MTFParserService,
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

  describe('parseArmor()', () => {
    it('should parse standard armor type', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Standard(Inner Sphere)
LA armor:34
RA armor:34
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('STANDARD');
      expect(result.unit?.armor.allocation.LEFT_ARM).toBe(34);
      expect(result.unit?.armor.allocation.RIGHT_ARM).toBe(34);
    });

    it('should parse Ferro-Fibrous armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Ferro-Fibrous(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('FERRO_FIBROUS');
    });

    it('should parse Clan Ferro-Fibrous armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Ferro-Fibrous(Clan)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('FERRO_FIBROUS_CLAN');
    });

    it('should parse Stealth armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Stealth(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('STEALTH');
    });

    it('should parse Reactive armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Reactive(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('REACTIVE');
    });

    it('should parse Reflective armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Reflective(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('REFLECTIVE');
    });

    it('should parse Hardened armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Hardened(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('HARDENED');
    });

    it('should parse Heavy Ferro-Fibrous armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Heavy Ferro-Fibrous(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('HEAVY_FERRO_FIBROUS');
    });

    it('should parse Light Ferro-Fibrous armor', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Light Ferro-Fibrous(Inner Sphere)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('LIGHT_FERRO_FIBROUS');
    });

    it('should default to Standard armor when missing', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe('STANDARD');
    });

    it('should refuse a missing armor line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:Standard(Inner Sphere)
LA armor:34
`;

      const result = service.parse(
        withRequiredMtfLines(mtf).replace(/^RA armor:.*\n/m, ''),
      );

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        'no "RA armor:" line (RA armor is required)',
      ]);
    });
  });
});
