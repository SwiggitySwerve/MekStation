/**
 * Tests for RecordSheetTypes - Location Mappings and Constants
 *
 * Verifies that all mech locations have correct abbreviations and names
 * for use in record sheet rendering.
 */

import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';

describe('RecordSheetTypes', () => {
  describe('LOCATION_ABBREVIATION_MAP', () => {
    describe('Completeness', () => {
      it('should have unique abbreviations', () => {
        const abbreviations = Object.values(LOCATION_ABBREVIATION_MAP);
        const uniqueAbbreviations = new Set(abbreviations);

        expect(uniqueAbbreviations.size).toBe(abbreviations.length);
      });
    });
  });
});
