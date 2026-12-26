/**
 * The C3 spotter range keeps its singular/plural wording through the shared
 * plural owner.
 */

import type { ICombatRangeHex } from '@/types/gameplay';

import { formatCombatC3Label } from '../HexMapDisplay.combatC3Context';

function c3Hex(c3SpotterRange: number | null): ICombatRangeHex {
  return {
    c3BenefitApplied: true,
    c3SpotterId: 'spotter-1',
    c3SpotterRange,
    rangeBracket: 'short',
  } as unknown as ICombatRangeHex;
}

it.each([
  [0, '0 hexes'],
  [1, '1 hex'],
  [3, '3 hexes'],
  [null, 'unknown range'],
])('spotter at range %s reads %s', (range, text) => {
  expect(formatCombatC3Label(c3Hex(range))).toBe(
    `C3: spotter spotter-1 at ${text} improves to short range`,
  );
});

it('says when enemy ECM halves the bonus', () => {
  expect(formatCombatC3Label({ ...c3Hex(3), c3UnderEcm: true })).toBe(
    'C3: spotter spotter-1 at 3 hexes improves to short range, halved by enemy ECM',
  );
});
