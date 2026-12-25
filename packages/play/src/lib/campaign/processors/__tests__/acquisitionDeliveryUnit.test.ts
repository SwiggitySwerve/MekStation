/**
 * A delivery takes 2 to 4 transit units, and the unit is the campaign's
 * option (calendar months unless set). MekHQ e7adc2c6f Campaign.java:5641-5656.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaign } from '@/types/campaign/Campaign';

import { addCampaignDays } from '../../campaignCalendar';
import { createAcquisitionProcessor } from '../acquisitionProcessor';

const acquisitionProcessor = createAcquisitionProcessor();

const ORDERED = new Date('3025-01-15T12:00:00.000Z');
/** Highest dice: the acquisition roll succeeds and the transit 1d6 is a 6. */
const HIGH = () => 0.99;

const request = (
  overrides: Partial<IAcquisitionRequest> = {},
): IAcquisitionRequest => ({
  id: 'req-1',
  partId: 'ac-10',
  partName: 'Autocannon/10',
  quantity: 1,
  availability: AvailabilityRating.F,
  isConsumable: false,
  status: 'pending',
  attempts: 0,
  ...overrides,
});

const campaignWith = (
  item: IAcquisitionRequest,
  acquisitionTransitUnit?: 'day' | 'week' | 'month',
): ICampaign => ({
  ...createCampaign('Delivery Co.', 'mercenary', {
    useAcquisitionSystem: true,
    partSearchSkill: 'nobody',
    acquisitionTransitUnit,
  }),
  currentDate: ORDERED,
  shoppingList: { items: [item] },
});

describe('acquisition delivery unit', () => {
  // F (index 5) and a 6: (7 + 6 + 5) / 4 rounds down to 4 units.
  it.each([
    ['month', '3025-05-15'],
    [undefined, '3025-05-15'],
    ['week', '3025-02-12'],
    ['day', '3025-01-19'],
  ] as const)('a part due in 4 units of %s arrives on %s', (unit, date) => {
    const { campaign } = acquisitionProcessor.process(
      campaignWith(request(), unit),
      ORDERED,
      HIGH,
    );
    expect(campaign.shoppingList?.items[0].deliveryDate?.slice(0, 10)).toBe(
      date,
    );
  });

  it('keeps the date of an order already on its way and delivers it once', () => {
    const promised = '3025-01-18T12:00:00.000Z';
    let campaign = campaignWith(
      request({
        status: 'in_transit',
        attempts: 1,
        orderedDate: '3025-01-14T12:00:00.000Z',
        deliveryDate: promised,
      }),
      'month',
    );
    const arrivals: string[] = [];
    for (let day = 0; day < 60; day += 1) {
      const date = addCampaignDays(ORDERED, day);
      campaign = acquisitionProcessor.process(campaign, date, HIGH).campaign;
      expect(campaign.shoppingList?.items[0].deliveryDate).toBe(promised);
      if (campaign.partsInventory?.length) {
        arrivals.push(campaign.partsInventory[0].acquiredAt);
      }
    }
    expect(new Set(arrivals)).toEqual(new Set([promised]));
    expect(campaign.partsInventory).toHaveLength(1);
    expect(campaign.partsInventory?.[0].quantity).toBe(1);
  });
});
