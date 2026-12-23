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

  describe('parseEngine()', () => {
    it('should parse standard fusion engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Fusion Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('FUSION');
    });

    it('should parse XL engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 XL Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('XL');
    });

    it('should parse Clan XL engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 XL Engine(Clan)
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('CLAN_XL');
    });

    it('should parse XXL engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 XXL Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('XXL');
    });

    it('should parse Light engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Light Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('LIGHT');
    });

    it('should parse Compact engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Compact Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('COMPACT');
    });

    it('should parse ICE engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 I.C.E. Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('ICE');
    });

    it('should parse ICE engine without periods', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 ICE Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('ICE');
    });

    it('should parse Fuel Cell engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Fuel Cell Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('FUEL_CELL');
    });

    it('should parse Fuel-Cell engine with hyphen', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Fuel-Cell Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('FUEL_CELL');
    });

    it('should parse Fission engine', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 Fission Engine
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.engine.rating).toBe(300);
      expect(result.unit?.engine.type).toBe('FISSION');
    });

    it('should refuse a missing engine line, as the pinned loader does', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
`;

      const result = service.parse(
        withRequiredMtfLines(mtf).replace(/^engine:.*\n/m, ''),
      );

      expect(result.success).toBe(false);
      expect(result.errors).toEqual(['no "engine:" line (engine is required)']);
    });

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
