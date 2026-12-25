/**
 * Tests for RecordSheetTypes - Location Mappings and Constants
 *
 * Verifies that all mech locations have correct abbreviations and names
 * for use in record sheet rendering.
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';

describe('RecordSheetTypes', () => {
  describe('LOCATION_ABBREVIATION_MAP', () => {
    describe('Completeness', () => {
      it('should have abbreviations for all MechLocation values', () => {
        const allLocations = Object.values(MechLocation);

        allLocations.forEach((location) => {
          expect(LOCATION_ABBREVIATION_MAP[location]).toBeDefined();
          expect(typeof LOCATION_ABBREVIATION_MAP[location]).toBe('string');
          expect(LOCATION_ABBREVIATION_MAP[location].length).toBeGreaterThan(0);
        });
      });

      it('should have unique abbreviations', () => {
        const abbreviations = Object.values(LOCATION_ABBREVIATION_MAP);
        const uniqueAbbreviations = new Set(abbreviations);

        expect(uniqueAbbreviations.size).toBe(abbreviations.length);
      });
    });
  });
});
