import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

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

    it.each([
      ['Ferro-Fibrous', 'Ferro-Fibrous(Inner Sphere)', 'FERRO_FIBROUS'],
      ['Clan Ferro-Fibrous', 'Ferro-Fibrous(Clan)', 'FERRO_FIBROUS_CLAN'],
      ['Stealth', 'Stealth(Inner Sphere)', 'STEALTH'],
      ['Reactive', 'Reactive(Inner Sphere)', 'REACTIVE'],
      ['Reflective', 'Reflective(Inner Sphere)', 'REFLECTIVE'],
      ['Hardened', 'Hardened(Inner Sphere)', 'HARDENED'],
      [
        'Heavy Ferro-Fibrous',
        'Heavy Ferro-Fibrous(Inner Sphere)',
        'HEAVY_FERRO_FIBROUS',
      ],
      [
        'Light Ferro-Fibrous',
        'Light Ferro-Fibrous(Inner Sphere)',
        'LIGHT_FERRO_FIBROUS',
      ],
    ])('should parse %s armor', (_name, armor, expected) => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100
armor:${armor}
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.armor.type).toBe(expected);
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
