/** "Missions completed" counts generated missions and contracts once each. */
import type { IMission } from '@/types/campaign/Mission';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

import type { CampaignMissionHistoryItem } from '../CampaignDashboardPage.types';

import { finishedMissionCount } from '../CampaignDashboardPage.utils';

const history = (
  id: string,
  result: CampaignMissionHistoryItem['result'],
): CampaignMissionHistoryItem => ({ id, name: id, missionNumber: 1, result });

const missions = (entries: Record<string, MissionStatus>) =>
  new Map(
    Object.entries(entries).map(([id, status]) => [
      id,
      { id, name: id, status } as unknown as IMission,
    ]),
  );

it('counts a finished contract that has no entry in the history', () => {
  expect(
    finishedMissionCount(
      [history('m-1', 'victory')],
      missions({
        'c-won': MissionStatus.SUCCESS,
        'c-lost': MissionStatus.FAILED,
        'c-open': MissionStatus.ACTIVE,
        'c-offer': MissionStatus.PENDING,
      }),
    ),
  ).toBe(3);
});

it('counts a mission kept in both places once, and one in progress not at all', () => {
  expect(
    finishedMissionCount(
      [history('m-1', 'defeat'), history('m-2', 'pending')],
      missions({ 'm-1': MissionStatus.FAILED, 'm-2': MissionStatus.ACTIVE }),
    ),
  ).toBe(1);
});
