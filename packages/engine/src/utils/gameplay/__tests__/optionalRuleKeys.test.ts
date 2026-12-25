/** One saved spelling of playtest 3 turns on every rule that belongs to it. */
import { amsMaxShotsPerPhase } from '../amsEligibilityUsage';
import { buildDefaultComponentDamageState } from '../gameSessionAttackResolutionHelpers';
import { isGyroDestroyedForType } from '../gyroRules';

describe.each(['playtest_3', 'playtest-3', 'tacops_playtest_3'])(
  'playtest 3 saved as %s',
  (rule) => {
    const optionalRules = [rule];

    it('gives an anti-missile system its second shot', () => {
      expect(amsMaxShotsPerPhase({}, optionalRules)).toBe(2);
    });

    it('lets a heavy-duty gyro survive three hits', () => {
      const damage = { ...buildDefaultComponentDamageState(), gyroHits: 3 };
      expect(isGyroDestroyedForType(damage, 'Heavy Duty')).toBe(true);
      expect(
        isGyroDestroyedForType(damage, 'Heavy Duty', { optionalRules }),
      ).toBe(false);
    });
  },
);
