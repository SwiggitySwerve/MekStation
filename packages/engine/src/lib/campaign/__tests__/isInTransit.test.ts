import { isInTransit } from '@/lib/campaign/isInTransit';

describe('isInTransit', () => {
  const arrivesOn = '3025-02-10T00:00:00.000Z';

  it('holds before the arrival and ends at it', () => {
    expect(isInTransit(arrivesOn, new Date('3025-02-09T23:59:59.999Z'))).toBe(
      true,
    );
    expect(isInTransit(arrivesOn, new Date(arrivesOn))).toBe(false);
    expect(isInTransit(arrivesOn, new Date('3025-02-11T00:00:00.000Z'))).toBe(
      false,
    );
  });

  it('is false without a journey', () => {
    expect(isInTransit(undefined, new Date(arrivesOn))).toBe(false);
  });
});
