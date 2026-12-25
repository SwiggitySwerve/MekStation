import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

// MegaMek 48fcb2f64 CLBASRM3.java:66 sets bv = 30.
describe('pinned Clan BA SRM-3 value', () => {
  it.each([
    ['rogue-bear-heavy-battle-armor-sqd4', 346],
    // Pinned Java 48fcb2f64 reference: BV 285. Keeping the BA Clan chassis
    // restores anti-Mek eligibility (BattleArmor.java:953-987).
    ['gray-death-strike-suit-harjelsqd4', 285],
  ])('%s includes the corrected weapon value', (id, expected) => {
    const unit = catalogUnitById(`battlearmor:${id}`);
    expect(unit).not.toBeNull();
    expect(calculateUnitBV(unit)).toBe(expected);
  });
});
