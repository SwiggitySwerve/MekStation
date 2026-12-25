/** What the enemy asks for our people, before and after their contract ends. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { boughtBackPeople } from '../choices';
import { capturedPeopleView } from '../heldPeople';

function lostPilot(status: MissionStatus): ICampaign {
  const contract = createContract({
    id: 'raid',
    name: 'Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    status,
  });
  const campaign = createCampaign('Gray Dawn', 'mercenary');
  return {
    ...campaign,
    finances: { ...campaign.finances, balance: new Money(1_000_000) },
    missions: new Map([[contract.id, contract]]),
    capturedPeople: [
      {
        pilotId: 'a',
        faction: 'Kurita',
        capturedOn: '3025-01-01',
        contractId: contract.id,
      },
    ],
    capturedRansomOffer: {
      pilotIds: ['a'],
      amount: 250_000,
      offeredOn: '3025-01-01',
    },
  };
}

it('asks the monthly ransom while the contract runs', () => {
  const campaign = lostPilot(MissionStatus.ACTIVE);
  const view = capturedPeopleView(campaign, [])!;
  expect(view.offer?.amount).toBe(250_000);
  expect(view.people[0]).toMatchObject({ asked: true });
  expect(view.people[0]).not.toHaveProperty('buyBackPrice');
  expect(boughtBackPeople(campaign, [])).toMatchObject({ home: ['a'] });
});

it('closes the monthly offer when the contract is lost', () => {
  const campaign = lostPilot(MissionStatus.FAILED);
  const view = capturedPeopleView(campaign, [])!;
  expect(view.offer).toBeUndefined();
  expect(view.people[0]).toMatchObject({ asked: false });
  expect(view.people[0]).toHaveProperty('buyBackPrice');
  expect(boughtBackPeople(campaign, [])).toBe('The enemy makes no such offer.');
  expect(boughtBackPeople(campaign, [], 'a')).toMatchObject({
    home: ['a'],
    campaign: { capturedRansomOffer: undefined },
  });
});
