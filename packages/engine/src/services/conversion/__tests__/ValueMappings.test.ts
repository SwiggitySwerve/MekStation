import { HeatSinkType } from '@/types/construction/HeatSinkType';

import { mapHeatSinkType } from '../ValueMappings';

describe('ValueMappings', () => {
  describe('mapHeatSinkType', () => {
    it.each([
      ['Single', HeatSinkType.SINGLE],
      ['Single Heat Sink', HeatSinkType.SINGLE],
      ['Double', HeatSinkType.DOUBLE_IS],
      ['Double Heat Sink', HeatSinkType.DOUBLE_IS],
      ['Double (IS)', HeatSinkType.DOUBLE_IS],
      ['Double (Clan)', HeatSinkType.DOUBLE_CLAN],
      ['Clan Double', HeatSinkType.DOUBLE_CLAN],
      // A double sink name without a Clan marker is IS double.
      ['some double heat sink', HeatSinkType.DOUBLE_IS],
      ['Compact', HeatSinkType.COMPACT],
      ['Laser', HeatSinkType.LASER],
      ['some laser heat sink', HeatSinkType.LASER],
      ['some compact heat sink', HeatSinkType.COMPACT],
    ])('maps %j to %s', (source, expected) => {
      expect(mapHeatSinkType(source)).toBe(expected);
    });

    // B-class parity default: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
    // MtfFile.java:366-369,572-599 recognizes Double/Laser/Compact and otherwise
    // installs single sinks. Retiring the unused converter must retain this
    // existing live BV/record-sheet mapping.
    it.each(['Unknown', '', 'Unclassified Sink'])(
      'retains the native single-sink fallback for %j',
      (source) => {
        expect(mapHeatSinkType(source)).toBe(HeatSinkType.SINGLE);
      },
    );
  });
});
