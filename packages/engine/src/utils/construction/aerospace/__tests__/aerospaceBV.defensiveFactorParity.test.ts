import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';

import { calculateAerospaceDefensiveBV } from '../aerospaceBV';

/**
 * MegaMek 48fcb2f64, AeroBVCalculator.java:137-138: no defensive thrust factor.
 * Aircraft type scaling is a separate Java stage before the neutral factor.
 */
describe('aerospace defensive thrust factor parity', () => {
  it.each(Object.values(AerospaceSubType))(
    '%s keeps the defensive pool independent of maximum thrust',
    (subType) => {
      const input = {
        subType,
        tonnage: 25,
        structuralIntegrity: 11,
        safeThrust: 11,
        maxThrust: 17,
        totalArmorPoints: 107,
        armorType: 'standard',
        equipment: [],
        defensiveEquipmentBV: 10,
        explosivePenalties: 5,
      };
      const fast = calculateAerospaceDefensiveBV(input);
      const slow = calculateAerospaceDefensiveBV({ ...input, maxThrust: 2 });
      expect(fast.defensiveFactor).toBe(1);
      expect(fast).toEqual(slow);
    },
  );
});
