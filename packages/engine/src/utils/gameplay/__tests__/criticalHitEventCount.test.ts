/**
 * @spec openspec/specs/combat-resolution/spec.md
 */

import { criticalHitEventCount } from '../criticalHitEventCount';

describe('criticalHitEventCount', () => {
  it('counts one slot when a legacy CriticalHit omits count', () => {
    expect(criticalHitEventCount({})).toBe(1);
  });

  it.each([0, 1, 3])('keeps an explicit count of %i', (count) => {
    expect(criticalHitEventCount({ count })).toBe(count);
  });
});
