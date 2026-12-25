import { criticalHitEventCount } from '../criticalHitEventCount';

describe('criticalHitEventCount', () => {
  it.each([0, 1, 3])('keeps an explicit count of %i', (count) => {
    expect(criticalHitEventCount({ count })).toBe(count);
  });
});
