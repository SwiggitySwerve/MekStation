import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import {
  createCampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';

import { dueUnitDeliveries } from '../../markets/unitDelivery';
import { deliveriesHeld, shownArrival } from '../heldDeliveries';

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

function travelling(
  today: string,
  holdDeliveriesInTransit?: boolean,
): ICampaignWithCommand {
  return {
    ...createCampaign('Company', 'mercenary', {
      ...createDefaultCampaignOptions(),
      holdDeliveriesInTransit,
    }),
    currentDate: day(today),
    arrivesOn: day('3025-01-10').toISOString(),
    unitDeliveries: [
      {
        unitId: 'bought-1',
        unitRef: 'locust-lct-1v',
        unitName: 'Locust LCT-1V',
        chassisVariant: 'LCT-1V',
        quality: 'D',
        arrivesOn: '3025-01-05',
      },
    ],
  } as ICampaignWithCommand;
}

describe('deliveries held while the force travels', () => {
  it('keeps a due unit waiting until the day the force arrives', () => {
    const onTheWay = travelling('3025-01-09', true);
    expect(deliveriesHeld(onTheWay, onTheWay.currentDate)).toBe(true);
    expect(dueUnitDeliveries(onTheWay)).toEqual([]);

    const arrived = travelling('3025-01-10', true);
    expect(deliveriesHeld(arrived, arrived.currentDate)).toBe(false);
    expect(dueUnitDeliveries(arrived).map(({ unitId }) => unitId)).toEqual([
      'bought-1',
    ]);
  });

  it('delivers on the way without the option', () => {
    for (const hold of [undefined, false])
      expect(dueUnitDeliveries(travelling('3025-01-09', hold))).toHaveLength(1);
  });
});

describe('shownArrival', () => {
  const traveling = (holdDeliveriesInTransit: boolean) =>
    ({
      currentDate: new Date('3025-02-01T00:00:00Z'),
      arrivesOn: '3025-02-20T00:00:00.000Z',
      options: { holdDeliveriesInTransit },
    }) as unknown as ICampaign;

  it('is the end of the journey when that comes later', () => {
    expect(shownArrival(traveling(true), '3025-02-10')).toBe('3025-02-20');
    expect(shownArrival(traveling(true), '3025-02-25')).toBe('3025-02-25');
    expect(shownArrival(traveling(false), '3025-02-10')).toBe('3025-02-10');
  });
});
