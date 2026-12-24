import type { MissionResult } from './CampaignDashboardPage.types';

export function getMissionResultBadge(
  result: MissionResult,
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
