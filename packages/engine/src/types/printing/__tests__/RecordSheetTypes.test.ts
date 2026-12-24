/**
 * Tests for RecordSheetTypes - Location Mappings and Constants
 *
 * Verifies that all mech locations have correct abbreviations and names
 * for use in record sheet rendering.
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';
import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing/RecordSheetTypes';

describe('RecordSheetTypes', () => {
  describe('LOCATION_ABBREVIATION_MAP', () => {
    describe('Biped Locations', () => {
      it('should have abbreviation for HEAD', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.HEAD]).toBe('HD');
      });

      it('should have abbreviation for CENTER_TORSO', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.CENTER_TORSO]).toBe('CT');
      });

      it('should have abbreviation for LEFT_TORSO', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_TORSO]).toBe('LT');
      });

      it('should have abbreviation for RIGHT_TORSO', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_TORSO]).toBe('RT');
      });

      it('should have abbreviation for LEFT_ARM', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_ARM]).toBe('LA');
      });

      it('should have abbreviation for RIGHT_ARM', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_ARM]).toBe('RA');
      });

      it('should have abbreviation for LEFT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_LEG]).toBe('LL');
      });

      it('should have abbreviation for RIGHT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_LEG]).toBe('RL');
      });
    });

    describe('Quad Locations', () => {
      it('should have abbreviation for FRONT_LEFT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.FRONT_LEFT_LEG]).toBe(
          'FLL',
        );
      });

      it('should have abbreviation for FRONT_RIGHT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.FRONT_RIGHT_LEG]).toBe(
          'FRL',
        );
      });

      it('should have abbreviation for REAR_LEFT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.REAR_LEFT_LEG]).toBe(
          'RLL',
        );
      });

      it('should have abbreviation for REAR_RIGHT_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.REAR_RIGHT_LEG]).toBe(
          'RRL',
        );
      });
    });

    describe('Tripod Location', () => {
      it('should have abbreviation for CENTER_LEG', () => {
        expect(LOCATION_ABBREVIATION_MAP[MechLocation.CENTER_LEG]).toBe('CL');
      });
    });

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

  describe('PaperSize Enum', () => {
    it('should have LETTER size', () => {
      expect(PaperSize.LETTER).toBe('letter');
    });

    it('should have A4 size', () => {
      expect(PaperSize.A4).toBe('a4');
    });
  });

  describe('PAPER_DIMENSIONS', () => {
    describe('Letter Dimensions', () => {
      it('should have correct width for Letter', () => {
        expect(PAPER_DIMENSIONS[PaperSize.LETTER].width).toBe(612); // 8.5" at 72dpi (points)
      });

      it('should have correct height for Letter', () => {
        expect(PAPER_DIMENSIONS[PaperSize.LETTER].height).toBe(792); // 11" at 72dpi (points)
      });
    });

    describe('A4 Dimensions', () => {
      it('should have correct width for A4', () => {
        expect(PAPER_DIMENSIONS[PaperSize.A4].width).toBe(595); // 210mm at 72dpi (points)
      });

      it('should have correct height for A4', () => {
        expect(PAPER_DIMENSIONS[PaperSize.A4].height).toBe(842); // 297mm at 72dpi (points)
      });
    });
  });
});
