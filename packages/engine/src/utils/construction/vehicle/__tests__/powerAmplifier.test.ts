/**
 * Power amplifier rules: which engines need them, and which energy weapons
 * count towards them (MegaMek TestTank.getWeightPowerAmp: non-fusion,
 * non-fission engines; energy weapons except Clan chemical lasers and
 * vehicle flamers, which burn ammunition).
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
