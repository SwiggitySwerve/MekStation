import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

import { advanceContract } from '../advanceContract';

const DAY = new Date('3025-01-14T00:00:00.000Z');

it.each([
  [[false], 'a battle was not fought in time and does not count as lost'],
  [[true], 'a battle was not fought in time and counts as lost'],
  [[false, false], '2 battles were not fought in time and none counts as lost'],
  [[true, false], '2 battles were not fought in time and 1 counts as lost'],
  [[true, true], '2 battles were not fought in time and all count as lost'],
])('words missed battles %j', (counting, text) => {
  const contract = {
    id: 'k',
    name: 'Raid',
    type: 'contract',
    status: MissionStatus.ACTIVE,
    systemId: 's',
    scenarioIds: [],
    createdAt: '',
    updatedAt: '',
    employerId: 'e',
    targetId: 't',
    paymentTerms: {},
    salvageRights: 'None',
    commandRights: 'Independent',
    battles: counting.map((turningPoint, index) => ({
      id: `b${index}`,
      turningPoint,
      dueOn: '3025-01-01',
    })),
  };
  const { events } = advanceContract(contract as never, DAY, [], []);
  expect(events[0]?.description).toBe(`Contract "Raid": ${text}`);
});
