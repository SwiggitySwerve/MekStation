import type { ICampaign } from '@/types/campaign/Campaign';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';

import type { CampaignMissionHistoryItem } from './CampaignDashboardPage.types';

/**
 * How many missions are over: those of the roster's history with a result,
 * and the campaign's missions and contracts with a final status. Generated
 * missions are kept in both, so each id counts once.
 */
export function finishedMissionCount(
  history: readonly CampaignMissionHistoryItem[],
  missions: ICampaign['missions'] | undefined,
): number {
  const ids = new Set(
    history.filter((m) => m.result !== 'pending').map((m) => m.id),
  );
  missions?.forEach((mission, id) => {
    if (isTerminalMissionStatus(mission.status)) ids.add(id);
  });
  return ids.size;
}

export function getMissionResultBadge(
  result: CampaignMissionHistoryItem['result'],
): 'success' | 'red' | 'warning' | 'muted' {
  switch (result) {
    case 'victory':
      return 'success';
    case 'defeat':
      return 'red';
    case 'draw':
      return 'warning';
    default:
      return 'muted';
  }
}
