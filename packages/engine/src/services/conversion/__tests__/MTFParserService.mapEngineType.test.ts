import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  describe('mapEngineType()', () => {
    const testCases = [
      { input: 'Fusion Engine', expected: 'FUSION' },
      { input: 'XL Engine', expected: 'XL' },
      { input: 'XL Engine(Clan)', expected: 'CLAN_XL' },
      { input: 'XXL Engine', expected: 'XXL' },
      { input: 'Light Engine', expected: 'LIGHT' },
      { input: 'Compact Engine', expected: 'COMPACT' },
      { input: 'I.C.E. Engine', expected: 'ICE' },
      { input: 'ICE Engine', expected: 'ICE' },
      { input: 'Fuel Cell Engine', expected: 'FUEL_CELL' },
      { input: 'Fuel-Cell Engine', expected: 'FUEL_CELL' },
      { input: 'Fission Engine', expected: 'FISSION' },
      {
        input: 'Unknown Engine',
        expected: 'UNSUPPORTED_ENGINE:Unknown Engine',
      },
    ];

    testCases.forEach(({ input, expected }) => {
      it(`should map "${input}" to ${expected}`, () => {
        const mtf = `
chassis:Atlas
model:AS7-D
mass:100
engine:300 ${input}
`;

        const result = service.parse(withRequiredMtfLines(mtf));

        expect(result.unit?.engine.rating).toBe(300);
        expect(result.unit?.engine.type).toBe(expected);
      });
    });
  });
});
