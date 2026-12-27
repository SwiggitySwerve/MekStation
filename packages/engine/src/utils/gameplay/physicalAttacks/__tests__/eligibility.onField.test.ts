/**
 * `getEligiblePhysicalAttacks` returns no options for a destroyed attacker, or
 * a target that is destroyed, has retreated or has ejected. The attacker is
 * only checked for `destroyed`, so that flag is crossed with every target flag.
 */

import { GameSide } from '@/types/gameplay';
import {
  FLAG_DOMAIN,
  beforeLeftPlay,
  flagLabel,
  unitWith,
} from '@/utils/gameplay/__tests__/unitFlagDomain.test-helpers';

import { getEligiblePhysicalAttacks } from '../eligibility';

const context = {
  attackerTonnage: 65,
  attackerPilotingSkill: 4,
  targetTonnage: 65,
};

describe('getEligiblePhysicalAttacks opening guard (C1 PR2 site 3)', () => {
  it('returns nothing exactly when the frozen formula says someone is out', () => {
    let eligibleRows = 0;
    for (const attackerDestroyed of [false, true]) {
      const attacker = unitWith('a', GameSide.Player, {
        destroyed: attackerDestroyed,
      });
      for (const flags of FLAG_DOMAIN) {
        const target = unitWith('t', GameSide.Opponent, flags, { q: 1, r: 0 });
        const options = getEligiblePhysicalAttacks(attacker, target, context);
        const out = attackerDestroyed || beforeLeftPlay(flags);
        const at = `${flagLabel(flags)} attackerDestroyed=${attackerDestroyed}`;
        if (out) {
          expect({ at, options }).toEqual({ at, options: [] });
        } else {
          eligibleRows += 1;
          expect({ at, empty: options.length === 0 }).toEqual({
            at,
            empty: false,
          });
        }
      }
    }
    // Both outcomes occur, so neither branch is vacuous.
    expect(eligibleRows).toBeGreaterThan(0);
    expect(eligibleRows).toBeLessThan(FLAG_DOMAIN.length * 2);
  });
});
