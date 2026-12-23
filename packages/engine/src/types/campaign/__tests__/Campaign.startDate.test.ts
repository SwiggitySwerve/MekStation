/** A new campaign begins on the player's own calendar date. */
import { createCampaign } from '../Campaign';

/**
 * Puts the player's clock on a local calendar date that differs from the UTC
 * date. The process keeps its own zone, so the local date parts are stubbed.
 */
function playerCalendarReads(year: number, month: number, day: number): void {
  jest.spyOn(Date.prototype, 'getFullYear').mockReturnValue(year);
  jest.spyOn(Date.prototype, 'getMonth').mockReturnValue(month - 1);
  jest.spyOn(Date.prototype, 'getDate').mockReturnValue(day);
}

describe('campaign start date', () => {
  beforeEach(() => jest.useFakeTimers());

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    ['an evening west of UTC', '2026-12-24T02:00:00Z', [2026, 12, 23]],
    ['a morning east of UTC', '2026-12-31T22:00:00Z', [2027, 1, 1]],
    ['midday in UTC', '2026-12-24T12:00:00Z', [2026, 12, 24]],
  ] as const)('is the player date on %s', (_name, now, [year, month, day]) => {
    jest.setSystemTime(new Date(now));
    playerCalendarReads(year, month, day);

    const campaign = createCampaign('Evening Start', 'mercenary');

    const expected = new Date(Date.UTC(year, month - 1, day));
    expect(campaign.currentDate).toEqual(expected);
    expect(campaign.campaignStartDate).toEqual(expected);
  });
});
