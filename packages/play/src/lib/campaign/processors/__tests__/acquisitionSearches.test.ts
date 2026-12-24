import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { createAcquisitionProcessor } from '../acquisitionProcessor';

const DAY = new Date('3025-01-02T00:00:00.000Z');

const order = (id: string): IAcquisitionRequest => ({
  id,
  partId: 'medium-laser',
  partName: 'Medium Laser',
  quantity: 1,
  availability: AvailabilityRating.A,
  isConsumable: false,
  status: 'pending',
  attempts: 0,
});

const technicians = (count: number) =>
  createAcquisitionProcessor({
    roster: {
      getState: () => ({
        pilots: Array.from({ length: count }, () => ({
          status: CampaignPilotStatus.Active,
          primaryRole: CampaignPersonnelRole.TECH,
        })) as ICampaignRosterEntry[],
        units: [],
        applyPilotPatches: () => undefined,
      }),
    },
  });

/** How many of three orders were rolled for on the first and second day. */
function searched(
  maxAcquisitions: number | undefined,
  hired: number,
): readonly number[] {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const step = technicians(hired);
  const start: ICampaign = {
    ...base,
    currentDate: DAY,
    options: {
      ...base.options,
      useAcquisitionSystem: true,
      partSearchSkill: 'nobody' as const,
      maxAcquisitions,
    },
    shoppingList: { items: [order('a'), order('b'), order('c')] },
  };
  const first = step.process(start, DAY, () => 0.99);
  const second = step.process(
    first.campaign,
    new Date('3025-01-03T00:00:00.000Z'),
    () => 0.99,
  );
  return [first, second].map(
    ({ events }) =>
      events.filter(({ data }) => data?.eventType === 'acquisition_success')
        .length,
  );
}

describe('searches a day', () => {
  it.each([
    [1, 0, [1, 1]],
    [1, 2, [2, 1]],
    [2, 0, [2, 1]],
    [0, 0, [3, 0]],
    [undefined, 0, [3, 0]],
  ])('with %s each and %i technicians finds %o', (limit, hired, perDay) => {
    expect(searched(limit, hired)).toEqual(perDay);
  });
});
