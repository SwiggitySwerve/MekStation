/**
 * MTFParser.components Tests
 *
 * Tier 1 invariant tests for the engine / heat-sink / armor block parsers.
 * These functions read raw MTF lines and produce structured component data;
 * the round-trip pipeline relies on them to extract values that downstream
 * BV calculations and validators consume.
 *
 * Tests assert the literal contract: numeric ratings, type tokens, and the
 * front/rear vs simple-number armor allocation shape (front/rear pairs only
 * for the three torso locations).
 */

import {
  parseArmor,
  parseEngine,
  parseHeatSinks,
} from '../MTFParser.components';

describe('MTFParser.components', () => {
  // ============================================================================
  // parseEngine() — extracts rating + type from "engine:NNN <type>"
  // ============================================================================
  describe('parseEngine()', () => {
    it('extracts rating and type from a standard engine line', () => {
      const lines = ['engine:300 Fusion Engine'];
      expect(parseEngine(lines)).toEqual({
        rating: 300,
        type: 'Fusion Engine',
      });
    });

    it('handles XL engines', () => {
      const lines = ['engine:280 XL Fusion Engine'];
      expect(parseEngine(lines)).toEqual({
        rating: 280,
        type: 'XL Fusion Engine',
      });
    });

    it('handles Clan XL engines with parenthetical', () => {
      const lines = ['engine:300 XL Fusion Engine (Clan)'];
      expect(parseEngine(lines)).toEqual({
        rating: 300,
        type: 'XL Fusion Engine (Clan)',
      });
    });

    it('refuses a missing engine line (MtfFile.java:399)', () => {
      const lines = ['chassis:Atlas'];
      expect(() => parseEngine(lines)).toThrow(
        'no "engine:" line (engine is required)',
      );
    });

    it('refuses a value that does not start with a number (MtfFile.java:399)', () => {
      const lines = ['engine:Fusion Engine'];
      expect(() => parseEngine(lines)).toThrow(
        'line 1 "engine:Fusion Engine": engine rating must be a whole number followed by a space and the engine type',
      );
    });

    it('trims whitespace around type token', () => {
      const lines = ['engine:255   Light Fusion Engine'];
      expect(parseEngine(lines)).toEqual({
        rating: 255,
        type: 'Light Fusion Engine',
      });
    });
  });

  // ============================================================================
  // parseHeatSinks() — extracts count + type from "heat sinks:N <type>"
  // ============================================================================
  describe('parseHeatSinks()', () => {
    it('extracts count and type from a Single line', () => {
      const lines = ['heat sinks:10 Single'];
      expect(parseHeatSinks(lines)).toEqual({ count: 10, type: 'Single' });
    });

    it('extracts count and type from a Double line', () => {
      const lines = ['heat sinks:14 Double'];
      expect(parseHeatSinks(lines)).toEqual({ count: 14, type: 'Double' });
    });

    it('refuses a missing heat sinks line (MtfFile.java:369)', () => {
      expect(() => parseHeatSinks([])).toThrow(
        'no "heat sinks:" line (heat sinks is required)',
      );
    });

    it('refuses a value whose first two characters are not a number (MtfFile.java:369)', () => {
      const lines = ['heat sinks:Unknown'];
      expect(() => parseHeatSinks(lines)).toThrow(
        'line 1 "heat sinks:Unknown": heat sink count must be a whole number in the two characters after the colon',
      );
    });
  });

  // ============================================================================
  // parseArmor() — front/rear-pair shape for torsos, simple number elsewhere
  // ============================================================================
  describe('parseArmor()', () => {
    const BIPED = [
      'LA armor:34',
      'RA armor:34',
      'LT armor:32',
      'RT armor:32',
      'CT armor:47',
      'HD armor:9',
      'LL armor:41',
      'RL armor:41',
      'RTL armor:10',
      'RTR armor:10',
      'RTC armor:14',
    ];

    it('returns torso allocations as front/rear pair objects', () => {
      const lines = ['armor:Standard(Inner Sphere)', ...BIPED];

      const result = parseArmor(lines, 'Biped');

      expect(result.type).toBe('Standard(Inner Sphere)');
      expect(result.allocation.LEFT_ARM).toBe(34);
      expect(result.allocation.RIGHT_ARM).toBe(34);
      expect(result.allocation.HEAD).toBe(9);
      expect(result.allocation.LEFT_LEG).toBe(41);
      expect(result.allocation.RIGHT_LEG).toBe(41);
      expect(result.allocation.LEFT_TORSO).toEqual({ front: 32, rear: 10 });
      expect(result.allocation.RIGHT_TORSO).toEqual({ front: 32, rear: 10 });
      expect(result.allocation.CENTER_TORSO).toEqual({ front: 47, rear: 14 });
    });

    it.each(['LA', 'HD', 'RL', 'RTL', 'RTC'])(
      'refuses a biped missing its %s armor line (MtfFile.java:474-532)',
      (code) => {
        const lines = BIPED.filter((l) => !l.startsWith(`${code} armor:`));
        expect(() => parseArmor(lines, 'Biped')).toThrow(
          `no "${code} armor:" line (${code} armor is required)`,
        );
      },
    );

    it('handles quad legs (FLL/FRL/RLL/RRL armor fields)', () => {
      const lines = [
        'armor:Standard',
        'FLL armor:24',
        'FRL armor:24',
        'RLL armor:24',
        'RRL armor:24',
        ...BIPED.slice(2, 6),
        ...BIPED.slice(8),
      ];
      const result = parseArmor(lines, 'Quad');
      expect(result.allocation.FRONT_LEFT_LEG).toBe(24);
      expect(result.allocation.FRONT_RIGHT_LEG).toBe(24);
      expect(result.allocation.REAR_LEFT_LEG).toBe(24);
      expect(result.allocation.REAR_RIGHT_LEG).toBe(24);
      expect(() =>
        parseArmor(
          lines.filter((l) => !l.startsWith('FLL armor:')),
          'Quad',
        ),
      ).toThrow('no "FLL armor:" line (FLL armor is required)');
    });

    it('handles tripod center leg (CL armor)', () => {
      const lines = ['armor:Standard', ...BIPED, 'CL armor:18'];
      const result = parseArmor(lines, 'Tripod');
      expect(result.allocation.CENTER_LEG).toBe(18);
      expect(() => parseArmor(BIPED, 'Tripod')).toThrow(
        'no "CL armor:" line (CL armor is required)',
      );
    });

    it('falls back to default armor type when the armor line is missing', () => {
      const result = parseArmor(BIPED, 'Biped');
      expect(result.type).toBe('Standard(Inner Sphere)');
    });

    it('parses values with location prefix delimiter (e.g. "RT armor:32:Foo")', () => {
      // MtfFile.java:478 takes the text after the LAST colon as the value.
      const lines = [
        'armor:Standard',
        ...BIPED.filter((l) => !/^(RT|RTR) armor:/.test(l)),
        'RT armor:somelabel:32',
        'RTR armor:5',
      ];
      const result = parseArmor(lines, 'Biped');
      expect(result.allocation.RIGHT_TORSO).toEqual({ front: 32, rear: 5 });
    });
  });
});
