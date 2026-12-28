/**
 * MegaMek TestTank.getWeightPowerAmp: non-fusion, non-fission engines need
 * amplifiers; Clan chemical lasers and vehicle flamers burn ammunition instead.
 */

import { EngineType } from '@/types/construction/EngineType';

import { requiresPowerAmplifiers } from '../powerAmplifier';

describe('requiresPowerAmplifiers', () => {
  it.each([EngineType.ICE, EngineType.FUEL_CELL])(
    'requires them on %s',
    (t) => {
      expect(requiresPowerAmplifiers(t)).toBe(true);
    },
  );

  it.each([EngineType.STANDARD, EngineType.XL_IS, EngineType.FISSION])(
    'does not require them on %s',
    (t) => {
      expect(requiresPowerAmplifiers(t)).toBe(false);
    },
  );
});
