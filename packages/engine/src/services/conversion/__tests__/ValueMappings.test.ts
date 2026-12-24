import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { TechBase } from '@/types/enums/TechBase';

import { mapHeatSinkType } from '../ValueMappings';

describe('ValueMappings', () => {
  describe('mapHeatSinkType', () => {
    it('should map single heat sinks', () => {
      expect(mapHeatSinkType('Single')).toBe(HeatSinkType.SINGLE);
      expect(mapHeatSinkType('Single Heat Sink')).toBe(HeatSinkType.SINGLE);
    });

    it('should map IS double heat sinks', () => {
      expect(mapHeatSinkType('Double')).toBe(HeatSinkType.DOUBLE_IS);
      expect(mapHeatSinkType('Double Heat Sink')).toBe(HeatSinkType.DOUBLE_IS);
      expect(mapHeatSinkType('Double (IS)')).toBe(HeatSinkType.DOUBLE_IS);
    });

    it('should map Clan double heat sinks', () => {
      expect(mapHeatSinkType('Double (Clan)')).toBe(HeatSinkType.DOUBLE_CLAN);
      expect(mapHeatSinkType('Clan Double')).toBe(HeatSinkType.DOUBLE_CLAN);
    });

    it('should use fuzzy matching with tech base for double variants', () => {
      // Direct mappings take precedence; fuzzy matching only for non-mapped strings
      expect(mapHeatSinkType('some double heat sink', TechBase.CLAN)).toBe(
        HeatSinkType.DOUBLE_CLAN,
      );
      expect(
        mapHeatSinkType('some double heat sink', TechBase.INNER_SPHERE),
      ).toBe(HeatSinkType.DOUBLE_IS);
    });

    it('should map other heat sink types', () => {
      expect(mapHeatSinkType('Compact')).toBe(HeatSinkType.COMPACT);
      expect(mapHeatSinkType('Laser')).toBe(HeatSinkType.LASER);
    });

    it('should fuzzy match laser heat sinks', () => {
      expect(mapHeatSinkType('some laser heat sink')).toBe(HeatSinkType.LASER);
    });

    it('should fuzzy match compact heat sinks', () => {
      expect(mapHeatSinkType('some compact heat sink')).toBe(
        HeatSinkType.COMPACT,
      );
    });

    // B-class parity default: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
    // MtfFile.java:366-369,572-599 recognizes Double/Laser/Compact and otherwise
    // installs single sinks. Retiring the unused converter must retain this
    // existing live BV/record-sheet mapping, including on a Clan chassis.
    it.each(['Unknown', '', 'Unclassified Sink'])(
      'retains the native single-sink fallback for %j',
      (source) => {
        expect(mapHeatSinkType(source)).toBe(HeatSinkType.SINGLE);
        expect(mapHeatSinkType(source, TechBase.CLAN)).toBe(
          HeatSinkType.SINGLE,
        );
      },
    );
  });
});
